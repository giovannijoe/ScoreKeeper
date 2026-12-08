// v0.9.0 Milestone 5: after a restore, proves that sign-in, permissions, team memberships and historical games came back:
// a restored user signs in with an email code and gets the SAME user id, sees exactly their teams with their roles and every game of
// those teams, and a game downloaded from the restored cloud replays to the same result as in the backup. A user outside the team
// sees none of its data and cannot invite to it.
//
//   Test stack (CI):   SK_SUPABASE_URL=http://127.0.0.1:54321 SK_SUPABASE_KEY=<local key> SK_SUPABASE_ADMIN_KEY=<local service key> \
//                        node --experimental-strip-types scripts/backup/access-check.ts restore.sql
//                      (codes come from the local stack's admin API; refused for any non-local address)
//   Recovery drill:    SK_SUPABASE_URL=https://<new-ref>.supabase.co SK_SUPABASE_KEY=sb_publishable_… \
//                        node --experimental-strip-types scripts/backup/access-check.ts restore.sql --email you@example.com
//                      (the code is emailed to you by the restored project, and you type it here)
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { AuthClient, memorySessionStorage } from '../../src/sync/auth.ts';
import { SupabaseGateway } from '../../src/sync/supabaseGateway.ts';
import { chainHashes } from '../../src/sync/canonical.ts';
import { replay } from '../../src/domain/engine.ts';
import type { GameEvent } from '../../src/domain/types.ts';
import { accessPlan, parseDump, rowsOf } from './dump.ts';
import { expectInvitationForbidden } from './invitation-check.ts';

const URL_ = process.env.SK_SUPABASE_URL ?? '', KEY = process.env.SK_SUPABASE_KEY ?? '', ADMIN = process.env.SK_SUPABASE_ADMIN_KEY ?? '';
const args = process.argv.slice(2); const file = args[0]; const emailArg = args.includes('--email') ? args[args.indexOf('--email') + 1] : null;
const problems: string[] = []; const ok = (m: string) => console.log(`  PASS  ${m}`); const bad = (m: string) => { problems.push(m); console.log(`  FAIL  ${m}`); };
if (!file || !URL_ || !KEY) { console.error('Usage: SK_SUPABASE_URL=… SK_SUPABASE_KEY=… access-check.ts <restore.sql> [--email <you>]'); process.exit(2); }
const local = /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(URL_);
if (!emailArg && !local) { console.error('Without --email, only a local test stack is accepted (its admin key creates sign-in codes).'); process.exit(2); }
if (emailArg && !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(URL_) && !local) { console.error('SK_SUPABASE_URL must be https://<ref>.supabase.co'); process.exit(2); }
if (/^sb_secret_/.test(KEY)) { console.error('Use the publishable key, never a secret key.'); process.exit(2); }

const dump = parseDump(readFileSync(file, 'utf8'));
const users = rowsOf(dump.tables.get('auth.users')!), members = rowsOf(dump.tables.get('public.team_members')!), games = rowsOf(dump.tables.get('public.games')!);
const events = rowsOf(dump.tables.get('public.game_events')!);
// A deleted team (teams.deleted_at set) is kept in the database but hidden from everyone, so it is not expected to be visible.
const deletedTeams = new Set(rowsOf(dump.tables.get('public.teams')!).filter(t => t.deleted_at).map(t => t.id!));

