// v0.9.0 FakeCloud: an in-memory server with the SAME rules as the Supabase functions (supabase/migrations/*_v090_functions.sql):
// roles, Row Level Security on reads, version and row-version checks, scoring authority, idempotent hash-chained appends.
// Tests only. Nothing in the app imports it, so it is never part of a production build.
// The shared contract suite (tests/v09/contract.ts) runs against this fake and against a real local Supabase stack in CI.
import type { LeagueProfile } from '../domain/profiles.ts';
import type { TeamType } from '../domain/teams.ts';
import type { GameConfig, GameEvent } from '../domain/types.ts';
import { canonicalJson, jsonbTextBytes, nextChainHash, sha256Hex } from './canonical.ts';
import { GatewayError } from './gateway.ts';
import type { CloudEvent, CloudGameRow, CloudGateway, CloudPlayer, CloudPreset, CloudProfile, CloudScheduledPlan, CloudTeam, AccountStatus, CaptainAccountRequest, CaptainAccountStatus, GameHead, GameSummary, LeagueAdmin, LeagueAdminRequest, LeagueAdminStatus, Member, PlayerWrite, Role, ScheduledPlanWrite, StartedScheduleOperation, StartedScheduleResult, TeamOwnership, TeamRecords } from './gateway.ts';

const RANK: Record<Role, number> = { viewer: 1, scorer: 2, co_captain: 3, owner: 4 }; // v0.9.4: as private.role_rank
const ACTION_TYPES = new Set(['play', 'runnerOut', 'opponentMode', 'opponentRun', 'opponentOut', 'opponentFence', 'quickScore', 'fenceReconcile', 'opponentRunsCorrection', 'endHalf', 'substitute', 'lineupMove', 'lineupAdd', 'courtesyRunner', 'availability', 'slotSkip', 'absentOut', 'coedChoice', 'declareFinal', 'timer', 'statResolve', 'endGame', 'group', 'undo']);
const forbidden = () => new GatewayError('forbidden', 'FORBIDDEN', 403);
const invalid = (detail: string) => new GatewayError('invalid', `INVALID: ${detail}`, 400);
/** v0.9.6 (Q-17): the accountable Owner's membership is structural; it cannot be removed, demoted or left. */
const ownerMembership = () => new GatewayError('forbidden', 'OWNER_MEMBERSHIP', 403);
const isId = (x: unknown): x is string => typeof x === 'string' && x.trim() !== '' && [...x].length <= 100;
const clone = <T>(x: T): T => structuredClone(x);

interface User { id: string; email: string }
interface TeamRow { id: string; name: string; player_order: string[]; default_lineup: { lineup: string[]; bench: string[] } | null; team_type: TeamType | null; roe_default?: boolean | null; owned_by: string | null; row_version: number; created_by: string; created_at: string; updated_at: string; deleted_at: string | null }
/** v0.9.6 (B-205): one row per account ever granted League Admin. Revoked rows keep their quota and history. */
export interface LeagueAdminRow { user_id: string; active: boolean; team_quota: number; granted_at: string; granted_by: string | null; revoked_at: string | null; revoked_by: string | null; updated_at: string }
interface Invitation { id: string; team_id: string; email: string; role: Role; code_hash: string; expires_at: number; accepted_at: string | null; revoked_at: string | null; created_by: string }
interface CaptainRequest { id: number; user_id: string; email: string; note: string; status: 'pending' | 'approved' | 'declined'; created_at: string; decided_at: string | null; decided_by: string | null }
interface GameRow { id: string; team_id: string; config: GameConfig; config_hash: string; version: number; head_hash: string; active_stack: string[]; status: 'active' | 'complete'; us: number | null; them: number | null; result: 'W' | 'L' | 'T' | null; scorer_user_id: string | null; scorer_device_id: string | null; authority_epoch: number; discarded_at: string | null; reopened_at?: string | null; reopened_by?: string | null; created_at: string; updated_at: string; events: CloudEvent[]; ids: Set<string> }

/** The Server trims only leading and trailing spaces (btrim), not all JavaScript whitespace (#74). */
const btrimCode = (code: string): string => code.replace(/^ +| +$/g, '');
export class FakeCloud {
  users = new Map<string, User>();
  teams = new Map<string, TeamRow>();
  members = new Map<string, Map<string, { role: Role; joined_at: string }>>(); // team -> user -> membership
  players = new Map<string, Map<string, CloudPlayer>>();
  presets = new Map<string, Map<string, CloudPreset>>();
  profiles = new Map<string, Map<string, CloudProfile>>();
  scheduled = new Map<string, Map<string, CloudScheduledPlan>>();
  invitations: Invitation[] = [];
  /** v0.9.6 (B-205): the one source of the account-level ability to create and own teams. */
  ruleTemplates = new Map<string, LeagueProfile>();
  templatePublishers = new Map<string, Set<string>>();
  leagueAdmins = new Map<string, LeagueAdminRow>();
  /** v0.9.5 (B-109): App Administrators and the Captain/League Admin request list. */
  appAdmins = new Set<string>();
  captainRequests: CaptainRequest[] = [];
  requestSeq = 0;
  failedPreviews = new Map<string, number[]>();
  games = new Map<string, GameRow>();
  mutations = new Map<string, unknown>();
  failedCodes = new Map<string, number[]>();
  /** Test controls: the clock, and a network that is down (every call fails as 'unreachable') or loses the response after committing. */
  now = (): number => Date.now();
  offline = false;
  loseNextResponse = false;
  calls = 0;
  private seq = 0;
  private id = (p: string) => `${p}-${++this.seq}`;
  private iso = () => new Date(this.now()).toISOString();

  /** Test accounts are League Admins (quota 5) unless said otherwise, so tests that only need a team to exist stay short. */
  addUser(email: string, opts: { teamAdmin?: boolean; appAdmin?: boolean } = {}): User {
    const u = { id: `00000000-0000-4000-8000-${String(++this.seq).padStart(12, '0')}`, email: email.toLowerCase() };
    this.users.set(u.id, u);
    if (opts.teamAdmin ?? true) this.leagueAdmins.set(u.id, this.newLeagueAdmin(u.id, null, 5));
    if (opts.appAdmin) this.appAdmins.add(u.id);
    return u;
  }
  /** A fresh active League Admin row; the caller decides whether it is new or a re-grant. */
  newLeagueAdmin(userId: string, grantedBy: string | null, quota: number): LeagueAdminRow {
    const now = this.nowIso();
    return { user_id: userId, active: true, team_quota: quota, granted_at: now, granted_by: grantedBy, revoked_at: null, revoked_by: null, updated_at: now };
  }
  isTeamAdmin(userId: string | null): boolean { return !!userId && this.leagueAdmins.get(userId)?.active === true; }
  isAppAdmin(userId: string | null): boolean { return !!userId && this.appAdmins.has(userId); }
  /** Non-deleted teams this account is the accountable Owner of (private.owned_count). */
  ownedCount(userId: string): number { return [...this.teams.values()].filter(t => t.owned_by === userId && !t.deleted_at).length; }
  isTeamOwner(teamId: string, userId: string | null): boolean {
    const t = this.teams.get(teamId);
    return !!t && !t.deleted_at && !!userId && t.owned_by === userId;
  }
  requireTeamOwner(teamId: string, userId: string | null): string {
    const uid = this.uid(userId);
    if (!this.isTeamOwner(teamId, uid)) throw forbidden();
    return uid;
  }
  gateway(userId: string | null, deviceId: string): FakeGateway { return new FakeGateway(this, userId, deviceId); }

  /** Runs one server call: offline check, then the call, then optionally "lose" the response after the work was committed. */
  async call<T>(fn: () => T): Promise<T> {
    this.calls++;
    await Promise.resolve();
    if (this.offline) throw new GatewayError('unreachable', 'The cloud cannot be reached.');
    const result = clone(fn());
    if (this.loseNextResponse) { this.loseNextResponse = false; throw new GatewayError('unreachable', 'The response was lost.'); }
    return result;
  }

