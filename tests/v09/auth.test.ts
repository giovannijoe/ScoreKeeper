// v0.9.0 email-code sign-in and session handling, against a scripted stand-in for Supabase Auth's HTTP API.
// Rules: no password; "unreachable" never signs out; sign-out always works offline; one refresh for many callers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, localSessionStorage, memorySessionStorage, SESSION_KEY } from '../../src/sync/auth.ts';
import type { Session } from '../../src/sync/auth.ts';
import { isGatewayError } from '../../src/sync/gateway.ts';

type Call = { url: string; init: RequestInit };
function server(handler: (path: string, body: Record<string, unknown>, headers: Record<string, string>) => { status: number; body?: unknown } | 'network-error') {
  const calls: Call[] = [];
  const fetchFn = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const r = handler(url.replace('https://ref.supabase.co/auth/v1', ''), init.body ? JSON.parse(String(init.body)) : {}, init.headers as Record<string, string>);
    if (r === 'network-error') throw new TypeError('Failed to fetch');
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), { status: r.status });
  };
  return { calls, fetchFn };
}
const cfg = { url: 'https://ref.supabase.co/', key: 'sb_publishable_abc' };
const sessionBody = (n: number, expiresIn = 3600) => ({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: expiresIn, user: { id: 'user-1', email: 'ann@example.com' } });
const T0 = 1_800_000_000_000;

test('sending a code: email only (no password), new accounts allowed only by the server, clear refusals', async () => {
  const s = server((path, body) => path === '/otp' ? (body.email === 'ann@example.com' ? { status: 200, body: {} } : body.email === 'slow@example.com' ? { status: 429 } : { status: 403, body: { msg: 'Signups not allowed' } }) : { status: 404 });
  const auth = new AuthClient(cfg, memorySessionStorage(), s.fetchFn);
  assert.deepEqual(await auth.sendCode(' Ann@Example.com '), { ok: true });
  assert.deepEqual(JSON.parse(String(s.calls[0].init.body)), { email: 'ann@example.com', create_user: true });
  assert.equal(s.calls[0].url, 'https://ref.supabase.co/auth/v1/otp');
  const h = s.calls[0].init.headers as Record<string, string>;
  assert.equal(h.apikey, 'sb_publishable_abc'); assert.equal(h.Authorization, undefined, 'a publishable key is never sent as a bearer token');
  assert.equal((await auth.sendCode('stranger@example.com')).ok, false);
  assert.equal(await auth.sendCode('stranger@example.com').then(r => !r.ok && r.code), 'NOT_ALLOWED');
  assert.equal(await auth.sendCode('slow@example.com').then(r => !r.ok && r.code), 'RATE_LIMITED');
  assert.equal(await auth.sendCode('not-an-email').then(r => !r.ok && r.code), 'INVALID_EMAIL');
  const offline = new AuthClient(cfg, memorySessionStorage(), server(() => 'network-error').fetchFn);
  assert.equal(await offline.sendCode('ann@example.com').then(r => !r.ok && r.code), 'UNREACHABLE');
  const legacy = server(() => ({ status: 200, body: {} }));
  await new AuthClient({ url: cfg.url, key: 'aaa.bbb.ccc' }, memorySessionStorage(), legacy.fetchFn).sendCode('ann@example.com');
  assert.equal((legacy.calls[0].init.headers as Record<string, string>).Authorization, 'Bearer aaa.bbb.ccc', 'a legacy anon key (JWT) is also the anonymous bearer');
});

