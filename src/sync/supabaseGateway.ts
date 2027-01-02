// v0.9.0 SupabaseGateway: the CloudGateway over Supabase's Data API (PostgREST) with the signed-in user's session.
// Reads are plain table selects (Row Level Security returns only the caller's teams); every write is one server function.
// Only the public project URL and the publishable key are used. No secret key exists in the app.
import type { LeagueProfile } from '../domain/profiles.ts';
import type { TeamType } from '../domain/teams.ts';
import type { GameConfig, GameEvent } from '../domain/types.ts';
import type { AuthClient, Fetch } from './auth.ts';
import { canonicalJson, eventPayload } from './canonical.ts';
import { GatewayError, isGatewayError } from './gateway.ts';
import type { CloudEvent, CloudGameRow, CloudGateway, CloudPlayer, CloudPreset, CloudProfile, CloudScheduledPlan, CloudTeam, AccountStatus, CaptainAccountRequest, CaptainAccountStatus, GameHead, GameSummary, InvitationPreview, LeagueAdmin, LeagueAdminRequest, Member, PlayerWrite, Refusal, Result, Role, RuleTemplateAccess, ScheduledPlanWrite, StartedScheduleOperation, StartedScheduleResult, TeamOwnership, TeamRecords } from './gateway.ts';

const PAGE = 1000; // supabase/config.toml max_rows
const GAME_COLUMNS = 'id,team_id,config_hash,version,head_hash,status,us,them,result,game_date,opponent,side,scorer_user_id,scorer_device_id,authority_epoch,discarded_at,reopened_at,updated_at';

export class SupabaseGateway implements CloudGateway {
  readonly deviceId: string; private auth: AuthClient; private fetchFn: Fetch;
  private teamRoeSupported = false;
  private readonly accountId: string | null;
  readonly signInId: string | undefined;
  constructor(auth: AuthClient, deviceId: string, fetchFn: Fetch = (i, init) => globalThis.fetch(i, init)) {
    this.auth = auth; this.deviceId = deviceId; this.fetchFn = fetchFn;
    const session = auth.session();
    this.accountId = session?.userId ?? null;
    this.signInId = session?.signInId;
  }
  get userId(): string | null {
    const current = this.auth.session();
    return current?.userId === this.accountId && current?.signInId === this.signInId ? this.accountId : null;
  }
  private assertAccount() { if (!this.userId) throw new GatewayError('signed-out', 'This cloud session is no longer active.'); }