  uid(userId: string | null): string { if (!userId || !this.users.has(userId)) throw forbidden(); return userId; }
  roleOf(teamId: string, userId: string | null): Role | null {
    const t = this.teams.get(teamId); if (!t || t.deleted_at || !userId) return null;
    return this.members.get(teamId)?.get(userId)?.role ?? null;
  }
  requireRole(teamId: string, userId: string | null, min: Role): Role {
    this.uid(userId); const r = this.roleOf(teamId, userId);
    if (!r || RANK[r] < RANK[min]) throw forbidden();
    return r;
  }
  remembered(userId: string, mutationId: string | undefined, fn: string): unknown { return mutationId ? this.mutations.get(`${userId}|${mutationId}|${fn}`) : undefined; }
  remember<T extends { ok: boolean }>(userId: string, mutationId: string | undefined, fn: string, result: T): T { if (mutationId && result.ok && !this.mutations.has(`${userId}|${mutationId}`)) { this.mutations.set(`${userId}|${mutationId}|${fn}`, clone(result)); this.mutations.set(`${userId}|${mutationId}`, true); } return result; }
  head(g: GameRow): GameHead { return { version: g.version, head_hash: g.head_hash, authority_epoch: g.authority_epoch, scorer_user_id: g.scorer_user_id, scorer_device_id: g.scorer_device_id, discarded: g.discarded_at !== null, status: g.status, reopened_at: g.reopened_at ?? null }; }
  newCode(): { code: string; hash: string } { const code = Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join(''); return { code, hash: sha256Hex(code) }; }
  nextId(p: string) { return this.id(p); }
  nowIso() { return this.iso(); }
}

export class FakeGateway implements CloudGateway {
  readonly userId: string | null; readonly deviceId: string; private s: FakeCloud;
  constructor(server: FakeCloud, userId: string | null, deviceId: string) { this.s = server; this.userId = userId; this.deviceId = deviceId; }