test('verifying the 6-digit code stores the session; a wrong code changes nothing', async () => {
  const store = memorySessionStorage();
  const s = server((path, body) => path === '/verify' ? (body.token === '123456' && body.type === 'email' ? { status: 200, body: sessionBody(1) } : { status: 403, body: { msg: 'Token has expired or is invalid' } }) : { status: 404 });
  const auth = new AuthClient(cfg, store, s.fetchFn, () => T0);
  assert.equal(await auth.verifyCode('ann@example.com', '12345').then(r => !r.ok && r.code), 'INVALID_CODE', 'not six digits: no request');
  assert.equal(s.calls.length, 0);
  assert.equal(await auth.verifyCode('ann@example.com', '654321').then(r => !r.ok && r.code), 'INVALID_CODE');
  assert.equal(store.load(), null);
  const ok = await auth.verifyCode('ann@example.com', '123 456');
  assert.ok(ok.ok);
  assert.ok(ok.session.signInId);
  assert.deepEqual(store.load(), { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: T0 + 3600_000, userId: 'user-1', email: 'ann@example.com', signInId: ok.session.signInId });
});

test('an expiring token is refreshed once for many simultaneous callers', async () => {
  let now = T0; const store = memorySessionStorage({ accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: T0 + 30_000, userId: 'user-1', email: 'a' });
  const s = server(path => path.startsWith('/token') ? { status: 200, body: sessionBody(2) } : { status: 404 });
  const auth = new AuthClient(cfg, store, s.fetchFn, () => now);
  const tokens = await Promise.all([auth.accessToken(), auth.accessToken(), auth.accessToken()]);
  assert.deepEqual(tokens, ['access-2', 'access-2', 'access-2']); assert.equal(s.calls.length, 1);
  assert.deepEqual(JSON.parse(String(s.calls[0].init.body)), { refresh_token: 'refresh-1' });
  now = T0 + 1000; assert.equal(await auth.accessToken(), 'access-2'); assert.equal(s.calls.length, 1, 'a fresh token is reused');
});

test('cloud unreachable or failing (offline, paused project, 5xx) NEVER signs the user out', async () => {
  const start: Session = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: T0 - 1, userId: 'user-1', email: 'a' };
  for (const answer of ['network-error', { status: 503 }, { status: 500 }, { status: 429 }] as const) {
    const store = memorySessionStorage(start);
    const auth = new AuthClient(cfg, store, server(() => answer).fetchFn, () => T0);
    await assert.rejects(auth.accessToken(), (e: unknown) => isGatewayError(e, 'unreachable'), JSON.stringify(answer));
    assert.deepEqual(store.load(), start, `${JSON.stringify(answer)}: the session is kept for when the cloud returns`);
  }
});

test('only the server rejecting the session ends it (local data is not touched by auth at all)', async () => {
  const store = memorySessionStorage({ accessToken: 'a', refreshToken: 'revoked', expiresAt: T0 - 1, userId: 'user-1', email: 'a' });
  const seen: (Session | null)[] = [];
  const auth = new AuthClient(cfg, store, server(() => ({ status: 400, body: { error: 'invalid_grant' } })).fetchFn, () => T0);
  auth.onChange(s => seen.push(s));
  await assert.rejects(auth.accessToken(), (e: unknown) => isGatewayError(e, 'signed-out'));
  assert.equal(store.load(), null); assert.deepEqual(seen, [null]);
});

test('a captive portal, proxy or odd answer to the refresh is "unreachable": the session is kept', async () => {
  const start: Session = { accessToken: 'a', refreshToken: 'r', expiresAt: T0 - 1, userId: 'user-1', email: 'a' };
  for (const answer of [{ status: 403, body: { message: 'Blocked by network policy' } }, { status: 400 }, { status: 401, body: '<html>Wi-Fi login</html>' }, { status: 404 }] as const) {
    const store = memorySessionStorage(start);
    await assert.rejects(new AuthClient(cfg, store, server(() => answer).fetchFn, () => T0).accessToken(), (e: unknown) => isGatewayError(e, 'unreachable'), JSON.stringify(answer));
    assert.deepEqual(store.load(), start);
  }
  const ended = memorySessionStorage(start);
  await assert.rejects(new AuthClient(cfg, ended, server(() => ({ status: 400, body: { code: 400, error_code: 'refresh_token_already_used' } })).fetchFn, () => T0).accessToken(), (e: unknown) => isGatewayError(e, 'signed-out'));
  assert.equal(ended.load(), null);
});