async function signIn(email: string): Promise<AuthClient> {
  const auth = new AuthClient({ url: URL_, key: KEY }, memorySessionStorage());
  let code: string;
  if (emailArg) {
    const s = await auth.sendCode(email); if (!s.ok) throw new Error(`the code could not be sent: ${s.message}`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    code = (await rl.question(`  Type the 6-digit code emailed to ${email}: `)).trim(); rl.close();
  } else {
    const res = await fetch(`${URL_}/auth/v1/admin/generate_link`, { method: 'POST', headers: { apikey: ADMIN, Authorization: `Bearer ${ADMIN}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'magiclink', email }) });
    const d = await res.json() as Record<string, unknown>; if (!res.ok) throw new Error(`generate_link ${res.status}`);
    code = String(d.email_otp ?? (d.properties as Record<string, unknown> | undefined)?.email_otp ?? '');
  }
  const v = await auth.verifyCode(email, code); if (!v.ok) throw new Error(`sign-in failed: ${v.message}`);
  return auth;
}

/** Everything this user should see, from the backup, against what the restored cloud shows them. */
async function checkUser(label: string, email: string, focusTeam: string | null) {
  const u = users.find(x => (x.email ?? '').toLowerCase() === email.toLowerCase());
  if (!u) { bad(`${label}: ${email} is not a user in this backup`); return; }
  const auth = await signIn(email); const session = auth.session()!;
  if (session.userId === u.id) ok(`${label}: signed in with an email code and kept the same user id (${u.id.slice(0, 8)}…)`); else bad(`${label}: signed in as ${session.userId}, the backup has ${u.id}`);
  const gw = new SupabaseGateway(auth, `restore-check-${label}`);
  const want = new Map(members.filter(m => m.user_id === u.id && !deletedTeams.has(m.team_id!)).map(m => [m.team_id!, m.role!]));
  const teams = await gw.listTeams(); const got = new Map(teams.map(t => [t.id, t.role]));
  const same = want.size === got.size && [...want].every(([t, r]) => got.get(t) === r);
  if (same) ok(`${label}: sees exactly their ${want.size} team(s), with the same roles`); else bad(`${label}: teams and roles differ (backup ${JSON.stringify([...want])}, restored ${JSON.stringify([...got])})`);
  for (const teamId of want.keys()) {
    const n = games.filter(g => g.team_id === teamId).length, seen = (await gw.listGames(teamId)).length;
    if (seen === n) ok(`${label}: team ${teamId}: all ${n} game(s) visible`); else bad(`${label}: team ${teamId}: ${seen} of ${n} games visible`);
  }
  if (focusTeam && !want.has(focusTeam)) {
    const seen = (await gw.listGames(focusTeam)).length, recs = await gw.teamRecords(focusTeam);
    if (seen === 0 && recs.players.length === 0) ok(`${label}: sees none of team ${focusTeam}'s games or roster`); else bad(`${label}: can see ${seen} games / ${recs.players.length} players of team ${focusTeam}`);
    await expectInvitationForbidden(gw.createInvitation(focusTeam, `nobody-${Date.now()}@example.com`, 'viewer'), focusTeam);
    ok(`${label}: cannot invite people to team ${focusTeam} (typed forbidden denial)`);
  }
  // One historical game in full: download, replay, compare with the backup.
  const deep = games.filter(g => want.has(g.team_id!) && Number(g.version) > 0).sort((a, b) => Number(b.version) - Number(a.version))[0];
  if (deep) {
    const config = await gw.gameConfig(deep.id!); const ev = await gw.gameEvents(deep.id!, 0);
    const log = ev.map(e => ({ id: e.event_id, at: e.at, action: e.action }) as GameEvent);
    const r = config ? replay(config, log) : null;
    const head = config ? chainHashes(config, log)[log.length] : '';
    const backupPlays = events.filter(e => e.game_id === deep.id).length;
    if (r?.ok && log.length === backupPlays && head === deep.head_hash) ok(`${label}: game ${deep.id} downloads (${log.length} plays), replays and matches the backup's hash`);
    else bad(`${label}: game ${deep.id} did not come back intact (${log.length} of ${backupPlays} plays${r && !r.ok ? `, replay: ${r.error.message}` : ''})`);
  }
  await auth.signOut().catch(() => {});
}

try {
  console.log(`Access check against ${URL_}`);
  if (emailArg) await checkUser('you', emailArg, null);
  else {
    const plan = accessPlan(dump); if (!plan) throw new Error('no team with games in this backup');
    await checkUser(plan.member.role, plan.member.email, plan.teamId);
    if (plan.outsider) await checkUser('outsider', plan.outsider.email, plan.teamId); else bad('the backup has no user outside the checked team, so cross-team access could not be tried');
  }
} catch (e) { bad(e instanceof Error ? e.message : String(e)); }
if (problems.length) { console.error(`ACCESS CHECK FAILED (${problems.length}).`); process.exit(1); }
console.log('ACCESS CHECK PASSED.');
