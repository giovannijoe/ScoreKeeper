// v0.9.0 simulated cloud for the browser tests: the in-memory FakeCloud (same rules as the database, proven by the shared contract
// suite) behind the same HTTP endpoints Supabase exposes to the app (Auth: /auth/v1/otp, /verify, /token, /logout; Data API:
// table reads and /rest/v1/rpc/<function>). The app's real AuthClient and SupabaseGateway talk to it exactly as to Supabase.
// Test-only controls under /__sim/ (read the emailed code, allow a first owner). Never part of a build. Started by playwright.config.ts.
//   node --experimental-strip-types tests/cloud-sim/server.ts        (port SK_SIM_PORT, default 54399)
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomBytes, randomInt } from 'node:crypto';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { GatewayError } from '../../src/sync/gateway.ts';

const PORT = Number(process.env.SK_SIM_PORT ?? 54399);
const ACCESS_SECONDS = Number(process.env.SK_SIM_ACCESS_SECONDS ?? 3600);
const cloud = new FakeCloud();
const allow = new Map<string, boolean>(); const codes = new Map<string, string>();
const access = new Map<string, { userId: string; expires: number }>(); const refresh = new Map<string, string>();

const token = () => randomBytes(24).toString('hex');
function session(userId: string) {
  const a = token(), r = token(); access.set(a, { userId, expires: Date.now() + ACCESS_SECONDS * 1000 }); refresh.set(r, userId);
  return { access_token: a, refresh_token: r, token_type: 'bearer', expires_in: ACCESS_SECONDS, user: { id: userId, email: cloud.users.get(userId)!.email } };
}
const userByEmail = (email: string) => [...cloud.users.values()].find(u => u.email === email) ?? null;
const invited = (email: string) => cloud.invitations.some(i => i.email === email && !i.accepted_at && !i.revoked_at && i.expires_at > cloud.now());

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'apikey, authorization, content-type, accept', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}
async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return {}; }
}
const eq = (q: URLSearchParams, k: string) => { const v = q.get(k); return v?.startsWith('eq.') ? decodeURIComponent(v.slice(3)) : null; };
function page<T>(rows: T[], q: URLSearchParams): T[] { const off = Number(q.get('offset') ?? 0), lim = Number(q.get('limit') ?? 1000); return rows.slice(off, off + lim); }
const pick = (row: Record<string, unknown>, select: string | null) => select && select !== '*' ? Object.fromEntries(select.split(',').map(k => [k, row[k]])) : row;

/** Row Level Security answers a non-member with no rows, not an error. */
async function rows<T>(fn: () => Promise<T[]>): Promise<T[]> { try { return await fn(); } catch (e) { if (e instanceof GatewayError && e.kind === 'forbidden') return []; throw e; } }

async function read(table: string, q: URLSearchParams, userId: string): Promise<unknown[]> {
  const g = cloud.gateway(userId, 'reader'), select = q.get('select');
  switch (table) {
    case 'teams': return page((await g.listTeams()).map(({ role: _r, ...t }) => pick(t, select)), q);
    case 'team_members': return page((await g.listTeams()).map(t => ({ team_id: t.id, role: t.role })), q);
    case 'team_players': return page(await rows(async () => (await g.teamRecords(eq(q, 'team_id')!)).players.map(p => pick(p as never, select))), q);
    case 'lineup_presets': return page(await rows(async () => (await g.teamRecords(eq(q, 'team_id')!)).presets.map(p => pick(p as never, select))), q);
    case 'scheduled_games': return page(await rows(async () => (await g.teamRecords(eq(q, 'team_id')!)).plans.map(p => pick(p as never, select))), q);
    case 'league_profiles': return page(await rows(async () => (await g.teamRecords(eq(q, 'team_id')!)).profiles.map(p => pick(p as never, select))), q);
    case 'games': {
      const id = eq(q, 'id');
      const teamId = eq(q, 'team_id');
      if (id && teamId) {
        const disposition = await g.gameDisposition(teamId, id);
        return disposition ? [pick(disposition, select)] : [];
      }
      if (id) { const c = await rows(async () => { const x = await g.gameConfig(id); return x ? [x] : []; }); return c.map(config => ({ config })); }
      return page(await rows(async () => (await g.listGames(eq(q, 'team_id')!)).map(r => pick(r as never, select))), q);
    }
    case 'game_events': {
      const after = Number((q.get('seq') ?? 'gt.0').slice(3));
      const events = await rows(() => g.gameEvents(eq(q, 'game_id')!, after));
      // PostgREST honours order before limit. The app's last-accepted-play read asks for seq.desc&limit=1.
      if (q.get('order') === 'seq.desc') events.sort((a, b) => b.seq - a.seq);
      return events.slice(0, Number(q.get('limit') ?? 1000));
    }
    default: throw new GatewayError('forbidden', 'FORBIDDEN', 403);
  }
}