test('a rejected refresh does not sign out a session another tab saved meanwhile', async () => {
  const stale: Session = { accessToken: 'a', refreshToken: 'old', expiresAt: T0 - 1, userId: 'user-1', email: 'a' };
  const newer: Session = { accessToken: 'b', refreshToken: 'new', expiresAt: T0 + 3600_000, userId: 'user-1', email: 'a' };
  const store = memorySessionStorage(stale);
  const auth = new AuthClient(cfg, store, server(() => { store.save(newer); return { status: 400, body: { error: 'invalid_grant' } }; }).fetchFn, () => T0);
  assert.equal(await auth.accessToken(), 'b'); assert.deepEqual(store.load(), newer);
});

test('another tab already rotated the refresh token: its newer session is used instead of spending the old token', async () => {
  const fresh: Session = { accessToken: 'access-9', refreshToken: 'refresh-9', expiresAt: T0 + 3600_000, userId: 'user-1', email: 'a' };
  const stale: Session = { accessToken: 'access-1', refreshToken: 'refresh-1', expiresAt: T0 - 1, userId: 'user-1', email: 'a' };
  const store = memorySessionStorage(fresh); const s = server(() => ({ status: 500 }));
  const auth = new AuthClient(cfg, store, s.fetchFn, () => T0);
  assert.equal((await auth.refresh(stale)).accessToken, 'access-9'); assert.equal(s.calls.length, 0);
});

test('#96: ordinary refresh preserves the sign-in ID and a different sign-in closes an in-flight refresh', async () => {
  const initial: Session = { accessToken: 'a', refreshToken: 'old', expiresAt: T0 - 1, userId: 'user-1', email: 'a', signInId: 'first' };
  const store = memorySessionStorage(initial);
  const response = { access_token: 'b', refresh_token: 'rotated', expires_in: 3600, user: { id: 'user-1' } };
  const auth = new AuthClient(cfg, store, server(() => ({ status: 200, body: response })).fetchFn, () => T0);
  assert.equal((await auth.refresh()).signInId, initial.signInId);
  const next = { ...initial, refreshToken: 'another', signInId: 'second' };
  const replaced = new AuthClient(cfg, store, server(() => {
    store.save(next);
    return { status: 200, body: response };
  }).fetchFn, () => T0);
  await assert.rejects(replaced.refresh(), (e: unknown) => isGatewayError(e, 'signed-out'));
  assert.deepEqual(store.load(), next);
});

test('sign-out works offline: the session is forgotten first; the server revoke is best effort', async () => {
  const store = memorySessionStorage({ accessToken: 'a', refreshToken: 'r', expiresAt: T0 + 1e6, userId: 'user-1', email: 'a' });
  const s = server(() => 'network-error');
  await new AuthClient(cfg, store, s.fetchFn).signOut();
  assert.equal(store.load(), null);
  assert.match(s.calls[0].url, /\/auth\/v1\/logout\?scope=local$/); assert.equal((s.calls[0].init.headers as Record<string, string>).Authorization, 'Bearer a');
});

test('the browser session record is validated when read; a damaged one reads as signed out', () => {
  const mem = new Map<string, string>();
  const ls = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); }, removeItem: (k: string) => { mem.delete(k); } } as unknown as Storage;
  const st = localSessionStorage(ls);
  assert.equal(st.load(), null);
  mem.set(SESSION_KEY, '{not json'); assert.equal(st.load(), null);
  mem.set(SESSION_KEY, JSON.stringify({ accessToken: 1 })); assert.equal(st.load(), null);
  const ok: Session = { accessToken: 'a', refreshToken: 'r', expiresAt: 1, userId: 'u', email: 'e' };
  st.save(ok);
  const upgraded = st.load();
  assert.ok(upgraded?.signInId);
  assert.deepEqual(upgraded, { ...ok, signInId: upgraded.signInId });
  assert.deepEqual(localSessionStorage(ls).load(), upgraded, 'reload keeps the same sign-in ID');
  st.save(null);
  assert.equal(mem.has(SESSION_KEY), false);
});
