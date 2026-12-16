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
// Test-only account cleanup: exercise the real Auth cascade without adding any production delete path.
async function deleteAuthUser(userId: string): Promise<void> {
  const res = await fetch(`${URL_}/auth/v1/admin/users/${userId}`, {
    method: 'DELETE',
    headers: { apikey: ADMIN!, Authorization: `Bearer ${ADMIN}` },
  });
  if (res.ok || res.status === 404) return;
  const body = await res.text().catch(() => '');
  throw new Error(`delete auth user ${userId}: ${res.status} ${body}`);
}
const verifyFailures: string[] = [];
/**
 * A confirmed test account, signed in through the app's own email-code verification (the code comes from the admin API instead of an inbox).
 * v0.9.6: app_metadata only carries `is_app_admin`. League Admin is granted separately through the App Admin gateway, so
 * the contract never depends on the old `can_create_teams` metadata or the signup allowlist.
 */
async function signedIn(label: string, key: string, opts: { appAdmin?: boolean } = {}) {
  const email = `${label}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}@example.com`;
  const user = await admin('/users', { email, email_confirm: true, app_metadata: opts.appAdmin ? { is_app_admin: true } : {} });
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

// One App Admin account, created through the Auth admin API with app_metadata {is_app_admin:true}, then signed in.
const appAdminAccount = await signedIn('app-admin', KEY, { appAdmin: true });
const adminGateway = new SupabaseGateway(appAdminAccount.auth, 'app-admin-device');

let n = 0;
const uniq = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${++n}`;

const env = {
  name: 'supabase',
  async newUser(label: string, opts?: { teamAdmin?: boolean; appAdmin?: boolean }) {
    const teamAdmin = opts?.teamAdmin ?? true;
    const u = await signedIn(label, KEY, { appAdmin: opts?.appAdmin ?? false });
    if (teamAdmin) {
      // v0.9.6: the App Admin grants League Admin; the test account's metadata/allowlist is not consulted.
      const granted = await adminGateway.adminSetLeagueAdmin(u.email, true);
      assert.ok(granted.ok, `App Admin grants League Admin to ${u.email}`);
      assert.equal(granted.is_league_admin, true);
    } else {
      const status = await new SupabaseGateway(u.auth, 'status-check').accountStatus();
      assert.equal(status.league_admin, null, `teamAdmin=false gets no League Admin row (${u.email})`);
    }
    return { userId: u.userId, email: u.email, device: (d: string) => new SupabaseGateway(u.auth, d) };
  },
};

runContract(env);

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
  // v0.9.6: the same App Admin grant as every other test account; the publishable key proves the client path, not a different authorization source.
  const granted = await adminGateway.adminSetLeagueAdmin(u.email, true);
  assert.ok(granted.ok); assert.equal(granted.is_league_admin, true);
  const team = `pub-${Date.now().toString(36)}`;
  const r = await g.createTeam(team, 'Publishable'); assert.ok(r.ok);
  assert.equal((await g.listTeams()).find(t => t.id === team)?.role, 'owner');
});

// Real-stack-only concurrency: row locks in SQL serialize quota checks. The fake's single-threaded map cannot prove this.
test('[supabase] 4 parallel createTeam calls at owned_count 4 of quota 5 let exactly one succeed', async () => {
  const owner = await env.newUser('create-race');
  const g = owner.device('race-device');
  for (let i = 0; i < 4; i++) {
    const made = await g.createTeam(uniq('race-seed'), `Seed ${i}`);
    assert.ok(made.ok);
  }
  const results = await Promise.all(Array.from({ length: 4 }, (_, i) => g.createTeam(uniq('race-team'), `Race ${i}`)));
  assert.deepEqual(results.map(r => r.ok ? 'ok' : r.code).sort(), ['QUOTA', 'QUOTA', 'QUOTA', 'ok']);
  const status = await g.accountStatus();
  assert.equal(status.league_admin?.owned_count, 5);
});

test('[supabase] 3 parallel ownership transfers into one remaining quota slot let exactly one succeed', async () => {
  const target = await env.newUser('transfer-race-target');
  const tg = target.device('target-device');
  for (let i = 0; i < 4; i++) {
    const made = await tg.createTeam(uniq('target-seed'), `Target ${i}`);
    assert.ok(made.ok);
  }
  const sources = [];
  for (let i = 0; i < 3; i++) sources.push(await env.newUser(`transfer-race-source-${i}`));
  const teams: string[] = [];
  for (const [i, source] of sources.entries()) {
    const team = uniq('source-team');
    assert.ok((await source.device(`source-${i}`).createTeam(team, `Source ${i}`)).ok);
    teams.push(team);
  }
  const results = await Promise.all(sources.map((source, i) => source.device(`source-${i}`).transferTeamOwnership(teams[i], target.email)));
  assert.deepEqual(results.map(r => r.ok ? 'ok' : r.code).sort(), ['QUOTA', 'QUOTA', 'ok']);
  const status = await tg.accountStatus();
  assert.equal(status.league_admin?.owned_count, 5);
});

// Real-stack-only account-deletion lock-cycle regression: the Auth cascade removes membership and
// League Admin rows while an ownership transfer locks them. A rejected transfer exposes a deadlock.
test('[supabase] 8 concurrent Auth user deletions and ownership transfers never deadlock and preserve ownership metadata', async () => {
  const ownerAccount = await env.newUser('delete-race-owner');
  const ownerQuota = await adminGateway.adminSetTeamQuota(ownerAccount.email, 50);
  assert.ok(ownerQuota.ok);
  assert.equal(ownerQuota.team_quota, 50);
  const owner = ownerAccount.device('delete-race-owner-device');
  const reasonText = (reason: unknown) => reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);

  for (let i = 0; i < 8; i++) {
    // The target must be fresh each iteration because the Auth delete removes its account.
    const target = await env.newUser(`delete-race-target-${i}`);
    const targetQuota = await adminGateway.adminSetTeamQuota(target.email, 50);
    assert.ok(targetQuota.ok);
    assert.equal(targetQuota.team_quota, 50);
    const member = target.device(`delete-race-target-device-${i}`);
    const team = uniq('delete-race-team');
    assert.ok((await owner.createTeam(team, `Delete Race ${i}`)).ok);

    // Transfer requires an existing Captain membership here; leaving that row in place exercises
    // the membership/league_admins lock cycle when the target's Auth cascade removes it.
    const invitation = await owner.createInvitation(team, target.email, 'owner');
    assert.ok(invitation.ok);
    const accepted = await member.acceptInvitation(invitation.code);
    assert.ok(accepted.ok);
    assert.equal(accepted.role, 'owner');
    assert.equal((await member.listTeams()).find(t => t.id === team)?.role, 'owner');

    const [deletion, transfer] = await Promise.allSettled([
      deleteAuthUser(target.userId),
      owner.transferTeamOwnership(team, target.email),
    ]);
    const context = `iteration ${i} (${team})`;
    assert.equal(deletion.status, 'fulfilled',
      `${context}: Auth delete rejected: ${deletion.status === 'rejected' ? reasonText(deletion.reason) : ''}`);
    assert.ok(transfer.status === 'fulfilled',
      `${context}: transfer rejected: ${transfer.status === 'rejected' ? reasonText(transfer.reason) : ''}`);

    // The target can disappear before either the auth.users lookup (NOT_FOUND) or the League Admin
    // row lock (NOT_ELIGIBLE). Any other refusal is unexpected.
    const transferSucceeded = transfer.value.ok;
    if (!transfer.value.ok) {
      assert.ok(transfer.value.code === 'NOT_FOUND' || transfer.value.code === 'NOT_ELIGIBLE',
        `${context}: unexpected transfer refusal: ${JSON.stringify(transfer.value)}`);
    }

    const ownership = (await adminGateway.adminListTeamOwnership()).find(o => o.team_id === team);
    assert.ok(ownership, `${context}: team missing from ownership metadata`);
    if (transferSucceeded) {
      // Transfer committed before the cascade: the deleted target owned the team, then its Auth
      // user disappeared, so the ownerless team must be flagged for review.
      assert.equal(ownership.owner_email, null, `${context}: deleted recipient still has an owner email`);
      assert.equal(ownership.needs_review, true, `${context}: ownerless team is not flagged for review`);
    } else {
      // The transfer serialized after the account was gone, so the original Owner remains.
      assert.equal(ownership.owner_email, ownerAccount.email.toLowerCase(), `${context}: original Owner did not keep the team`);
      assert.equal(ownership.owner_is_league_admin, true, `${context}: original Owner is not an active League Admin`);
    }
  }
});

// Real-stack-only member-exit lock-cycle regression: leaving and ownership transfer must use one
// lock order, so neither request dies in a database deadlock.
test('[supabase] 8 concurrent Captain leave and Owner transfer cycles never deadlock and keep one consistent Owner', async () => {
  const ownerAccount = await env.newUser('member-exit-race-owner');
  const recipient = await env.newUser('member-exit-race-recipient');
  for (const account of [ownerAccount, recipient]) {
    const quota = await adminGateway.adminSetTeamQuota(account.email, 50);
    assert.ok(quota.ok);
    assert.equal(quota.team_quota, 50);
  }
  const owner = ownerAccount.device('member-exit-race-owner-device');
  const member = recipient.device('member-exit-race-recipient-device');
  const reasonText = (reason: unknown) => reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);

  for (let i = 0; i < 8; i++) {
    const team = uniq('member-exit-race-team');
    assert.ok((await owner.createTeam(team, `Member Exit Race ${i}`)).ok);

    // The recipient is a non-Owner Captain: Captain membership on the Owner's team, not its owned_by.
    const invitation = await owner.createInvitation(team, recipient.email, 'owner');
    assert.ok(invitation.ok);
    const accepted = await member.acceptInvitation(invitation.code);
    assert.ok(accepted.ok);
    assert.equal(accepted.role, 'owner');
    const before = (await member.listTeams()).find(t => t.id === team);
    assert.equal(before?.role, 'owner');
    assert.equal(before?.owned_by, ownerAccount.userId);

    // A rejected deadlock must be visible here. The one legitimate rejection is the recipient's
    // leave arriving after the transfer has made them accountable Owner (OWNER_MEMBERSHIP).
    const [leave, transfer] = await Promise.allSettled([
      member.leaveTeam(team),
      owner.transferTeamOwnership(team, recipient.email),
    ]);
    const context = `iteration ${i} (${team})`;
    assert.ok(transfer.status === 'fulfilled',
      `${context}: transfer rejected: ${transfer.status === 'rejected' ? reasonText(transfer.reason) : ''}`);
    assert.ok(transfer.value.ok, `${context}: transfer refused: ${JSON.stringify(transfer.value)}`);
    if (leave.status === 'rejected') {
      assert.match(reasonText(leave.reason), /OWNER_MEMBERSHIP/,
        `${context}: leave failed for a reason other than the Owner membership guard`);
    } else {
      assert.deepEqual(leave.value, { ok: true }, `${context}: unexpected leave result`);
    }

    // Whichever call serialized first, ownership and membership must agree. In particular, a
    // successful leave cannot be the end state of a recipient who became Owner.
    const ownerTeam = (await owner.listTeams()).find(t => t.id === team);
    assert.ok(ownerTeam, `${context}: Owner lost visibility of the team`);
    assert.equal(ownerTeam.owned_by, recipient.userId, `${context}: transfer did not commit as the final Owner`);
    const recipientTeam = (await member.listTeams()).find(t => t.id === team);
    assert.ok(recipientTeam, `${context}: Owner recipient has no membership after the race`);
    assert.equal(recipientTeam.owned_by, recipient.userId, `${context}: recipient sees the wrong Owner`);
    assert.equal(recipientTeam.role, 'owner');
    const recipientMember = (await owner.listMembers(team)).find(m => m.user_id === recipient.userId);
    assert.equal(recipientMember?.role, 'owner', `${context}: Owner recipient membership is not Captain`);

    await assert.rejects(member.leaveTeam(team), /OWNER_MEMBERSHIP/,
      `${context}: an accountable Owner must not be able to leave`);
  }
});

// Real-stack-only stale-owner regression: the public wrapper's first Owner check is not enough. The
// private helper must recheck the actor after waiting on the team row lock.
test('[supabase] 12 concurrent Owner transfers and App Admin reassignments preserve the serialized Owner', async () => {
  const ownerAccount = await env.newUser('stale-owner-race-owner');
  const recipientA = await env.newUser('stale-owner-race-recipient-a');
  const recipientB = await env.newUser('stale-owner-race-recipient-b');
  for (const account of [ownerAccount, recipientA, recipientB]) {
    const quota = await adminGateway.adminSetTeamQuota(account.email, 50);
    assert.ok(quota.ok);
    assert.equal(quota.team_quota, 50);
  }
  const owner = ownerAccount.device('stale-owner-race-device');

  // A raised FORBIDDEN arrives as a GatewayError; a returned refusal is also a non-success. Both must
  // settle so the invariant can inspect the final owner after either serialization.
  const settle = async (p: Promise<{ ok: boolean }>): Promise<{ succeeded: boolean; detail: string }> => {
    try {
      const result = await p;
      return { succeeded: result.ok, detail: JSON.stringify(result) };
    } catch (e) {
      return { succeeded: false, detail: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
    }
  };

  for (let i = 0; i < 12; i++) {
    const team = uniq('stale-owner-race-team');
    assert.ok((await owner.createTeam(team, `Stale Owner Race ${i}`)).ok);

    const transfer = owner.transferTeamOwnership(team, recipientA.email);
    const reassignment = adminGateway.adminReassignTeamOwner(team, recipientB.email);
    const [transferOutcome, reassignmentOutcome] = await Promise.all([settle(transfer), settle(reassignment)]);

    const finalOwner = (await owner.listTeams()).find(t => t.id === team)?.owned_by;
    // Reassignment has no Owner precondition, so it supersedes a transfer that committed first.
    // Otherwise exactly one success picks its target; if both fail, the original Owner remains.
    const expectedOwner = reassignmentOutcome.succeeded ? recipientB.userId
      : transferOutcome.succeeded ? recipientA.userId
        : ownerAccount.userId;
    assert.equal(finalOwner, expectedOwner,
      `iteration ${i} (${team}): transfer=${transferOutcome.detail}; reassignment=${reassignmentOutcome.detail}`);
  }
});
