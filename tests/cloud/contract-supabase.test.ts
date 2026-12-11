// The CloudGateway contract against a REAL local Supabase stack (CI `database` job, after the pgTAP tests):
// the app's own sign-in and gateway code, talking to the real migrations, Row Level Security and functions.
// Needs SK_SUPABASE_URL, SK_SUPABASE_KEY (the local anon key) and SK_SUPABASE_ADMIN_KEY (the local stack's service key,
// used ONLY here to create throw-away test accounts). These are the local stack's built-in development keys, never a real project's.
// Optional: SK_SUPABASE_PUBLISHABLE_KEY (the local sb_publishable_ key) to prove the key type production uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthClient, memorySessionStorage } from '../../src/sync/auth.ts';
import { SupabaseGateway } from '../../src/sync/supabaseGateway.ts';
import { installFakeIndexedDb } from '../v09/fakeIndexedDb.ts';
import { runContract } from '../v09/contract.ts';

const URL_ = process.env.SK_SUPABASE_URL, KEY = process.env.SK_SUPABASE_KEY, ADMIN = process.env.SK_SUPABASE_ADMIN_KEY, PUB = process.env.SK_SUPABASE_PUBLISHABLE_KEY;
if (!URL_ || !KEY || !ADMIN) throw new Error('SK_SUPABASE_URL, SK_SUPABASE_KEY and SK_SUPABASE_ADMIN_KEY are required (see .github/workflows/ci.yml, database job).');
installFakeIndexedDb();

async function admin(path: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${URL_}/auth/v1/admin${path}`, { method: 'POST', headers: { apikey: ADMIN!, Authorization: `Bearer ${ADMIN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`admin ${path}: ${res.status} ${JSON.stringify(data)}`);
  return data as Record<string, unknown>;
}
const verifyFailures: string[] = [];
/** A confirmed test account, signed in through the app's own email-code verification (the code comes from the admin API instead of an inbox). */
async function signedIn(label: string, key: string, teamAdmin = true) {
  const email = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  // v0.9.2: only a team admin creates teams. The Auth admin API sets the same app metadata flag the real project uses (a test account is an admin unless a test says otherwise).
  const user = await admin('/users', { email, email_confirm: true, app_metadata: { can_create_teams: teamAdmin } });
  const link = await admin('/generate_link', { type: 'magiclink', email });
  const otp = String(link.email_otp ?? (link.properties as Record<string, unknown> | undefined)?.email_otp ?? '');
  const auth = new AuthClient({ url: URL_!, key }, memorySessionStorage());
  const v = await auth.verifyCode(email, otp);
  if (!v.ok) {
    verifyFailures.push(`${v.code}: ${v.message}`);
    // Keep the rest of the contract running so one CI run shows every problem: verify with the link's own type.
    const res = await fetch(`${URL_}/auth/v1/verify`, { method: 'POST', headers: auth.headers(), body: JSON.stringify({ type: 'magiclink', email, token: otp }) });
    const d = await res.json() as { access_token: string; refresh_token: string; expires_in: number; user: { id: string; email: string } };
    if (!res.ok) throw new Error(`verify ${res.status} ${JSON.stringify(d)}`);
    return { email, userId: d.user.id, auth: new AuthClient({ url: URL_!, key }, memorySessionStorage({ accessToken: d.access_token, refreshToken: d.refresh_token, expiresAt: Date.now() + d.expires_in * 1000, userId: d.user.id, email })) };
  }
  assert.equal(v.session.userId, user.id);
  return { email, userId: v.session.userId, auth };
}

runContract({
  name: 'supabase',
  async newUser(label, opts) { const u = await signedIn(label, KEY, opts?.teamAdmin ?? true); return { userId: u.userId, email: u.email, device: (d: string) => new SupabaseGateway(u.auth, d) }; },
});

test('[supabase] the app\'s 6-digit email-code verification signs users in (no password)', () => {
  assert.deepEqual(verifyFailures, [], 'AuthClient.verifyCode must succeed with type "email"');
});

test('[supabase] signed-out callers (anon) can read nothing and call nothing', async () => {
  const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
  for (const table of ['teams', 'team_members', 'team_players', 'games', 'game_events', 'league_profiles', 'audit_log']) {
    const res = await fetch(`${URL_}/rest/v1/${table}?select=*`, { headers: h });
    assert.ok(res.status === 401 || res.status === 403, `${table}: ${res.status}`);
  }
  const rpc = await fetch(`${URL_}/rest/v1/rpc/create_team`, { method: 'POST', headers: h, body: JSON.stringify({ p_team_id: 'anon-team', p_name: 'x' }) });
  assert.ok(rpc.status >= 400 && rpc.status < 500, `create_team as anon: ${rpc.status}`);
});

test('[supabase] the publishable key type that production uses works for sign-in, reads and writes', { skip: PUB ? false : 'the local stack did not report a publishable key' }, async () => {
  const u = await signedIn('publishable', PUB!);
  const g = new SupabaseGateway(u.auth, 'pub-device');
  const team = `pub-${Date.now().toString(36)}`;
  const r = await g.createTeam(team, 'Publishable'); assert.ok(r.ok);
  assert.equal((await g.listTeams()).find(t => t.id === team)?.role, 'owner');
});