  listTeams(): Promise<CloudTeam[]> {
    return this.s.call(() => { const uid = this.s.uid(this.userId); return [...this.s.teams.values()].flatMap(t => { const role = this.s.roleOf(t.id, uid); return role ? [{ id: t.id, name: t.name, player_order: t.player_order, default_lineup: t.default_lineup, team_type: t.team_type, roe_default: t.roe_default ?? null, owned_by: t.owned_by, row_version: t.row_version, created_at: t.created_at, updated_at: t.updated_at, role }] : []; }); });
  }
  teamRecords(teamId: string): Promise<TeamRecords> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      if (!this.s.roleOf(teamId, uid)) return { players: [], presets: [], profiles: [], plans: [] }; // RLS: rows of other teams are simply not visible
      return { players: [...(this.s.players.get(teamId)?.values() ?? [])], presets: [...(this.s.presets.get(teamId)?.values() ?? [])], profiles: [...(this.s.profiles.get(teamId)?.values() ?? [])], plans: [...(this.s.scheduled.get(teamId)?.values() ?? [])] };
    });
  }
  listGames(teamId: string): Promise<CloudGameRow[]> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      if (!this.s.roleOf(teamId, uid)) return [];
      return [...this.s.games.values()].filter(g => g.team_id === teamId).map(g => ({ id: g.id, team_id: g.team_id, config_hash: g.config_hash, version: g.version, head_hash: g.head_hash, status: g.status, us: g.us, them: g.them, result: g.result, game_date: g.config.date, opponent: g.config.opponent, side: g.config.side, scorer_user_id: g.scorer_user_id, scorer_device_id: g.scorer_device_id, authority_epoch: g.authority_epoch, discarded_at: g.discarded_at, reopened_at: g.reopened_at ?? null, updated_at: g.updated_at }));
    });
  }
  gameDisposition(teamId: string, gameId: string): Promise<Pick<CloudGameRow, 'discarded_at' | 'version' | 'head_hash'> | null> {
    return this.s.call(() => {
      const game = this.s.games.get(gameId), uid = this.s.uid(this.userId);
      if (game?.team_id !== teamId || !this.s.roleOf(teamId, uid)) return null;
      return { discarded_at: game.discarded_at, version: game.version, head_hash: game.head_hash };
    });
  }
  gameConfig(gameId: string): Promise<GameConfig | null> {
    return this.s.call(() => { const uid = this.s.uid(this.userId); const g = this.s.games.get(gameId); return g && this.s.roleOf(g.team_id, uid) ? g.config : null; });
  }
  gameEvents(gameId: string, afterSeq: number): Promise<CloudEvent[]> {
    return this.s.call(() => { const uid = this.s.uid(this.userId); const g = this.s.games.get(gameId); return g && this.s.roleOf(g.team_id, uid) ? g.events.filter(e => e.seq > afterSeq) : []; });
  }
  lastAcceptedPlayAt(gameId: string): Promise<string | null> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); const g = this.s.games.get(gameId);
      if (!g || !this.s.roleOf(g.team_id, uid)) return null; // RLS: no visible row, like gameEvents
      return g.events.length ? g.events[g.events.length - 1].received_at ?? null : null;
    });
  }

  createTeam(teamId: string, name: string) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      if (!isId(teamId)) throw invalid('team id');
      if (typeof name !== 'string' || !name.trim() || [...name].length > 100) throw invalid('team name');
      const t = this.s.teams.get(teamId);
      if (t) {
        if (t.created_by === uid && !t.deleted_at && this.s.members.get(teamId)?.get(uid)?.role === 'owner') return { ok: true as const, created: false, team_id: t.id, row_version: t.row_version };
        return { ok: false as const, code: 'ID_TAKEN' as const };
      }
      const admin = this.s.leagueAdmins.get(uid);
      if (!admin?.active) return { ok: false as const, code: 'NOT_TEAM_ADMIN' as const, detail: 'Only a team admin can create a team. Ask the admin of an existing team to invite you.' };
      const owned = this.s.ownedCount(uid);
      if (owned >= admin.team_quota) return { ok: false as const, code: 'QUOTA' as const, quota: admin.team_quota, owned };
      const now = this.s.nowIso();
      this.s.teams.set(teamId, { id: teamId, name: name.trim(), player_order: [], default_lineup: null, team_type: null, owned_by: uid, row_version: 1, created_by: uid, created_at: now, updated_at: now, deleted_at: null });
      this.s.members.set(teamId, new Map([[uid, { role: 'owner', joined_at: now }]]));
      return { ok: true as const, created: true, team_id: teamId, row_version: 1 };
    });
  }
  updateTeam(teamId: string, expectedRowVersion: number, name: string, playerOrder: string[], defaultLineup: { lineup: string[]; bench: string[] } | null, mutationId?: string, teamType?: TeamType, roeDefault?: boolean | null) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'co_captain'); /* v0.9.4: was scorer */ const uid = this.userId!;
      const prior = this.s.remembered(uid, mutationId, 'update_team'); if (prior) return prior as { ok: true; row_version: number };
      if (typeof name !== 'string' || !name.trim() || [...name].length > 100) throw invalid('team name');
      if (teamType !== undefined && !['mens', 'womens', 'coed'].includes(teamType)) throw invalid('team type');
      if (!Array.isArray(playerOrder) || playerOrder.length > 60 || !playerOrder.every(isId)) throw invalid('player order');
      const t = this.s.teams.get(teamId)!;
      if (t.row_version !== expectedRowVersion) return { ok: false as const, code: 'ROW_VERSION_CONFLICT' as const, row_version: t.row_version };
      Object.assign(t, { name: name.trim(), player_order: [...playerOrder], default_lineup: defaultLineup ? clone(defaultLineup) : null, team_type: teamType ?? t.team_type, roe_default: roeDefault === undefined ? t.roe_default : roeDefault, row_version: t.row_version + 1, updated_at: this.s.nowIso() });
      return this.s.remember(uid, mutationId, 'update_team', { ok: true as const, row_version: t.row_version });
    });
  }
  savePlayers(teamId: string, rows: PlayerWrite[], mutationId?: string) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'co_captain'); /* v0.9.4: was scorer */ const uid = this.userId!;
      const prior = this.s.remembered(uid, mutationId, 'save_players'); if (prior) return prior as { ok: true; row_versions: Record<string, number> };
      if (!Array.isArray(rows) || rows.length < 1 || rows.length > 60) throw invalid('players must be a list of 1 to 60 rows');
      const table = this.s.players.get(teamId) ?? new Map<string, CloudPlayer>(); const seen = new Set<string>(); const conflicts: { player_id: string; row_version: number }[] = [];
      for (const r of rows) {
        if (!r || !isId(r.player_id)) throw invalid('player id');
        if (seen.has(r.player_id)) throw invalid('player listed twice'); seen.add(r.player_id);
        if (typeof r.name !== 'string' || [...r.name].length > 100) throw invalid('player name');
        if (typeof r.number !== 'string' || [...r.number].length > 12) throw invalid('player number');
        if (r.category !== null && r.category !== 'M' && r.category !== 'F') throw invalid('player category');
        if (r.roster_status !== undefined && r.roster_status !== null && !['regular', 'call_up', 'inactive'].includes(r.roster_status)) throw invalid('roster status');
        if (!Number.isSafeInteger(r.expected_row_version) || r.expected_row_version < 0) throw invalid('expected_row_version');
        const current = table.get(r.player_id)?.row_version ?? 0;
        if (current !== r.expected_row_version) conflicts.push({ player_id: r.player_id, row_version: current });
      }
      if (conflicts.length) return { ok: false as const, code: 'ROW_VERSION_CONFLICT' as const, conflicts };
      if ([...table.keys()].filter(k => !seen.has(k)).length + seen.size > 200) return { ok: false as const, code: 'QUOTA' as const, detail: 'At most 200 player records per team' };
      const next = new Map(table); const versions: Record<string, number> = {}; const now = this.s.nowIso();
      for (const r of rows) {
        const old = next.get(r.player_id);
        // A status wins over `active`; a device that sends only `active` leaves a call-up a call-up and moves players to or from inactive.
        const status = r.roster_status ?? null; const active = status ? status !== 'inactive' : r.active;
        const kept = status ?? (active && old?.roster_status !== 'inactive' ? old?.roster_status ?? null : null);
        const row: CloudPlayer = { imported_player_ids: old?.imported_player_ids ?? [], player_id: r.player_id, name: r.name, number: r.number ?? '', category: r.category, active, roster_status: kept, removed_at: r.removed ? (old?.removed_at ?? now) : null, row_version: (old?.row_version ?? 0) + 1 };
        next.set(r.player_id, row); versions[r.player_id] = row.row_version;
      }
      if ([...next.values()].filter(p => p.removed_at === null).length > 60) throw invalid('a roster holds at most 60 players');
      this.s.players.set(teamId, next);
      return this.s.remember(uid, mutationId, 'save_players', { ok: true as const, row_versions: versions });
    });
  }
  savePreset(teamId: string, presetId: string, expectedRowVersion: number, name: string, lineup: string[], bench: string[], deleted = false, mutationId?: string) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'co_captain'); /* v0.9.4: was scorer */ const uid = this.userId!;
      const prior = this.s.remembered(uid, mutationId, 'save_preset'); if (prior) return prior as { ok: true; row_version: number };
      if (!isId(presetId)) throw invalid('preset id');
      if (typeof name !== 'string' || !name.trim() || [...name].length > 100) throw invalid('preset name');
      for (const [list, label] of [[lineup, 'lineup'], [bench, 'bench']] as const) if (!Array.isArray(list) || list.length > 60 || !list.every(isId)) throw invalid(label);
      const table = this.s.presets.get(teamId) ?? new Map<string, CloudPreset>(); const current = table.get(presetId)?.row_version ?? 0;
      if (current !== expectedRowVersion) return { ok: false as const, code: 'ROW_VERSION_CONFLICT' as const, row_version: current };
      if (current === 0 && table.size >= 60) return { ok: false as const, code: 'QUOTA' as const, detail: 'At most 60 preset records per team' };
      const old = table.get(presetId);
      const next = new Map(table); next.set(presetId, { preset_id: presetId, name: name.trim(), lineup: [...lineup], bench: [...bench], row_version: current + 1, deleted_at: deleted ? (old?.deleted_at ?? this.s.nowIso()) : null });
      if ([...next.values()].filter(p => p.deleted_at === null).length > 20) throw invalid('at most 20 lineup presets');
      this.s.presets.set(teamId, next);
      return this.s.remember(uid, mutationId, 'save_preset', { ok: true as const, row_version: current + 1 });
    });
  }
  saveScheduledGame(teamId: string, planId: string, expectedRowVersion: number, plan: ScheduledPlanWrite, deleted = false, mutationId?: string) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'co_captain'); const uid = this.userId!;
      const prior = this.s.remembered(uid, mutationId, 'save_scheduled_game'); if (prior) return prior as { ok: true; row_version: number };
      if (!isId(planId)) throw invalid('plan id');
      if (typeof plan.opponent !== 'string' || !plan.opponent.trim() || [...plan.opponent.trim()].length > 100) throw invalid('opponent');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(plan.date)) throw invalid('game date');
      if (plan.time !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(plan.time)) throw invalid('game time');
      if (plan.side !== 'away' && plan.side !== 'home') throw invalid('side');
      if (!isId(plan.profileId) || !Number.isSafeInteger(plan.profileVersion) || plan.profileVersion < 1 || plan.profileVersion > 100000) throw invalid('profile');
      for (const [list, label] of [[plan.lineup, 'lineup'], [plan.bench, 'bench'], [plan.notAttending, 'not attending']] as const) if (!Array.isArray(list) || list.length > 60 || !list.every(isId)) throw invalid(label);
      const ids = [...plan.lineup, ...plan.bench, ...plan.notAttending];
      if (new Set(ids).size !== ids.length) throw invalid('a player appears twice in the scheduled lineup');
      const table = new Map(this.s.scheduled.get(teamId) ?? new Map<string, CloudScheduledPlan>()); const old = table.get(planId);
      const current = old?.row_version ?? 0;
      if (current !== expectedRowVersion) return { ok: false as const, code: 'ROW_VERSION_CONFLICT' as const, row_version: current };
      if (old?.status === 'started') return { ok: false as const, code: 'ALREADY_STARTED' as const, row_version: current, started_game_id: old.started_game_id ?? undefined };
      if (current === 0 && deleted) throw invalid('a new scheduled game cannot start deleted');
      if (current === 0 && [...table.values()].filter(p => p.status === 'scheduled' && p.deleted_at === null).length >= 200) return { ok: false as const, code: 'QUOTA' as const, detail: 'At most 200 scheduled games per team' };
      const now = this.s.nowIso();
      const row: CloudScheduledPlan = {
        plan_id: planId, opponent: plan.opponent.trim(), game_date: plan.date, game_time: plan.time, side: plan.side,
        profile_id: plan.profileId, profile_version: plan.profileVersion, lineup: [...plan.lineup], bench: [...plan.bench], not_attending: [...plan.notAttending],
        status: old?.status ?? 'scheduled', started_game_id: old?.started_game_id ?? null,
        row_version: current + 1, deleted_at: deleted ? (old?.deleted_at ?? now) : null,
      };
      table.set(planId, row); this.s.scheduled.set(teamId, table);
      return this.s.remember(uid, mutationId, 'save_scheduled_game', { ok: true as const, row_version: row.row_version });
    });
  }
  startScheduledGame(teamId: string, planId: string, deviceId: string, config: GameConfig) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'scorer');
      if (!isId(deviceId)) throw invalid('device id');
      if (!config || typeof config !== 'object') throw invalid('config');
      if (!isId(config.id)) throw invalid('game id');
      const table = new Map(this.s.scheduled.get(teamId) ?? new Map<string, CloudScheduledPlan>()); const plan = table.get(planId);
      if (!plan) throw forbidden();
      if (plan.deleted_at) return { ok: false as const, code: 'PLAN_CANCELLED' as const };
      if (plan.status === 'started') {
        const g = plan.started_game_id ? this.s.games.get(plan.started_game_id) : undefined;
        if (g && plan.started_game_id === config.id) {
          if (config.opponent !== plan.opponent || config.date !== plan.game_date || config.side !== plan.side) throw invalid('scheduled opponent, date and side must match the plan');
          const hash = sha256Hex(canonicalJson(config));
          if (g.config_hash !== hash) return { ok: false as const, code: 'ID_TAKEN' as const };
          return { ok: true as const, created: false, config_hash: hash, already_started: true, plan_id: planId, plan_row_version: plan.row_version, ...this.s.head(g) };
        }
        return { ok: false as const, code: 'PLAN_ALREADY_STARTED' as const, plan_id: planId, started_game_id: plan.started_game_id ?? undefined };
      }
      if (config.opponent !== plan.opponent || config.date !== plan.game_date || config.side !== plan.side) throw invalid('scheduled opponent, date and side must match the plan');
      const created = this.createGameNow(teamId, config);
      if (!created.ok) return created;
      const started: CloudScheduledPlan = { ...plan, status: 'started', started_game_id: config.id, row_version: plan.row_version + 1 };
      table.set(planId, started); this.s.scheduled.set(teamId, table);
      return { ...created, already_started: false, plan_id: planId, plan_row_version: started.row_version };
    });
  }
  /** v1.3.4 (#125, D-110): the audited started scheduled-game action. Same order and checks as the SQL RPC. */
  manageStartedScheduledGame(teamId: string, planId: string, expectedRowVersion: number, operation: StartedScheduleOperation, newGameId: string | null = null, mutationId?: string) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'co_captain'); const uid = this.userId!;
      const prior = this.s.remembered(uid, mutationId, 'manage_started_scheduled_game'); if (prior) return prior as { ok: true } & StartedScheduleResult;
      if (!isId(planId)) throw invalid('plan id');
      if (operation !== 'remove' && operation !== 'repoint') throw invalid('operation');
      if (operation === 'repoint' && !isId(newGameId)) throw invalid('new game id');
      const table = new Map(this.s.scheduled.get(teamId) ?? new Map<string, CloudScheduledPlan>());
      const old = table.get(planId);
      if (!old) return { ok: false as const, code: 'NOT_FOUND' as const };
      if (old.row_version !== expectedRowVersion) return { ok: false as const, code: 'ROW_VERSION_CONFLICT' as const, row_version: old.row_version };
      if (old.deleted_at) return { ok: false as const, code: 'ALREADY_REMOVED' as const, row_version: old.row_version };
      if (old.status !== 'started' || !old.started_game_id) return { ok: false as const, code: 'NOT_STARTED' as const, row_version: old.row_version };
      const oldGameId = old.started_game_id;
      const now = this.s.nowIso();
      let row: CloudScheduledPlan;
      if (operation === 'remove') {
        row = { ...old, deleted_at: now, row_version: old.row_version + 1 };
      } else {
        if (newGameId === oldGameId) return { ok: false as const, code: 'INVALID_TARGET' as const, row_version: old.row_version };
        const target = this.s.games.get(newGameId!);
        const usedByOther = [...this.s.scheduled.entries()].some(([tid, plans]) => [...plans.values()].some(p =>
          p.started_game_id === newGameId && p.status === 'started' && !p.deleted_at && (tid !== teamId || p.plan_id !== planId)));
        if (!target || target.team_id !== teamId || target.discarded_at || usedByOther) {
          return { ok: false as const, code: 'INVALID_TARGET' as const, row_version: old.row_version };
        }
        row = { ...old, started_game_id: newGameId!, row_version: old.row_version + 1 };
      }
      table.set(planId, row); this.s.scheduled.set(teamId, table);
      const result = {
        ok: true as const, plan_id: planId, row_version: row.row_version, status: row.status,
        started_game_id: row.started_game_id, deleted_at: row.deleted_at,
      };
      return this.s.remember(uid, mutationId, 'manage_started_scheduled_game', result);
    });
  }
  addProfileVersion(teamId: string, profile: LeagueProfile) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'owner'); // v0.9.2: a team's custom profiles are managed by its owners
      if (!profile || typeof profile !== 'object' || !isId(profile.profileId)) throw invalid('profileId');
      if (!Number.isSafeInteger(profile.version) || profile.version < 1 || profile.version > 100000) throw invalid('profile version');
      if (profile.profileId.startsWith('seed-')) return { ok: false as const, code: 'BUILT_IN_PROFILE' as const };
      const hash = sha256Hex(canonicalJson(profile));
      const table = this.s.profiles.get(teamId) ?? new Map<string, CloudProfile>(); const key = `${profile.profileId}@${profile.version}`;
      const existing = table.get(key);
      if (existing) return existing.content_hash === hash ? { ok: true as const, created: false, content_hash: hash } : { ok: false as const, code: 'PROFILE_VERSION_EXISTS' as const };
      if (table.size >= 200) return { ok: false as const, code: 'QUOTA' as const, detail: 'At most 200 league profile versions per team' };
      table.set(key, { profile_id: profile.profileId, version: profile.version, body: clone(profile), content_hash: hash }); this.s.profiles.set(teamId, table);
      return { ok: true as const, created: true, content_hash: hash };
    });
  }
  deleteTeam(teamId: string) {
    return this.s.call(() => {
      this.s.requireTeamOwner(teamId, this.userId);
      this.s.teams.get(teamId)!.deleted_at = this.s.nowIso();
      return { ok: true as const };
    });
  }

  createInvitation(teamId: string, email: string, role: Role) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      // v0.9.6: inviting a new accountable Owner is Owner-only; every other role is Captain-level.
      if (role === 'owner') this.s.requireTeamOwner(teamId, uid);
      else this.s.requireRole(teamId, uid, 'owner');
      const e = (email ?? '').trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 254) throw invalid('email');
      if (!['owner', 'co_captain', 'scorer', 'viewer'].includes(role)) throw invalid('role');
      if ([...(this.s.members.get(teamId)?.keys() ?? [])].some(u => this.s.users.get(u)?.email === e)) return { ok: false as const, code: 'ALREADY_MEMBER' as const };
      const open = (i: Invitation) => i.team_id === teamId && !i.accepted_at && !i.revoked_at;
      if (this.s.invitations.filter(i => open(i) && i.email !== e && i.expires_at > this.s.now()).length >= 30) return { ok: false as const, code: 'QUOTA' as const, detail: 'At most 30 open invitations per team' };
      for (const i of this.s.invitations) if (open(i) && i.email === e) i.revoked_at = this.s.nowIso();
      const { code, hash } = this.s.newCode(); const expires = this.s.now() + 7 * 86400000;
      const inv: Invitation = { id: this.s.nextId('inv'), team_id: teamId, email: e, role, code_hash: hash, expires_at: expires, accepted_at: null, revoked_at: null, created_by: uid };
      this.s.invitations.push(inv);
      return { ok: true as const, invitation_id: inv.id, code, expires_at: new Date(expires).toISOString() };
    });
  }
  revokeInvitation(invitationId: string) {
    return this.s.call(() => {
      this.s.uid(this.userId); const inv = this.s.invitations.find(i => i.id === invitationId); if (!inv) throw forbidden();
      this.s.requireRole(inv.team_id, this.userId, 'owner');
      if (inv.accepted_at || inv.revoked_at) return { ok: false as const, code: 'NOT_OPEN' as const };
      inv.revoked_at = this.s.nowIso(); return { ok: true as const };
    });
  }
  acceptInvitation(code: string) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); const hour = this.s.now() - 3600000;
      const fails = (this.s.failedCodes.get(uid) ?? []).filter(t => t > hour); this.s.failedCodes.set(uid, fails);
      if (fails.length >= 10) return { ok: false as const, code: 'RATE_LIMITED' as const };
      const inv = typeof code === 'string' ? this.s.invitations.find(i => i.code_hash === sha256Hex(btrimCode(code))) : undefined;
      const email = this.s.users.get(uid)!.email;
      if (!inv || inv.accepted_at || inv.revoked_at || inv.expires_at <= this.s.now() || inv.email !== email || !this.s.teams.get(inv.team_id) || this.s.teams.get(inv.team_id)!.deleted_at) {
        fails.push(this.s.now()); return { ok: false as const, code: 'INVALID_INVITATION' as const };
      }
      const existing = this.s.members.get(inv.team_id)?.get(uid);
      if (existing) return { ok: false as const, code: 'ALREADY_MEMBER' as const, team_id: inv.team_id, role: existing.role };
      if ((this.s.members.get(inv.team_id)?.size ?? 0) >= 60) return { ok: false as const, code: 'QUOTA' as const, detail: 'At most 60 members per team' };
      this.s.members.get(inv.team_id)!.set(uid, { role: inv.role, joined_at: this.s.nowIso() });
      inv.accepted_at = this.s.nowIso();
      return { ok: true as const, team_id: inv.team_id, role: inv.role };
    });
  }
  canCreateTeams() {
    return this.s.call(() => ({ ok: true as const, can_create_teams: this.s.isTeamAdmin(this.s.uid(this.userId)) }));
  }
  // ---- v0.9.6 League Admin, account status and accountable ownership ----
  private latestRequest(uid: string): CaptainRequest | undefined {
    return this.s.captainRequests
      .filter(r => r.user_id === uid)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)[0];
  }
  /** Same rules as public.request_league_admin; the v0.9.5 wrapper below only renames the already-granted key. */
  private requestLeagueAdminNow(uid: string, note: string) {
    if (typeof note !== 'string' || [...note].length > 500) throw invalid('note');
    if (this.s.isTeamAdmin(uid)) return { ok: true as const, status: 'approved' as const, already_league_admin: true };
    const existing = this.s.captainRequests.find(r => r.user_id === uid && r.status === 'pending');
    if (existing) return { ok: true as const, request_id: existing.id, status: existing.status, created_at: existing.created_at };
    const user = this.s.users.get(uid)!;
    const row: CaptainRequest = { id: ++this.s.requestSeq, user_id: uid, email: user.email, note: note.trim(), status: 'pending', created_at: this.s.nowIso(), decided_at: null, decided_by: null };
    this.s.captainRequests.push(row);
    return { ok: true as const, request_id: row.id, status: row.status, created_at: row.created_at };
  }
  private accountStatusNow(uid: string): AccountStatus {
    const admin = this.s.leagueAdmins.get(uid);
    const league_admin: LeagueAdminStatus | null = admin
      ? { active: admin.active, team_quota: admin.team_quota, owned_count: this.s.ownedCount(uid) }
      : null;
    const row = this.latestRequest(uid);
    return {
      is_app_admin: this.s.isAppAdmin(uid),
      league_admin,
      request: row ? { id: row.id, status: row.status, created_at: row.created_at } : null,
    };
  }
  private listLeagueAdminRequestsNow(): LeagueAdminRequest[] {
    return [...this.s.captainRequests]
      .sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.created_at.localeCompare(a.created_at) || b.id - a.id)
      .map(r => ({ request_id: r.id, user_id: r.user_id, email: r.email, note: r.note, status: r.status, created_at: r.created_at, decided_at: r.decided_at, is_league_admin: this.s.isTeamAdmin(r.user_id) }));
  }
  private decideLeagueAdminRequestNow(uid: string, requestId: number, approve: boolean) {
    if (requestId === null || requestId === undefined || approve === null || approve === undefined) throw invalid('request decision');
    const row = this.s.captainRequests.find(r => r.id === requestId);
    if (!row) return { ok: false as const, code: 'NOT_FOUND' as const };
    if (row.status !== 'pending') return { ok: false as const, code: 'ALREADY_DECIDED' as const, status: row.status };
    if (approve) {
      const now = this.s.nowIso();
      const existing = this.s.leagueAdmins.get(row.user_id);
      // Approval clears revocation but keeps an existing quota, including one an App Admin lowered.
      if (existing) Object.assign(existing, { active: true, revoked_at: null, revoked_by: null, updated_at: now });
      else this.s.leagueAdmins.set(row.user_id, this.s.newLeagueAdmin(row.user_id, uid, 5));
    }
    row.status = approve ? 'approved' : 'declined'; row.decided_at = this.s.nowIso(); row.decided_by = uid;
    return { ok: true as const, request_id: row.id, status: row.status, is_league_admin: this.s.isTeamAdmin(row.user_id) };
  }
  private setLeagueAdminNow(uid: string, email: string, grant: boolean) {
    if (grant === null || grant === undefined) throw invalid('decision');
    const e = (email ?? '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 254) throw invalid('email');
    const user = [...this.s.users.values()].find(u => u.email === e);
    if (!user) return { ok: false as const, code: 'NOT_FOUND' as const };
    const now = this.s.nowIso();
    for (const row of this.s.captainRequests) if (row.user_id === user.id && row.status === 'pending') {
      row.status = grant ? 'approved' : 'declined'; row.decided_at = now; row.decided_by = uid;
    }
    if (grant) {
      const existing = this.s.leagueAdmins.get(user.id);
      if (existing) Object.assign(existing, { active: true, revoked_at: null, revoked_by: null, updated_at: now });
      else this.s.leagueAdmins.set(user.id, this.s.newLeagueAdmin(user.id, uid, 5));
    } else {
      const existing = this.s.leagueAdmins.get(user.id);
      if (existing) Object.assign(existing, { active: false, revoked_at: now, revoked_by: uid, updated_at: now });
    }
    return { ok: true as const, user_id: user.id, email: e, is_league_admin: this.s.isTeamAdmin(user.id) };
  }
  private setTeamQuotaNow(email: string, quota: number) {
    const e = (email ?? '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) || e.length > 254) throw invalid('email');
    if (quota === null || quota === undefined || !Number.isSafeInteger(quota) || quota < 0 || quota > 50) return { ok: false as const, code: 'INVALID' as const };
    const user = [...this.s.users.values()].find(u => u.email === e);
    if (!user) return { ok: false as const, code: 'NOT_FOUND' as const };
    const row = this.s.leagueAdmins.get(user.id);
    if (!row) return { ok: false as const, code: 'NOT_ELIGIBLE' as const };
    row.team_quota = quota; row.updated_at = this.s.nowIso();
    return { ok: true as const, team_quota: quota, owned_count: this.s.ownedCount(user.id) };
  }
  private listLeagueAdminsNow(): LeagueAdmin[] {
    return [...this.s.leagueAdmins.values()]
      .map(la => ({ user_id: la.user_id, email: this.s.users.get(la.user_id)?.email ?? '', active: la.active, team_quota: la.team_quota, owned_count: this.s.ownedCount(la.user_id) }))
      .sort((a, b) => a.email.localeCompare(b.email) || a.user_id.localeCompare(b.user_id));
  }
  private listTeamOwnershipNow(): TeamOwnership[] {
    return [...this.s.teams.values()].filter(t => !t.deleted_at).sort((a, b) => a.id.localeCompare(b.id)).map(t => {
      const ownerId = t.owned_by;
      const ownerIsLeagueAdmin = this.s.isTeamAdmin(ownerId);
      // Q-24: revoked/over-quota Owners keep their teams but need review. A missing League Admin row
      // has quota 0; also flag the no-Captain edge where the Owner has no owner membership row.
      const needsReview = !ownerId || !ownerIsLeagueAdmin
        || this.s.members.get(t.id)?.get(ownerId)?.role !== 'owner'
        || this.s.ownedCount(ownerId) > (this.s.leagueAdmins.get(ownerId)?.team_quota ?? 0);
      return {
        team_id: t.id, name: t.name,
        owner_email: t.owned_by ? this.s.users.get(t.owned_by)?.email ?? null : null,
        owner_is_league_admin: ownerIsLeagueAdmin,
        member_count: this.s.members.get(t.id)?.size ?? 0,
        needs_review: needsReview,
      };
    });
  }
  /** Shared by transferTeamOwnership and adminReassignTeamOwner: one set of eligibility and quota rules. */
  private applyOwnership(teamId: string, email: string, _actor: string, _kind: 'transfer' | 'reassign') {
    const e = (email ?? '').trim().toLowerCase();
    const target = [...this.s.users.values()].find(u => u.email === e);
    if (!target) return { ok: false as const, code: 'NOT_FOUND' as const };
    const team = this.s.teams.get(teamId);
    if (!team) return { ok: false as const, code: 'NOT_FOUND' as const };
    // A self-transfer would only add a false audit row; SQL refuses it as NOT_ELIGIBLE.
    if (target.id === team.owned_by) return { ok: false as const, code: 'NOT_ELIGIBLE' as const };
    const admin = this.s.leagueAdmins.get(target.id);
    if (!admin?.active) return { ok: false as const, code: 'NOT_ELIGIBLE' as const };
    const owned = this.s.ownedCount(target.id);
    if (owned >= admin.team_quota) return { ok: false as const, code: 'QUOTA' as const, quota: admin.team_quota, owned };
    const previousOwner = team.owned_by;
    let members = this.s.members.get(teamId);
    if (!members) { members = new Map(); this.s.members.set(teamId, members); }
    const priorRole = members.get(target.id)?.role ?? null;
    const existing = members.get(target.id);
    if (existing) existing.role = 'owner';
    else members.set(target.id, { role: 'owner', joined_at: this.s.nowIso() });
    // The previous Owner keeps the Captain role and membership; created_by and row_version never change.
    team.owned_by = target.id;
    return { ok: true as const, owned_by_email: e, previous_owner: previousOwner ?? undefined, new_owner: target.id, prior_role: priorRole };
  }

  ruleTemplateAccess() {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      return { is_app_admin: this.s.isAppAdmin(uid), template_ids: this.s.isTeamAdmin(uid)
        ? [...this.s.templatePublishers].filter(([, users]) => users.has(uid)).map(([id]) => id).sort() : [] };
    });
  }
  publishRuleTemplate(profile: LeagueProfile) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId), id = profile?.profileId;
      if (!this.s.isAppAdmin(uid) && !(this.s.isTeamAdmin(uid) && this.s.templatePublishers.get(id)?.has(uid))) throw forbidden();
      if (!/^template-[a-z0-9-]{1,70}$/.test(id) || !Number.isSafeInteger(profile.version) || profile.version < 1
        || profile.version > 100000 || !profile.name.trim() || profile.name.trim().length > 80) throw invalid('rule template');
      const saved = clone(profile);
      delete saved.savedAt; delete saved.roeConfigured;
      saved.gameplay.roeEnabled = false;
      saved.extraErrorRbi = 'inherit';
      const key = `${id}@${saved.version}`, existing = this.s.ruleTemplates.get(key);
      if (existing && canonicalJson(existing) === canonicalJson(saved)) return { ok: true as const, created: false };
      const min = id.startsWith('template-seed-') ? 1 : 0;
      const latest = Math.max(min, ...[...this.s.ruleTemplates.values()].filter(p => p.profileId === id).map(p => p.version));
      if (saved.version !== latest + 1) return { ok: false as const, code: 'PROFILE_VERSION_EXISTS' as const };
      this.s.ruleTemplates.set(key, saved);
      return { ok: true as const, created: true };
    });
  }
  setRuleTemplatePublisher(id: string, email: string, grant: boolean) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      if (!this.s.isAppAdmin(uid)) throw forbidden();
      const target = [...this.s.users.values()].find(user => user.email === email.trim().toLowerCase());
      if (!/^template-[a-z0-9-]{1,70}$/.test(id) || !target || (grant && !this.s.isTeamAdmin(target.id))) throw invalid('template publisher');
      const users = this.s.templatePublishers.get(id) ?? new Set<string>();
      if (grant) users.add(target.id);
      else users.delete(target.id);
      this.s.templatePublishers.set(id, users);
    });
  }

  accountStatus(): Promise<AccountStatus> {
    return this.s.call(() => this.accountStatusNow(this.s.uid(this.userId)));
  }
  requestLeagueAdmin(note = '') {
    return this.s.call(() => this.requestLeagueAdminNow(this.s.uid(this.userId), note));
  }
  transferTeamOwnership(teamId: string, email: string) {
    return this.s.call(() => {
      const uid = this.s.requireTeamOwner(teamId, this.userId);
      return this.applyOwnership(teamId, email, uid, 'transfer');
    });
  }
  adminListLeagueAdminRequests(): Promise<LeagueAdminRequest[]> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.listLeagueAdminRequestsNow();
    });
  }
  adminDecideLeagueAdminRequest(requestId: number, approve: boolean) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.decideLeagueAdminRequestNow(uid, requestId, approve);
    });
  }
  adminSetLeagueAdmin(email: string, grant: boolean) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.setLeagueAdminNow(uid, email, grant);
    });
  }
  adminSetTeamQuota(email: string, quota: number) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.setTeamQuotaNow(email, quota);
    });
  }
  adminListLeagueAdmins(): Promise<LeagueAdmin[]> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.listLeagueAdminsNow();
    });
  }
  adminListTeamOwnership(): Promise<TeamOwnership[]> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.listTeamOwnershipNow();
    });
  }
  adminReassignTeamOwner(teamId: string, email: string) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.applyOwnership(teamId, email, uid, 'reassign');
    });
  }

  /** v0.9.5 compatibility wrappers: exact old result keys, backed by League Admin rows. */
  requestCaptainAccount(note = '') {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      const result = this.requestLeagueAdminNow(uid, note);
      if (result.already_league_admin) return { ok: true as const, status: 'approved' as const, already_captain_account: true };
      return { ok: true as const, request_id: result.request_id, status: result.status, created_at: result.created_at };
    });
  }
  captainAccountRequestStatus(): Promise<CaptainAccountStatus> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId);
      const row = this.latestRequest(uid);
      return {
        ok: true, status: row?.status ?? 'none', ...(row ? { request_id: row.id, note: row.note, created_at: row.created_at, decided_at: row.decided_at } : {}),
        is_captain_account: this.s.isTeamAdmin(uid), is_app_admin: this.s.isAppAdmin(uid),
      };
    });
  }
  adminListCaptainAccountRequests(): Promise<CaptainAccountRequest[]> {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      return this.listLeagueAdminRequestsNow().map(({ is_league_admin, ...row }) => ({ ...row, is_captain_account: is_league_admin }));
    });
  }
  adminDecideCaptainAccountRequest(requestId: number, approve: boolean) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      const result = this.decideLeagueAdminRequestNow(uid, requestId, approve);
      if (!result.ok) return result;
      return { ok: true as const, request_id: result.request_id, status: result.status, is_captain_account: result.is_league_admin };
    });
  }
  adminSetCaptainAccount(email: string, grant: boolean) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); if (!this.s.isAppAdmin(uid)) throw forbidden();
      const result = this.setLeagueAdminNow(uid, email, grant);
      if (!result.ok) return result;
      return { ok: true as const, user_id: result.user_id, email: result.email, is_captain_account: result.is_league_admin };
    });
  }
  invitationPreview(code: string) {
    return this.s.call(() => {
      const uid = this.s.uid(this.userId); const hour = this.s.now() - 3600000;
      const fails = (this.s.failedPreviews.get(uid) ?? []).filter(t => t > hour); this.s.failedPreviews.set(uid, fails);
      if (fails.length >= 10) return { ok: false as const, code: 'RATE_LIMITED' as const };
      const inv = typeof code === 'string' ? this.s.invitations.find(i => i.code_hash === sha256Hex(btrimCode(code))) : undefined;
      const team = inv ? this.s.teams.get(inv.team_id) : undefined;
      if (!inv || !team || team.deleted_at || inv.accepted_at || inv.revoked_at || inv.expires_at <= this.s.now() || inv.email !== this.s.users.get(uid)!.email) {
        fails.push(this.s.now()); return { ok: false as const, code: 'INVALID_INVITATION' as const };
      }
      const existing = this.s.members.get(inv.team_id)?.get(uid);
      if (existing) return { ok: false as const, code: 'ALREADY_MEMBER' as const, team_name: team.name, role: existing.role };
      return { ok: true as const, team_name: team.name, role: inv.role, expires_at: new Date(inv.expires_at).toISOString() };
    });
  }
  listMembers(teamId: string): Promise<Member[]> {
    return this.s.call(() => {
      const role = this.s.requireRole(teamId, this.userId, 'viewer');
      return [...this.s.members.get(teamId)!.entries()].sort((a, b) => a[1].joined_at.localeCompare(b[1].joined_at)).map(([user_id, m]) => ({ user_id, role: m.role, joined_at: m.joined_at, email: role === 'owner' ? this.s.users.get(user_id)?.email ?? null : null }));
    });
  }
  changeRole(teamId: string, userId: string, role: Role) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'owner');
      if (!['owner', 'co_captain', 'scorer', 'viewer'].includes(role)) throw invalid('role');
      const team = this.s.teams.get(teamId)!;
      const m = this.s.members.get(teamId)!.get(userId); if (!m) return { ok: false as const, code: 'NOT_A_MEMBER' as const };
      // v0.9.6 (Q-17): touching an existing Captain or granting Captain needs the accountable Owner.
      if (m.role === 'owner' || role === 'owner') this.s.requireTeamOwner(teamId, this.userId);
      if (m.role === 'owner' && team.owned_by === userId && role !== 'owner') throw ownerMembership();
      if (m.role === 'owner' && role !== 'owner' && this.lastOwner(teamId, userId)) throw new GatewayError('invalid', 'LAST_OWNER: a team needs at least one owner', 400);
      m.role = role; return { ok: true as const };
    });
  }
  removeMember(teamId: string, userId: string) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'owner'); const m = this.s.members.get(teamId)!;
      const target = m.get(userId); if (!target) return { ok: false as const, code: 'NOT_A_MEMBER' as const };
      // v0.9.6 (Q-17): removing a Captain needs the accountable Owner.
      if (target.role === 'owner') this.s.requireTeamOwner(teamId, this.userId);
      const team = this.s.teams.get(teamId)!;
      // The DELETE guard fires for the accountable Owner's row whatever its role (a needs_review edge case).
      if (team.owned_by === userId) throw ownerMembership();
      if (target.role === 'owner' && this.lastOwner(teamId, userId)) throw new GatewayError('invalid', 'LAST_OWNER: a team needs at least one owner', 400);
      m.delete(userId); return { ok: true as const };
    });
  }
  leaveTeam(teamId: string) {
    return this.s.call(() => {
      this.s.requireRole(teamId, this.userId, 'viewer'); const m = this.s.members.get(teamId)!;
      const uid = this.userId!;
      const team = this.s.teams.get(teamId)!;
      if (team.owned_by === uid) throw ownerMembership();
      if (m.get(uid)!.role === 'owner' && this.lastOwner(teamId, uid)) throw new GatewayError('invalid', 'LAST_OWNER: a team needs at least one owner', 400);
      m.delete(uid); return { ok: true as const };
    });
  }
  private lastOwner(teamId: string, userId: string): boolean { return ![...this.s.members.get(teamId)!.entries()].some(([u, m]) => u !== userId && m.role === 'owner'); }

  createGame(teamId: string, config: GameConfig) {
    return this.s.call(() => this.createGameNow(teamId, config));
  }
  private createGameNow(teamId: string, config: GameConfig) {
      const uid = this.userId; this.s.requireRole(teamId, uid, 'scorer');
      if (!isId(this.deviceId)) throw invalid('device id');
      if (!config || typeof config !== 'object' || config.schema !== 4 || config.engine !== 'diamond-v4') throw invalid('only schema 4 / diamond-v4 games are stored in the cloud');
      if (!isId(config.id)) throw invalid('game id');
      if (!Array.isArray(config.roster) || !Array.isArray(config.lineup)) throw invalid('config roster and lineup');
      const hash = sha256Hex(canonicalJson(config)); const g = this.s.games.get(config.id);
      if (g) return g.team_id === teamId && g.config_hash === hash ? { ok: true as const, created: false, config_hash: hash, ...this.s.head(g) } : { ok: false as const, code: 'ID_TAKEN' as const };
      if ([...this.s.games.values()].filter(x => x.team_id === teamId).length >= 2000) return { ok: false as const, code: 'QUOTA' as const, detail: 'At most 2,000 games per team' };
      const now = this.s.nowIso();
      const row: GameRow = { id: config.id, team_id: teamId, config: clone(config), config_hash: hash, version: 0, head_hash: hash, active_stack: [], status: 'active', us: null, them: null, result: null, scorer_user_id: uid, scorer_device_id: this.deviceId, authority_epoch: 1, discarded_at: null, created_at: now, updated_at: now, events: [], ids: new Set() };
      this.s.games.set(config.id, row);
      return { ok: true as const, created: true, config_hash: hash, ...this.s.head(row) };
  }
  appendEvents(gameId: string, expectedVersion: number, baseHash: string, epoch: number, events: readonly GameEvent[], summary: GameSummary | null) {
    return this.s.call(() => {
      const g = this.s.games.get(gameId); if (!g) throw forbidden();
      this.s.requireRole(g.team_id, this.userId, 'scorer');
      const conflict = (code: 'DISCARDED' | 'AUTHORITY' | 'VERSION_CONFLICT' | 'DIVERGED' | 'EVENT_ID_REUSED' | 'DUPLICATE' | 'QUOTA', extra: object = {}) => ({ ok: false as const, code, ...extra, ...this.s.head(g) });
      if (g.discarded_at) return conflict('DISCARDED');
      if (g.scorer_user_id !== this.userId || g.scorer_device_id !== this.deviceId || g.authority_epoch !== epoch) return conflict('AUTHORITY');
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 0) throw invalid('expected version');
      if (!Array.isArray(events) || events.length < 1 || events.length > 200) throw invalid('a batch holds 1 to 200 events');
      if (expectedVersion > g.version) return conflict('VERSION_CONFLICT');
      const base = expectedVersion === 0 ? g.config_hash : g.events[expectedVersion - 1].chain_hash;
      if (baseHash !== base) return conflict('DIVERGED');
      let chain = base, stack = [...g.active_stack], skipped = 0; const batchIds = new Set<string>(); const fresh: CloudEvent[] = []; const freshIds: string[] = [];
      const receivedAt = this.s.nowIso(); // one server acceptance time for the batch, like Postgres now() in one transaction
      for (let n = 0; n < events.length; n++) {
        const e = events[n] as unknown as { id: unknown; at: unknown; action: unknown }; const pos = expectedVersion + n + 1;
        if (!e || typeof e !== 'object' || jsonbTextBytes(e) > 16384) throw invalid(`event ${n + 1} is not an object of at most 16 KB`);
        if (!isId(e.id)) throw invalid(`event ${n + 1} id`);
        if (typeof e.at !== 'string' || e.at.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(e.at) || Number.isNaN(Date.parse(e.at))) throw invalid(`event ${n + 1} timestamp`);
        const action = e.action as { type?: unknown; children?: unknown; label?: unknown; targetId?: unknown } | null;
        if (!action || typeof action !== 'object' || Array.isArray(action)) throw invalid(`event ${n + 1} action`);
        if (typeof action.type !== 'string' || !ACTION_TYPES.has(action.type)) throw invalid(`event ${n + 1} action type`);
        const payload = sha256Hex(canonicalJson({ id: e.id, at: e.at, action }));
        if (pos <= g.version) {
          const stored = g.events[pos - 1];
          if (stored.event_id === e.id && stored.payload_hash === payload) { skipped++; chain = stored.chain_hash; continue; }
          return stored.event_id === e.id ? conflict('EVENT_ID_REUSED', { event_id: e.id }) : conflict('VERSION_CONFLICT');
        }
        const ids = [e.id as string];
        if (action.type === 'group') {
          if (!Array.isArray(action.children) || action.children.length < 1 || action.children.length > 4) throw invalid(`event ${n + 1}: a group holds 1 to 4 children`);
          if ('label' in action && (typeof action.label !== 'string' || [...action.label].length > 100)) throw invalid(`event ${n + 1} group label`);
          for (const c of action.children as { id?: unknown; action?: { type?: unknown } }[]) {
            if (!c || typeof c !== 'object' || !isId(c.id) || !c.action || typeof c.action !== 'object' || !['play', 'coedChoice'].includes(c.action.type as string)) throw invalid(`event ${n + 1}: group children are plays or coed choices with ids`);
            ids.push(c.id);
          }
        }
        if (new Set(ids).size !== ids.length || ids.some(i => batchIds.has(i) || g.ids.has(i))) return conflict('DUPLICATE', { event_id: e.id });
        ids.forEach(i => batchIds.add(i));
        if (action.type === 'undo') {
          if (!isId(action.targetId) || stack.length === 0 || stack[stack.length - 1] !== action.targetId) throw invalid(`event ${n + 1}: undo can only target the latest active unit`);
          stack.pop();
        } else stack.push(e.id as string);
        chain = nextChainHash(chain, payload);
        fresh.push({ seq: pos, event_id: e.id as string, at: e.at, action: clone(action) as GameEvent['action'], payload_hash: payload, chain_hash: chain, received_at: receivedAt }); freshIds.push(...ids);
      }
      const reached = expectedVersion + events.length;
      if (!fresh.length) return { ok: true as const, appended: 0, skipped, reached_version: reached, reached_hash: chain, ...this.s.head(g) };
      if (reached > 10000) return conflict('QUOTA', { detail: 'A game holds at most 10,000 events' });
      if (summary !== null && summary !== undefined) {
        const okNum = (x: unknown) => x === null || x === undefined || (Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= 999);
        if (typeof summary !== 'object' || summary.status === null || !['active', 'complete'].includes(summary.status ?? 'active') || !okNum(summary.us) || !okNum(summary.them) || !(summary.result === null || summary.result === undefined || ['W', 'L', 'T'].includes(summary.result))) throw invalid('summary');
        if (g.status === 'complete' && (summary.status ?? 'complete') !== 'complete') return { ok: false as const, code: 'GAME_COMPLETE' as const, ...this.s.head(g) }; // v0.9.4 (B-106)
      }
      g.events.push(...fresh); freshIds.forEach(i => g.ids.add(i));
      g.version = reached; g.head_hash = chain; g.active_stack = stack; g.updated_at = this.s.nowIso();
      if (summary) { g.status = summary.status ?? g.status; g.us = summary.us ?? null; g.them = summary.them ?? null; g.result = summary.result ?? null; }
      return { ok: true as const, appended: fresh.length, skipped, reached_version: reached, reached_hash: chain, ...this.s.head(g) };
    });
  }
  claimScoring(gameId: string, expectedEpoch: number) {
    return this.s.call(() => {
      const g = this.s.games.get(gameId); if (!g) throw forbidden(); this.s.requireRole(g.team_id, this.userId, 'scorer');
      if (!isId(this.deviceId)) throw invalid('device id');
      if (g.discarded_at) return { ok: false as const, code: 'DISCARDED' as const, ...this.s.head(g) };
      if (g.scorer_user_id === this.userId && g.scorer_device_id === this.deviceId) return { ok: true as const, claimed: false, ...this.s.head(g) };
      if (g.status === 'complete') return { ok: false as const, code: 'GAME_COMPLETE' as const, ...this.s.head(g) }; // v0.9.4 (B-106)
      if (g.scorer_device_id !== null) return { ok: false as const, code: 'AUTHORITY_HELD' as const, ...this.s.head(g) };
      if (g.authority_epoch !== expectedEpoch) return { ok: false as const, code: 'AUTHORITY_CHANGED' as const, ...this.s.head(g) };
      Object.assign(g, { scorer_user_id: this.userId, scorer_device_id: this.deviceId, authority_epoch: g.authority_epoch + 1, updated_at: this.s.nowIso() });
      return { ok: true as const, claimed: true, ...this.s.head(g) };
    });
  }
  releaseScoring(gameId: string, epoch: number, expectedVersion: number) {
    return this.s.call(() => {
      const g = this.s.games.get(gameId); if (!g) throw forbidden(); this.s.requireRole(g.team_id, this.userId, 'scorer');
      if (g.scorer_user_id !== this.userId || g.scorer_device_id !== this.deviceId || g.authority_epoch !== epoch) return { ok: false as const, code: 'AUTHORITY' as const, ...this.s.head(g) };
      if (g.version !== expectedVersion) return { ok: false as const, code: 'VERSION_CONFLICT' as const, ...this.s.head(g) };
      Object.assign(g, { scorer_user_id: null, scorer_device_id: null, updated_at: this.s.nowIso() });
      return { ok: true as const, ...this.s.head(g) };
    });
  }
  takeOverScoring(gameId: string, expectedEpoch: number) {
    return this.s.call(() => {
      const g = this.s.games.get(gameId); if (!g) throw forbidden(); const role = this.s.requireRole(g.team_id, this.userId, 'scorer');
      if (!isId(this.deviceId)) throw invalid('device id');
      if (role !== 'owner' && g.scorer_user_id !== this.userId) throw forbidden();
      if (g.discarded_at) return { ok: false as const, code: 'DISCARDED' as const, ...this.s.head(g) };
      if (g.status === 'complete') return { ok: false as const, code: 'GAME_COMPLETE' as const, ...this.s.head(g) }; // v0.9.4 (B-106)
      if (g.authority_epoch !== expectedEpoch) return { ok: false as const, code: 'AUTHORITY_CHANGED' as const, ...this.s.head(g) };
      Object.assign(g, { scorer_user_id: this.userId, scorer_device_id: this.deviceId, authority_epoch: g.authority_epoch + 1, updated_at: this.s.nowIso() });
      return { ok: true as const, ...this.s.head(g) };
    });
  }
  discardGame(gameId: string, expectedVersion: number) {
    return this.s.call(() => {
      const g = this.s.games.get(gameId); if (!g) throw forbidden(); const role = this.s.requireRole(g.team_id, this.userId, 'scorer');
      if (RANK[role] < RANK.co_captain && g.scorer_user_id !== this.userId) throw forbidden(); // v0.9.4 (D-25): was owner only
      if (g.version !== expectedVersion) return { ok: false as const, code: 'VERSION_CONFLICT' as const, ...this.s.head(g) };
      g.discarded_at = g.discarded_at ?? this.s.nowIso(); g.updated_at = this.s.nowIso();
      return { ok: true as const, ...this.s.head(g) };
    });
  }
  undiscardGame(gameId: string) {
    return this.s.call(() => {
      const g = this.s.games.get(gameId); if (!g) throw forbidden(); this.s.requireRole(g.team_id, this.userId, 'owner');
      g.discarded_at = null; g.updated_at = this.s.nowIso(); return { ok: true as const, ...this.s.head(g) };
    });
  }
  /** v0.9.4 (B-106, D-27): a Captain or Co-Captain sets a Final game active again; recorded on the game. */
  reopenGame(gameId: string, expectedVersion: number) {
    return this.s.call(() => {
      const g = this.s.games.get(gameId); if (!g) throw forbidden(); this.s.requireRole(g.team_id, this.userId, 'co_captain');
      if (g.discarded_at) return { ok: false as const, code: 'DISCARDED' as const, ...this.s.head(g) };
      if (g.status !== 'complete') return { ok: true as const, reopened: false, ...this.s.head(g) };
      if (g.version !== expectedVersion) return { ok: false as const, code: 'VERSION_CONFLICT' as const, ...this.s.head(g) };
      const now = this.s.nowIso(); Object.assign(g, { status: 'active', reopened_at: now, reopened_by: this.userId, updated_at: now });
      return { ok: true as const, reopened: true, ...this.s.head(g) };
    });
  }
  reportError(_appVersion: string, _kind: string, _message: string) { return this.s.call(() => { this.s.uid(this.userId); return { ok: true as const }; }); }
}
