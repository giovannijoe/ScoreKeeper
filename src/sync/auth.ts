// v0.9.0 sign-in with a 6-digit email code (Supabase Auth, passwordless). No password is ever created or stored.
// Talks to Supabase Auth's documented HTTP API directly (no SDK, no new dependency).
// Rules:
//   * "Cloud unreachable" never signs the user out. Only the server saying the session is no longer valid does.
//   * Signing out always works, even offline: the session is forgotten locally first; revoking it on the server is best effort.
//   * Local games, teams and settings are never touched by sign-in or sign-out.
import { GatewayError } from './gateway.ts';
import { newId } from '../newId.ts';

export interface CloudConfig { url: string; key: string }
export interface Session { accessToken: string; refreshToken: string; expiresAt: number; userId: string; email: string; signInId?: string }
export const sameSignIn = (a: Session | null, b: Session | null) => a?.userId === b?.userId && a?.signInId === b?.signInId;
/** Where the session is kept (localStorage in the app, memory in tests). */
export interface SessionStorage { load(): Session | null; save(s: Session | null): void }
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export const SESSION_KEY = 'scorekeeper-cloud-session-1';
export function localSessionStorage(storage: Storage = globalThis.localStorage): SessionStorage {
  return {
    load() {
      try {
        const v = JSON.parse(storage.getItem(SESSION_KEY) ?? 'null');
        if (!v || typeof v.accessToken !== 'string' || typeof v.refreshToken !== 'string' || typeof v.userId !== 'string') return null;
        // Give legacy sessions an identity without inheriting the old account-wide allowance.
        if (typeof v.signInId !== 'string' || !v.signInId) {
          const upgraded = { ...v, signInId: newId() };
          try { storage.setItem(SESSION_KEY, JSON.stringify(upgraded)); return upgraded as Session; }
          catch { /* Keep the signed-in account readable if the browser cannot save the new marker. */ }
        }
        return v as Session;
      } catch { return null; }
    },
    save(s) { if (s) storage.setItem(SESSION_KEY, JSON.stringify(s)); else storage.removeItem(SESSION_KEY); },
  };
}
export function memorySessionStorage(initial: Session | null = null): SessionStorage { let v = initial; return { load: () => v, save: s => { v = s; } }; }

export type SendCodeResult = { ok: true } | { ok: false; code: 'NOT_ALLOWED' | 'RATE_LIMITED' | 'INVALID_EMAIL' | 'UNREACHABLE' | 'ERROR'; message: string };
export type VerifyResult = { ok: true; session: Session } | { ok: false; code: 'INVALID_CODE' | 'RATE_LIMITED' | 'UNREACHABLE' | 'ERROR'; message: string };

/** Publishable keys (sb_publishable_…) are sent only as `apikey`; a legacy anon key is a JWT and is also the anonymous bearer token. */
const isJwt = (k: string) => k.split('.').length === 3;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
/** Supabase Auth's own answers for a session that can no longer be refreshed. Nothing else ends a session. */
const SESSION_OVER = new Set(['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_not_found', 'user_banned']);
const isAuthRejection = (d: Record<string, unknown>): boolean => d.error === 'invalid_grant' || (typeof d.error_code === 'string' && SESSION_OVER.has(d.error_code));

export class AuthClient {
  private cfg: CloudConfig; private store: SessionStorage; private fetchFn: Fetch; private now: () => number;
  private refreshing: { session: Session; work: Promise<Session> } | null = null;
  private listeners = new Set<(s: Session | null) => void>();
  constructor(cfg: CloudConfig, store: SessionStorage, fetchFn: Fetch = (i, init) => globalThis.fetch(i, init), now: () => number = () => Date.now()) {
    this.cfg = { url: cfg.url.replace(/\/+$/, ''), key: cfg.key }; this.store = store; this.fetchFn = fetchFn; this.now = now;
  }
  get config(): CloudConfig { return this.cfg; }
  session(): Session | null { return this.store.load(); }
  onChange(fn: (s: Session | null) => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private set(s: Session | null) { this.store.save(s); for (const fn of this.listeners) fn(s); }

  headers(token?: string): Record<string, string> {
    const h: Record<string, string> = { apikey: this.cfg.key, 'Content-Type': 'application/json' };
    if (token) h.Authorization = `Bearer ${token}`; else if (isJwt(this.cfg.key)) h.Authorization = `Bearer ${this.cfg.key}`;
    return h;
  }
  private async post(path: string, body: unknown, token?: string): Promise<{ status: number; data: Record<string, unknown> }> {
    let res: Response;
    try { res = await this.fetchFn(`${this.cfg.url}/auth/v1${path}`, { method: 'POST', headers: this.headers(token), body: JSON.stringify(body) }); }
    catch { throw new GatewayError('unreachable', 'The cloud cannot be reached.'); }
    let data: Record<string, unknown> = {};
    try { data = (await res.json()) ?? {}; } catch { data = {}; }
    return { status: res.status, data };
  }

  /** Emails a 6-digit code. New accounts are allowed only for invited emails (enforced by the server's sign-up hook). */
  async sendCode(email: string): Promise<SendCodeResult> {
    const e = email.trim().toLowerCase();
    if (!EMAIL.test(e)) return { ok: false, code: 'INVALID_EMAIL', message: 'Enter a valid email address.' };
    let r: { status: number; data: Record<string, unknown> };
    try { r = await this.post('/otp', { email: e, create_user: true }); }
    catch { return { ok: false, code: 'UNREACHABLE', message: 'No connection to the cloud. Try again when you are online.' }; }
    if (r.status >= 200 && r.status < 300) return { ok: true };
    if (r.status === 429) return { ok: false, code: 'RATE_LIMITED', message: 'Too many codes were requested. Wait a minute and try again.' };
    if (r.status === 403 || r.status === 422 || r.status === 400) return { ok: false, code: 'NOT_ALLOWED', message: 'This email cannot sign in. Ask your team’s Captain for an invitation.' };
    if (r.status >= 500) return { ok: false, code: 'UNREACHABLE', message: 'The cloud is not available right now. Try again later.' };
    return { ok: false, code: 'ERROR', message: 'The code could not be sent.' };
  }

  /** Exchanges the emailed code for a session. */
  async verifyCode(email: string, code: string): Promise<VerifyResult> {
    const e = email.trim().toLowerCase(), token = code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(token)) return { ok: false, code: 'INVALID_CODE', message: 'Enter the 6-digit code from the email.' };
    let r: { status: number; data: Record<string, unknown> };
    try { r = await this.post('/verify', { type: 'email', email: e, token }); }
    catch { return { ok: false, code: 'UNREACHABLE', message: 'No connection to the cloud. Try again when you are online.' }; }
    if (r.status >= 200 && r.status < 300) {
      const s = this.sessionFrom(r.data, newId());
      if (!s) return { ok: false, code: 'ERROR', message: 'The cloud returned an unexpected answer.' };
      this.set(s); return { ok: true, session: s };
    }
    if (r.status === 429) return { ok: false, code: 'RATE_LIMITED', message: 'Too many attempts. Wait a minute and try again.' };
    if (r.status >= 500) return { ok: false, code: 'UNREACHABLE', message: 'The cloud is not available right now. Try again later.' };
    return { ok: false, code: 'INVALID_CODE', message: 'That code is wrong or has expired. Request a new one.' };
  }