  /** One HTTP call with the user's token; refreshes and retries once when the token has just expired. */
  private async request(method: 'GET' | 'POST', path: string, body?: string, { retried = false, cache }: { retried?: boolean; cache?: RequestCache } = {}): Promise<unknown> {
    this.assertAccount();
    const token = await this.auth.accessToken();
    this.assertAccount();
    let res: Response;
    try { res = await this.fetchFn(`${this.auth.config.url}/rest/v1${path}`, { method, headers: { ...this.auth.headers(token), Accept: 'application/json' }, body, cache }); }
    catch { throw new GatewayError('unreachable', 'The cloud cannot be reached.'); }
    const text = await res.text().catch(() => '');
    this.assertAccount();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (res.ok) return data;
    const err = (data ?? {}) as { code?: string; message?: string };
    if (res.status === 401 && !retried && /JWT|PGRST30/i.test(`${err.code} ${err.message}`)) { await this.auth.refresh(); return this.request(method, path, body, { retried: true, cache }); }
    if (err.code === '42501' || res.status === 401 || res.status === 403) throw new GatewayError(res.status === 401 && !/^42501$/.test(err.code ?? '') ? 'signed-out' : 'forbidden', err.message ?? 'FORBIDDEN', res.status);
    if (err.code === '22023' || err.code === '55000' || err.code === '23514' || err.code === '22P02') throw new GatewayError('invalid', err.message ?? 'INVALID', res.status);
    if (res.status >= 500 || res.status === 429 || res.status === 408) throw new GatewayError('unreachable', 'The cloud is not available right now.', res.status);
    throw new GatewayError('server', err.message ?? `Unexpected answer (${res.status}).`, res.status);
  }
  private rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    // Canonical JSON keeps every value exactly as hashed (integers only; keys sorted), so the server computes the same hashes.
    return this.request('POST', `/rpc/${fn}`, canonicalJson(args)) as Promise<T>;
  }
  private async select<T>(table: string, query: string): Promise<T[]> {
    const out: T[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const page = (await this.request('GET', `/${table}?${query}&limit=${PAGE}&offset=${offset}`)) as T[] | null;
      out.push(...(page ?? []));
      if (!page || page.length < PAGE) return out;
    }
  }
  /** v0.9.2: a server that has not had the v0.9.2 migration yet answers 400 "column … does not exist" for the new columns. Read without them
   *  instead, so syncing (and every play upload) keeps working; the new features simply have nothing to show until the migration is applied. */
  private async selectNewColumns<T>(table: string, columns: string, oldColumns: string, rest: string, newColumn: string): Promise<T[]> {
    try { return await this.select<T>(table, `select=${columns}&${rest}`); }
    catch (e) {
      if (!(isGatewayError(e, 'server') && e.status === 400 && e.message.includes(newColumn))) throw e;
      return this.select<T>(table, `select=${oldColumns}&${rest}`);
    }
  }
  private eq(v: string) { return `eq.${encodeURIComponent(v)}`; }

  /**
   * v0.9.6: teams gained owned_by after team_type. Read the current shape first, then fall back in stages:
   * v0.9.5 (team_type, no owned_by) on a 400 mentioning owned_by; v0.9.1 (neither) on a 400 mentioning team_type.
   * The first stage also tolerates a v0.9.1 server naming team_type, which is then retried through the same
   * v0.9.5 -> v0.9.1 helper. An old server returns team_type/owned_by as undefined rather than failing the sync.
   */
  private async selectTeamRows(): Promise<Omit<CloudTeam, 'role'>[]> {
    const v096 = 'id,name,player_order,default_lineup,team_type,owned_by,row_version,created_at,updated_at';
    const v095 = 'id,name,player_order,default_lineup,team_type,row_version,created_at,updated_at';
    const v091 = 'id,name,player_order,default_lineup,row_version,created_at,updated_at';
    try {
      const rows = await this.select<Omit<CloudTeam, 'role'>>('teams', `select=${v096},roe_default&order=id.asc`);
      this.teamRoeSupported = true;
      return rows;
    } catch (e) {
      if (!(isGatewayError(e, 'server') && e.status === 400 && /roe_default|owned_by|team_type/.test(e.message))) throw e;
    }
    try { return await this.select<Omit<CloudTeam, 'role'>>('teams', `select=${v096}&order=id.asc`); }
    catch (e) {
      if (!(isGatewayError(e, 'server') && e.status === 400 && (e.message.includes('owned_by') || e.message.includes('team_type')))) throw e;
      return this.selectNewColumns<Omit<CloudTeam, 'role'>>('teams', v095, v091, 'order=id.asc', 'team_type');
    }
  }

  // ---- Reads ----
  async listTeams(): Promise<CloudTeam[]> {
    const uid = this.userId; if (!uid) throw new GatewayError('signed-out', 'Not signed in.');
    const [teams, mine] = await Promise.all([
      this.selectTeamRows(),
      this.select<{ team_id: string; role: Role }>('team_members', `select=team_id,role&user_id=${this.eq(uid)}`),
    ]);
    const roles = new Map(mine.map(m => [m.team_id, m.role]));
    return teams.flatMap(t => roles.has(t.id) ? [{ ...t, role: roles.get(t.id)! }] : []);
  }
  async teamRecords(teamId: string): Promise<TeamRecords> {
    const t = this.eq(teamId);
    const [players, presets, profiles, plans] = await Promise.all([
      // Optional roster metadata varies by server version. Request the row as deployed.
      this.select<CloudPlayer>('team_players', `select=*&team_id=${t}&order=player_id.asc`),
      this.select<CloudPreset>('lineup_presets', `select=preset_id,name,lineup,bench,row_version,deleted_at&team_id=${t}&order=preset_id.asc`),
      this.select<{ profile_id: string; version: number; body: LeagueProfile; content_hash: string }>('league_profiles', `select=profile_id,version,body,content_hash&team_id=${t}&order=profile_id.asc,version.asc`),
      this.select<CloudScheduledPlan>('scheduled_games', `select=plan_id,opponent,game_date,game_time,side,profile_id,profile_version,lineup,bench,not_attending,status,started_game_id,row_version,deleted_at&team_id=${t}&order=plan_id.asc`),
    ]);
    return { players, presets, profiles: profiles as CloudProfile[], plans };
  }
  listGames(teamId: string): Promise<CloudGameRow[]> { return this.select<CloudGameRow>('games', `select=${GAME_COLUMNS}&team_id=${this.eq(teamId)}&order=id.asc`); }
  async gameDisposition(teamId: string, gameId: string): Promise<Pick<CloudGameRow, 'discarded_at' | 'version' | 'head_hash'> | null> {
    const query = `select=discarded_at,version,head_hash&team_id=${this.eq(teamId)}&id=${this.eq(gameId)}`;
    const rows = await this.request('GET', `/games?${query}`, undefined, { cache: 'no-store' }) as Pick<CloudGameRow, 'discarded_at' | 'version' | 'head_hash'>[] | null;
    return rows?.[0] ?? null;
  }
  async gameConfig(gameId: string): Promise<GameConfig | null> {
    const rows = (await this.request('GET', `/games?select=config&id=${this.eq(gameId)}`)) as { config: GameConfig }[] | null;
    return rows?.[0]?.config ?? null;
  }
  async gameEvents(gameId: string, afterSeq: number): Promise<CloudEvent[]> {
    const out: CloudEvent[] = [];
    for (let after = afterSeq; ;) {
      const page = (await this.request('GET', `/game_events?select=seq,event_id,at,action,payload_hash,chain_hash,received_at&game_id=${this.eq(gameId)}&seq=gt.${after}&order=seq.asc&limit=${PAGE}`)) as CloudEvent[] | null;
      out.push(...(page ?? []));
      if (!page || page.length < PAGE) return out;
      after = page[page.length - 1].seq;
    }
  }
  async lastAcceptedPlayAt(gameId: string): Promise<string | null> {
    const rows = (await this.request('GET', `/game_events?select=received_at&game_id=${this.eq(gameId)}&order=seq.desc&limit=1`)) as Pick<CloudEvent, 'received_at'>[] | null;
    return rows?.[0]?.received_at ?? null;
  }

  // ---- Teams, rosters, presets, league profiles ----
  createTeam(teamId: string, name: string) { return this.rpc<Result<{ created: boolean; team_id: string; row_version: number }>>('create_team', { p_team_id: teamId, p_name: name }); }
  updateTeam(teamId: string, expectedRowVersion: number, name: string, playerOrder: string[], defaultLineup: { lineup: string[]; bench: string[] } | null, mutationId?: string, teamType?: TeamType, roeDefault?: boolean | null) {
    const withRoe = typeof roeDefault === 'boolean' || (this.teamRoeSupported && roeDefault === null);
    return this.rpc<Result<{ row_version: number }> | (Refusal & { row_version?: number })>(withRoe ? 'update_team_with_roe' : 'update_team', {
      p_team_id: teamId, p_expected_row_version: expectedRowVersion, p_name: name, p_player_order: playerOrder,
      p_default_lineup: defaultLineup, p_mutation_id: mutationId ?? null,
      ...(withRoe ? { p_team_type: teamType ?? '', p_roe_default: roeDefault } : teamType ? { p_team_type: teamType } : {}),
    });
  }
  savePlayers(teamId: string, players: PlayerWrite[], mutationId?: string) {
    return this.rpc<Result<{ row_versions: Record<string, number> }> | (Refusal & { conflicts?: { player_id: string; row_version: number }[] })>('save_players', { p_team_id: teamId, p_players: players, p_mutation_id: mutationId ?? null });
  }
  savePreset(teamId: string, presetId: string, expectedRowVersion: number, name: string, lineup: string[], bench: string[], deleted = false, mutationId?: string) {
    return this.rpc<Result<{ row_version: number }> | (Refusal & { row_version?: number })>('save_preset', { p_team_id: teamId, p_preset_id: presetId, p_expected_row_version: expectedRowVersion, p_name: name, p_lineup: lineup, p_bench: bench, p_deleted: deleted, p_mutation_id: mutationId ?? null });
  }
  addProfileVersion(teamId: string, profile: LeagueProfile) { return this.rpc<Result<{ created: boolean; content_hash: string }>>('add_profile_version', { p_team_id: teamId, p_profile: profile }); }
  deleteTeam(teamId: string) { return this.rpc<Result<object>>('delete_team', { p_team_id: teamId }); }

  // ---- Scheduled games (v0.9.5) ----
  saveScheduledGame(teamId: string, planId: string, expectedRowVersion: number, plan: ScheduledPlanWrite, deleted = false, mutationId?: string) {
    return this.rpc<Result<{ row_version: number }> | (Refusal & { row_version?: number; started_game_id?: string })>('save_scheduled_game', {
      p_team_id: teamId, p_plan_id: planId, p_expected_row_version: expectedRowVersion,
      p_opponent: plan.opponent, p_game_date: plan.date, p_game_time: plan.time, p_side: plan.side,
      p_profile_id: plan.profileId, p_profile_version: plan.profileVersion,
      p_lineup: plan.lineup, p_bench: plan.bench, p_not_attending: plan.notAttending,
      p_deleted: deleted, p_mutation_id: mutationId ?? null,
    });
  }
  startScheduledGame(teamId: string, planId: string, deviceId: string, config: GameConfig) {
    return this.rpc<Result<{ created: boolean; config_hash: string; already_started?: boolean; plan_id?: string } & GameHead> | (Refusal & { plan_id?: string; started_game_id?: string })>('start_scheduled_game', { p_team_id: teamId, p_plan_id: planId, p_device_id: deviceId, p_config: config });
  }
  manageStartedScheduledGame(teamId: string, planId: string, expectedRowVersion: number, operation: StartedScheduleOperation, newGameId: string | null = null, mutationId?: string) {
    return this.rpc<Result<StartedScheduleResult> | (Refusal & { row_version?: number })>('manage_started_scheduled_game', {
      p_team_id: teamId, p_plan_id: planId, p_expected_row_version: expectedRowVersion,
      p_operation: operation, p_new_game_id: newGameId, p_mutation_id: mutationId ?? null,
    });
  }

  // ---- Membership and invitations ----
  createInvitation(teamId: string, email: string, role: Role) { return this.rpc<Result<{ invitation_id: string; code: string; expires_at: string }>>('create_invitation', { p_team_id: teamId, p_email: email, p_role: role }); }
  revokeInvitation(invitationId: string) { return this.rpc<Result<object>>('revoke_invitation', { p_invitation_id: invitationId }); }
  acceptInvitation(code: string) { return this.rpc<Result<{ team_id: string; role: Role }> | (Refusal & { team_id?: string; role?: Role })>('accept_invitation', { p_code: code }); }
  invitationPreview(code: string) { return this.rpc<Result<InvitationPreview> | (Refusal & { team_name?: string; role?: Role })>('invitation_preview', { p_code: code }); }
  canCreateTeams() { return this.rpc<Result<{ can_create_teams: boolean }>>('can_create_teams', {}); }
  requestCaptainAccount(note = '') { return this.rpc<Result<{ request_id?: number; status: CaptainAccountStatus['status']; created_at?: string; already_captain_account?: boolean }>>('request_captain_account', { p_note: note }); }
  captainAccountRequestStatus() { return this.rpc<CaptainAccountStatus>('captain_account_request_status', {}); }
  adminListCaptainAccountRequests() { return this.rpc<CaptainAccountRequest[]>('admin_list_captain_account_requests', {}); }
  adminDecideCaptainAccountRequest(requestId: number, approve: boolean) { return this.rpc<Result<{ request_id: number; status: 'approved' | 'declined'; is_captain_account: boolean }>>('admin_decide_captain_account_request', { p_request_id: requestId, p_approve: approve }); }
  adminSetCaptainAccount(email: string, grant: boolean) { return this.rpc<Result<{ user_id: string; email: string; is_captain_account: boolean }>>('admin_set_captain_account', { p_email: email, p_grant: grant }); }

  // ---- v0.9.6 League Admin, account status and accountable ownership ----
  accountStatus() { return this.rpc<AccountStatus>('account_status', {}); }
  ruleTemplateAccess() { return this.rpc<RuleTemplateAccess>('rule_template_access', {}); }
  publishRuleTemplate(profile: LeagueProfile) {
    return this.rpc<Result<{ created: boolean }>>('publish_rule_template', { p_profile: profile });
  }
  setRuleTemplatePublisher(templateId: string, email: string, grant: boolean) {
    return this.rpc<void>('set_rule_template_publisher', { p_template_id: templateId, p_email: email, p_grant: grant });
  }
  requestLeagueAdmin(note = '') { return this.rpc<Result<{ request_id?: number; status: CaptainAccountStatus['status']; created_at?: string; already_league_admin?: boolean }>>('request_league_admin', { p_note: note }); }
  transferTeamOwnership(teamId: string, email: string) { return this.rpc<Result<{ owned_by_email: string; previous_owner?: string; new_owner?: string; prior_role?: Role | null }>>('transfer_team_ownership', { p_team_id: teamId, p_email: email }); }
  adminListLeagueAdminRequests() { return this.rpc<LeagueAdminRequest[]>('admin_list_league_admin_requests', {}); }
  adminDecideLeagueAdminRequest(requestId: number, approve: boolean) { return this.rpc<Result<{ request_id: number; status: 'approved' | 'declined'; is_league_admin: boolean }>>('admin_decide_league_admin_request', { p_request_id: requestId, p_approve: approve }); }
  adminSetLeagueAdmin(email: string, grant: boolean) { return this.rpc<Result<{ user_id: string; email: string; is_league_admin: boolean }>>('admin_set_league_admin', { p_email: email, p_grant: grant }); }
  adminSetTeamQuota(email: string, quota: number) { return this.rpc<Result<{ team_quota: number; owned_count: number }>>('admin_set_team_quota', { p_email: email, p_quota: quota }); }
  adminListLeagueAdmins() { return this.rpc<LeagueAdmin[]>('admin_list_league_admins', {}); }
  adminListTeamOwnership() { return this.rpc<TeamOwnership[]>('admin_list_team_ownership', {}); }
  adminReassignTeamOwner(teamId: string, email: string) { return this.rpc<Result<{ owned_by_email: string }>>('admin_reassign_team_owner', { p_team_id: teamId, p_email: email }); }
  listMembers(teamId: string) { return this.rpc<Member[]>('list_team_members', { p_team_id: teamId }); }
  changeRole(teamId: string, userId: string, role: Role) { return this.rpc<Result<object>>('change_role', { p_team_id: teamId, p_user_id: userId, p_role: role }); }
  removeMember(teamId: string, userId: string) { return this.rpc<Result<object>>('remove_member', { p_team_id: teamId, p_user_id: userId }); }
  leaveTeam(teamId: string) { return this.rpc<Result<object>>('leave_team', { p_team_id: teamId }); }

  // ---- Games ----
  createGame(teamId: string, config: GameConfig) { return this.rpc<Result<{ created: boolean; config_hash: string } & GameHead>>('create_game', { p_team_id: teamId, p_config: config, p_device_id: this.deviceId }); }
  appendEvents(gameId: string, expectedVersion: number, baseHash: string, epoch: number, events: readonly GameEvent[], summary: GameSummary | null) {
    return this.rpc<Result<{ appended: number; skipped: number; reached_version: number; reached_hash: string } & GameHead> | (Refusal & Partial<GameHead> & { event_id?: string })>('append_game_events', {
      p_game_id: gameId, p_expected_version: expectedVersion, p_base_hash: baseHash, p_authority_epoch: epoch, p_device_id: this.deviceId,
      p_events: events.map(eventPayload), p_summary: summary,
    });
  }
  claimScoring(gameId: string, expectedEpoch: number) { return this.rpc<Result<{ claimed: boolean } & GameHead> | (Refusal & Partial<GameHead>)>('claim_scoring', { p_game_id: gameId, p_device_id: this.deviceId, p_expected_epoch: expectedEpoch }); }
  releaseScoring(gameId: string, epoch: number, expectedVersion: number) { return this.rpc<Result<GameHead> | (Refusal & Partial<GameHead>)>('release_scoring', { p_game_id: gameId, p_device_id: this.deviceId, p_authority_epoch: epoch, p_expected_version: expectedVersion }); }
  takeOverScoring(gameId: string, expectedEpoch: number) { return this.rpc<Result<GameHead> | (Refusal & Partial<GameHead>)>('take_over_scoring', { p_game_id: gameId, p_device_id: this.deviceId, p_expected_epoch: expectedEpoch }); }
  discardGame(gameId: string, expectedVersion: number) { return this.rpc<Result<GameHead> | (Refusal & Partial<GameHead>)>('discard_game', { p_game_id: gameId, p_expected_version: expectedVersion }); }
  undiscardGame(gameId: string) { return this.rpc<Result<GameHead>>('undiscard_game', { p_game_id: gameId }); }
  reopenGame(gameId: string, expectedVersion: number) { return this.rpc<Result<{ reopened: boolean } & GameHead> | (Refusal & Partial<GameHead>)>('reopen_game', { p_game_id: gameId, p_expected_version: expectedVersion }); }
  reportError(appVersion: string, kind: string, message: string) { return this.rpc<Result<object>>('report_client_error', { p_app_version: appVersion, p_kind: kind, p_message: message }); }
}