type A = Record<string, never>;
function rpc(fn: string, a: A, userId: string): Promise<unknown> {
  const g = cloud.gateway(userId, (a.p_device_id as string | undefined) ?? 'none');
  switch (fn) {
    case 'create_team': return g.createTeam(a.p_team_id, a.p_name);
    case 'update_team_with_roe':
    case 'update_team': return g.updateTeam(a.p_team_id, a.p_expected_row_version, a.p_name, a.p_player_order, a.p_default_lineup, a.p_mutation_id ?? undefined, (a.p_team_type || undefined) as never, a.p_roe_default);
    case 'can_create_teams': return g.canCreateTeams();
    case 'rule_template_access': return g.ruleTemplateAccess();
    case 'publish_rule_template': return g.publishRuleTemplate(a.p_profile);
    case 'set_rule_template_publisher': return g.setRuleTemplatePublisher(a.p_template_id, a.p_email, a.p_grant);
    case 'account_status': return g.accountStatus();
    case 'request_league_admin': return g.requestLeagueAdmin(a.p_note ?? '');
    case 'transfer_team_ownership': return g.transferTeamOwnership(a.p_team_id, a.p_email);
    case 'admin_list_league_admin_requests': return g.adminListLeagueAdminRequests();
    case 'admin_decide_league_admin_request': return g.adminDecideLeagueAdminRequest(a.p_request_id, a.p_approve);
    case 'admin_set_league_admin': return g.adminSetLeagueAdmin(a.p_email, a.p_grant);
    case 'admin_set_team_quota': return g.adminSetTeamQuota(a.p_email, a.p_quota);
    case 'admin_list_league_admins': return g.adminListLeagueAdmins();
    case 'admin_list_team_ownership': return g.adminListTeamOwnership();
    case 'admin_reassign_team_owner': return g.adminReassignTeamOwner(a.p_team_id, a.p_email);
    case 'request_captain_account': return g.requestCaptainAccount(a.p_note ?? '');
    case 'captain_account_request_status': return g.captainAccountRequestStatus();
    case 'admin_list_captain_account_requests': return g.adminListCaptainAccountRequests();
    case 'admin_decide_captain_account_request': return g.adminDecideCaptainAccountRequest(a.p_request_id, a.p_approve);
    case 'admin_set_captain_account': return g.adminSetCaptainAccount(a.p_email, a.p_grant);
    case 'invitation_preview': return g.invitationPreview(a.p_code);
    case 'save_players': return g.savePlayers(a.p_team_id, a.p_players, a.p_mutation_id ?? undefined);
    case 'save_preset': return g.savePreset(a.p_team_id, a.p_preset_id, a.p_expected_row_version, a.p_name, a.p_lineup, a.p_bench, a.p_deleted, a.p_mutation_id ?? undefined);
    case 'save_scheduled_game': return g.saveScheduledGame(a.p_team_id, a.p_plan_id, a.p_expected_row_version, { opponent: a.p_opponent, date: a.p_game_date, time: a.p_game_time, side: a.p_side, profileId: a.p_profile_id, profileVersion: a.p_profile_version, lineup: a.p_lineup, bench: a.p_bench, notAttending: a.p_not_attending }, a.p_deleted, a.p_mutation_id ?? undefined);
    case 'start_scheduled_game': return g.startScheduledGame(a.p_team_id, a.p_plan_id, a.p_device_id, a.p_config);
    case 'manage_started_scheduled_game': return g.manageStartedScheduledGame(a.p_team_id, a.p_plan_id, a.p_expected_row_version, a.p_operation, a.p_new_game_id ?? null, a.p_mutation_id ?? undefined);
    case 'add_profile_version': return g.addProfileVersion(a.p_team_id, a.p_profile);
    case 'delete_team': return g.deleteTeam(a.p_team_id);
    case 'create_invitation': return g.createInvitation(a.p_team_id, a.p_email, a.p_role);
    case 'revoke_invitation': return g.revokeInvitation(a.p_invitation_id);
    case 'accept_invitation': return g.acceptInvitation(a.p_code);
    case 'list_team_members': return g.listMembers(a.p_team_id);
    case 'change_role': return g.changeRole(a.p_team_id, a.p_user_id, a.p_role);
    case 'remove_member': return g.removeMember(a.p_team_id, a.p_user_id);
    case 'leave_team': return g.leaveTeam(a.p_team_id);
    case 'create_game': return g.createGame(a.p_team_id, a.p_config);
    case 'append_game_events': return g.appendEvents(a.p_game_id, a.p_expected_version, a.p_base_hash, a.p_authority_epoch, a.p_events, a.p_summary);
    case 'claim_scoring': return g.claimScoring(a.p_game_id, a.p_expected_epoch);
    case 'release_scoring': return g.releaseScoring(a.p_game_id, a.p_authority_epoch, a.p_expected_version);
    case 'take_over_scoring': return g.takeOverScoring(a.p_game_id, a.p_expected_epoch);
    case 'discard_game': return g.discardGame(a.p_game_id, a.p_expected_version);
    case 'undiscard_game': return g.undiscardGame(a.p_game_id);
    case 'reopen_game': return g.reopenGame(a.p_game_id, a.p_expected_version);
    case 'report_client_error': return Promise.resolve({ ok: true });
    default: return Promise.reject(new GatewayError('forbidden', 'FORBIDDEN', 403));
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`), path = url.pathname;
    if (req.method === 'OPTIONS') return send(res, 204, undefined);
    // ---- test controls ----
    if (path === '/__sim/health') return send(res, 200, { ok: true });
    if (path === '/__sim/otp') return send(res, codes.has(url.searchParams.get('email') ?? '') ? 200 : 404, { code: codes.get(url.searchParams.get('email') ?? '') ?? null });
    if (path === '/__sim/game') { const g = cloud.games.get(url.searchParams.get('id') ?? ''); return send(res, g ? 200 : 404, g ? { version: g.version, head_hash: g.head_hash, discarded_at: g.discarded_at } : {}); }
    if (path === '/__sim/allow' && req.method === 'POST') { const b = await body(req); allow.set(String(b.email).toLowerCase(), b.teamAdmin !== false); return send(res, 200, { ok: true }); }
    if (path === '/__sim/app-admin' && req.method === 'POST') { const email = String((await body(req)).email).toLowerCase(); const u = userByEmail(email); if (u) cloud.appAdmins.add(u.id); return send(res, u ? 200 : 404, { ok: !!u }); }
    // ---- Auth (GoTrue) ----
    if (path === '/auth/v1/otp' && req.method === 'POST') {
      const b = await body(req), email = String(b.email ?? '').trim().toLowerCase();
      if (!userByEmail(email) && !allow.has(email) && !invited(email)) return send(res, 403, { code: 403, error_code: 'signup_disabled', msg: 'ScoreKeeper is invitation-only. Ask your team owner for an invitation.' });
      codes.set(email, String(randomInt(0, 1_000_000)).padStart(6, '0')); return send(res, 200, {});
    }
    if (path === '/auth/v1/verify' && req.method === 'POST') {
      const b = await body(req), email = String(b.email ?? '').trim().toLowerCase();
      if (b.type !== 'email' || !codes.has(email) || codes.get(email) !== b.token) return send(res, 403, { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' });
      codes.delete(email);
      return send(res, 200, session((userByEmail(email) ?? cloud.addUser(email, { teamAdmin: allow.get(email) ?? false })).id)); // on the sign-up list = team admin, as on the real server
    }
    if (path === '/auth/v1/token' && req.method === 'POST') {
      const r = String((await body(req)).refresh_token ?? ''), userId = refresh.get(r);
      if (!userId) return send(res, 400, { error: 'invalid_grant', error_code: 'refresh_token_not_found', error_description: 'Invalid Refresh Token' });
      refresh.delete(r); return send(res, 200, session(userId));
    }
    if (path === '/auth/v1/logout') { access.delete((req.headers.authorization ?? '').replace(/^Bearer /, '')); return send(res, 204, undefined); }
    // ---- Data API (PostgREST) ----
    const m = /^\/rest\/v1\/(rpc\/)?([a-z_]+)$/.exec(path);
    if (!m) return send(res, 404, { message: 'not found' });
    if (req.method === 'GET' && path === '/rest/v1/rule_templates') {
      const templates = [...cloud.ruleTemplates.values()].sort((a, b) => a.profileId.localeCompare(b.profileId) || a.version - b.version);
      return send(res, 200, page(templates.map(body => ({ body })), url.searchParams));
    }
    const t = access.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
    if (!t) return send(res, 401, { code: '42501', message: 'permission denied' }); // anonymous: no grants
    if (t.expires <= Date.now()) return send(res, 401, { code: 'PGRST301', message: 'JWT expired' });
    const result = m[1] ? await rpc(m[2], (await body(req)) as A, t.userId) : await read(m[2], url.searchParams, t.userId);
    return send(res, 200, result);
  } catch (e) {
    if (e instanceof GatewayError) {
      if (e.kind === 'forbidden') return send(res, 403, { code: '42501', message: e.message });
      if (e.kind === 'invalid') return send(res, 400, { code: /LAST_OWNER/.test(e.message) ? '55000' : '22023', message: e.message });
    }
    return send(res, 500, { message: e instanceof Error ? e.message : String(e) });
  }
});
server.listen(PORT, '127.0.0.1', () => process.stdout.write(`simulated cloud on http://127.0.0.1:${PORT}\n`));