  private sessionFrom(d: Record<string, unknown>, signInId?: string): Session | null {
    const user = d.user as { id?: unknown; email?: unknown } | undefined;
    if (typeof d.access_token !== 'string' || typeof d.refresh_token !== 'string' || !user || typeof user.id !== 'string') return null;
    const expiresAt = typeof d.expires_at === 'number' ? d.expires_at * 1000 : this.now() + (typeof d.expires_in === 'number' ? d.expires_in : 3600) * 1000;
    return { accessToken: d.access_token, refreshToken: d.refresh_token, expiresAt, userId: user.id, email: typeof user.email === 'string' ? user.email : '', ...(signInId ? { signInId } : {}) };
  }

  /** A valid access token, refreshed when it expires within a minute. Throws GatewayError('signed-out') only when the server
   *  rejects the refresh token, and GatewayError('unreachable') (session kept) when the cloud cannot be reached. */
  async accessToken(): Promise<string> {
    const s = this.store.load();
    if (!s) throw new GatewayError('signed-out', 'Not signed in.');
    if (s.expiresAt - 60_000 > this.now()) return s.accessToken;
    return (await this.refresh(s)).accessToken;
  }
  /** Refreshes once even if many requests need it at the same moment. */
  refresh(stale?: Session): Promise<Session> {
    const session = stale ?? this.store.load();
    if (!session) return Promise.reject(new GatewayError('signed-out', 'Not signed in.'));
    if (this.refreshing && sameSignIn(this.refreshing.session, session)) return this.refreshing.work;
    const work = this.doRefresh(session).finally(() => { if (this.refreshing?.work === work) this.refreshing = null; });
    this.refreshing = { session, work };
    return work;
  }
  private async doRefresh(stale: Session | null): Promise<Session> {
    if (!stale) throw new GatewayError('signed-out', 'Not signed in.');
    // Another tab may already have rotated the refresh token: use its newer session instead of spending the old token.
    const current = this.store.load();
    if (!current || !sameSignIn(current, stale)) throw new GatewayError('signed-out', 'This cloud session is no longer active.');
    if (current.refreshToken !== stale.refreshToken && current.expiresAt - 60_000 > this.now()) return current;
    const r = await this.post('/token?grant_type=refresh_token', { refresh_token: current.refreshToken });
    const latest = this.store.load();
    if (!latest || !sameSignIn(latest, current)) throw new GatewayError('signed-out', 'This cloud session is no longer active.');
    if (latest.refreshToken !== current.refreshToken) return latest;
    if (r.status >= 200 && r.status < 300) { const s = this.sessionFrom(r.data, current.signInId); if (s?.userId === current.userId) { this.set(s); return s; } }
    if (r.status >= 500 || r.status === 429 || r.status === 0) throw new GatewayError('unreachable', 'The cloud is not available right now.', r.status);
    if ((r.status === 400 || r.status === 401 || r.status === 403) && isAuthRejection(r.data)) {
      // Supabase Auth itself says this session is over (expired, revoked, already used, or the account was removed).
      // Another tab may have stored a newer session meanwhile: keep that one. Local data is never touched.
      this.set(null); throw new GatewayError('signed-out', 'Your cloud session ended. Sign in again; nothing on this device was lost.', r.status);
    }
    // Anything else (a captive portal, a proxy, an unexpected answer) is treated as "cannot reach the cloud": the session is kept.
    throw new GatewayError('unreachable', `Session refresh failed (${r.status}).`, r.status);
  }

  /** Signs out on this device. Works offline. Local games and teams stay on the device. */
  async signOut(): Promise<void> {
    const s = this.store.load();
    this.set(null);
    if (s) { try { await this.post('/logout?scope=local', {}, s.accessToken); } catch { /* offline: the token simply expires */ } }
  }
}
