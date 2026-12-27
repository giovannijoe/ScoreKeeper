import { PilotDiagnostic } from './diagnostics.ts';

/** Minimal read-only Gmail API client for a dedicated test mailbox. */
export type Mailbox = { before(address: string): Promise<Set<string>>; code(address: string, seen: Set<string>, since: number): Promise<string> };
type Header = { name: string; value: string };
type Message = { id: string; internalDate: string; snippet: string; payload?: { headers?: Header[] } };

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export function extractCode(message: Message, from: string, address: string, since: number): string | null {
  if (!(Number(message.internalDate) >= since)) return null;
  const header = (name: string) => message.payload?.headers?.filter(h => h.name.toLowerCase() === name).map(h => h.value).join(', ') ?? '';
  const addresses = (value: string) => value.toLowerCase().split(/[\s,<>';"]+/u).filter(s => s.includes('@'));
  if (!addresses(header('from')).includes(from)) return null;
  if (!addresses(header('to')).includes(address)) return null;
  const codes = [...new Set(
    [...message.snippet.matchAll(/\b[0-9]{6}\b/gu)].map(match => match[0]),
  )];
  return codes.length === 1 ? codes[0] : null;
}

export async function gmailMailbox(): Promise<Mailbox> {
  const credential = process.env.PILOT_GMAIL_OAUTH;
  const sender = process.env.PILOT_OTP_SENDER?.trim().toLowerCase();
  if (!credential || !sender || !/^[\w.+-]+@[\w.-]+$/u.test(sender)) {
    throw new PilotDiagnostic('Configure PILOT_GMAIL_OAUTH and PILOT_OTP_SENDER for the pilot environment.');
  }
  let oauth: { client_id?: string; client_secret?: string; refresh_token?: string };
  try { oauth = JSON.parse(credential); } catch { throw new PilotDiagnostic('PILOT_GMAIL_OAUTH must contain a JSON object.'); }
  if (!oauth?.client_id || !oauth.client_secret || !oauth.refresh_token) {
    throw new PilotDiagnostic('PILOT_GMAIL_OAUTH requires client_id, client_secret and refresh_token.');
  }
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token', client_id: oauth.client_id,
      client_secret: oauth.client_secret, refresh_token: oauth.refresh_token,
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!tokenResponse.ok) {
    const body = await tokenResponse.json().catch(() => null) as { error?: string } | null;
    const hint = body?.error === 'invalid_grant' ? ' Check whether the refresh token expired or was revoked.' : '';
    throw new PilotDiagnostic(`Gmail OAuth rejected the pilot credential (HTTP ${tokenResponse.status}).${hint}`);
  }
  const { access_token: token } = await tokenResponse.json() as { access_token?: string };
  if (!token) throw new PilotDiagnostic('Gmail OAuth returned no access token.');
  async function gmail<T>(path: string): Promise<T> {
    const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages${path}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new PilotDiagnostic(`Gmail read failed (HTTP ${response.status}).`);
    return response.json() as Promise<T>;
  }
  async function list(address: string) {
    const q = new URLSearchParams({ q: `from:${sender} to:${address} newer_than:1d`, maxResults: '25' });
    return (await gmail<{ messages?: { id: string }[] }>(`?${q}`)).messages ?? [];
  }
  return {
    async before(address) { return new Set((await list(address)).map(message => message.id)); },
    async code(address, seen, since) {
      const until = Date.now() + 105_000;
      while (Date.now() < until) {
        for (const { id } of await list(address)) {
          if (seen.has(id)) continue;
          seen.add(id);
          const message = await gmail<Message>(`/${encodeURIComponent(id)}?format=full`);
          const code = extractCode(message, sender, address, since);
          if (code) return code;
        }
        await wait(2500);
      }
      throw new PilotDiagnostic('No new matching sign-in code arrived in the QA mailbox within 105 seconds.');
    },
  };
}
