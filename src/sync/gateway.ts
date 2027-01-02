// v0.9.0 CloudGateway: everything the app may ask of the cloud, independent of how it is reached.
// Implementations: SupabaseGateway (the real server, src/sync/supabaseGateway.ts) and FakeCloud (in-memory, tests only).
// One shared contract suite (tests/v09/contract.ts) runs against both, so the fake provably behaves like the server.
import type { GameConfig, GameEvent } from '../domain/types.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { RosterStatus, TeamType } from '../domain/teams.ts';

/** v0.9.4 (D-07): 'owner' is the team's Captain; 'co_captain' builds rosters and lineups; 'scorer' scores games; 'viewer' reads. */
export type Role = 'owner' | 'co_captain' | 'scorer' | 'viewer';
export const ROLES: readonly Role[] = ['owner', 'co_captain', 'scorer', 'viewer'];
const RANK: Record<Role, number> = { viewer: 1, scorer: 2, co_captain: 3, owner: 4 };
/** At least `min`. An unknown role (a newer server) ranks 0: read-only, like a viewer. */
export const hasRole = (role: Role | null | undefined, min: Role): boolean => !!role && (RANK[role] ?? 0) >= RANK[min];
/** v0.9.4: roster, lineups and team settings are Captain and Co-Captain work (the server enforces it). */
export const canEditRoster = (role: Role | null | undefined): boolean => hasRole(role, 'co_captain');
/** Scoring a team's games (create, append, claim): Scorer and above. Before v0.9.4 this was the same set as canEditRoster. */
export const canScore = (role: Role | null | undefined): boolean => hasRole(role, 'scorer');
/** Expected conflicts and refusals the server RETURNS (nothing was written). */
export type ConflictCode =
  | 'VERSION_CONFLICT' | 'DIVERGED' | 'AUTHORITY' | 'AUTHORITY_HELD' | 'AUTHORITY_CHANGED' | 'EVENT_ID_REUSED' | 'DUPLICATE'
  | 'ROW_VERSION_CONFLICT' | 'ID_TAKEN' | 'QUOTA' | 'DISCARDED' | 'RATE_LIMITED' | 'INVALID_INVITATION' | 'ALREADY_MEMBER'
  | 'PROFILE_VERSION_EXISTS' | 'NOT_A_MEMBER' | 'NOT_OPEN'
  | 'NOT_TEAM_ADMIN'      // v0.9.2/v0.9.6: only a League Admin creates teams (invited people join a team that already exists)
  | 'BUILT_IN_PROFILE'    // v0.9.2: built-in league profiles ship with the app and are never written to the cloud
  | 'GAME_COMPLETE'       // v0.9.4: the game is Final in the cloud; only a Captain or Co-Captain can reopen it
  | 'ALREADY_STARTED' | 'PLAN_ALREADY_STARTED' | 'PLAN_CANCELLED' | 'NOT_FOUND' // v0.9.5: scheduled-game start/admin outcomes
  | 'NOT_STARTED' | 'ALREADY_REMOVED' | 'INVALID_TARGET' // v1.3.4 (#125): started scheduled-game remove/repoint outcomes
  | 'ALREADY_DECIDED'
  | 'NOT_ELIGIBLE'        // v0.9.6: the ownership recipient is not an active League Admin (or is already the Owner)
  | 'INVALID';            // v0.9.6: an admin quota outside 0..50
export type Refusal = { ok: false; code: ConflictCode; detail?: string };

/** Failures the server RAISES, plus transport failures. Never a reason to discard local data or sign the user out. */
export type GatewayErrorKind =
  | 'forbidden'        // 42501: not signed in to this team, wrong role, or the record does not exist (indistinguishable by design)
  | 'invalid'          // 22023: malformed input; a client bug, nothing was written
  | 'signed-out'       // no session, or the session can no longer be refreshed: sign in again (local data is kept)
  | 'unreachable'      // offline, DNS, timeout, the project is paused or restarting (5xx): retry later
  | 'server';          // anything else unexpected
export class GatewayError extends Error {
  kind: GatewayErrorKind; status: number | null;
  constructor(kind: GatewayErrorKind, message: string, status: number | null = null) { super(message); this.kind = kind; this.status = status; this.name = 'GatewayError'; }
}
export const isGatewayError = (e: unknown, kind?: GatewayErrorKind): e is GatewayError => e instanceof GatewayError && (kind === undefined || e.kind === kind);

/** The game's head and scoring authority as the server reports them after every game call. */
export interface GameHead { version: number; head_hash: string; authority_epoch: number; scorer_user_id: string | null; scorer_device_id: string | null; discarded: boolean; /** v0.9.4 */ status?: 'active' | 'complete'; /** v0.9.4 */ reopened_at?: string | null }

export interface CloudTeam { id: string; name: string; player_order: string[]; default_lineup: { lineup: string[]; bench: string[] } | null; team_type?: TeamType | null; roe_default?: boolean | null; /** v0.9.6: the accountable Owner; optional because a v0.9.5 server does not have the column. */ owned_by?: string | null; row_version: number; created_at: string; updated_at: string; role: Role }
export interface CloudPlayer { imported_player_ids?: string[]; player_id: string; name: string; number: string; category: 'M' | 'F' | null; active: boolean; roster_status?: RosterStatus | null; removed_at: string | null; row_version: number }
export interface CloudPreset { preset_id: string; name: string; lineup: string[]; bench: string[]; row_version: number; deleted_at: string | null }
export interface CloudProfile { profile_id: string; version: number; body: LeagueProfile; content_hash: string }
/** v0.9.5: one prepared game, as stored in public.scheduled_games. */
export interface CloudScheduledPlan {
  plan_id: string; opponent: string; game_date: string; game_time: string; side: 'away' | 'home';
  profile_id: string; profile_version: number; lineup: string[]; bench: string[]; not_attending: string[];
  status: 'scheduled' | 'started'; started_game_id: string | null; row_version: number; deleted_at: string | null;
}
/** Editable scheduled-game content (the server also validates it). */
export interface ScheduledPlanWrite { opponent: string; date: string; time: string; side: 'away' | 'home'; profileId: string; profileVersion: number; lineup: string[]; bench: string[]; notAttending: string[] }
/** v1.3.4 (#125, D-110): the audited action on a started scheduled-game row. */
export type StartedScheduleOperation = 'remove' | 'repoint';
export interface StartedScheduleResult {
  plan_id: string; row_version: number; status: 'scheduled' | 'started';
  started_game_id: string | null; deleted_at: string | null;
}
/** v0.9.5 (B-109): a signed-in account's request for the Captain-account capability. */
export type CaptainRequestStatus = 'none' | 'pending' | 'approved' | 'declined';
export interface CaptainAccountStatus {
  ok: true; status: CaptainRequestStatus; request_id?: number; note?: string;
  created_at?: string; decided_at?: string | null;
  is_captain_account: boolean; is_app_admin: boolean;
}
export interface CaptainAccountRequest {
  request_id: number; user_id: string; email: string; note: string;
  status: Exclude<CaptainRequestStatus, 'none'>; created_at: string; decided_at: string | null;
  is_captain_account: boolean;
}
/** v0.9.6 (B-205): the signed-in account's League Admin allocation; null when never granted. */
export interface LeagueAdminStatus {
  active: boolean; team_quota: number; owned_count: number;
}
/** v0.9.6: account_status() has no `ok` key; it is a read of the caller's own authorization state. */
export interface AccountStatus {
  is_app_admin: boolean;
  league_admin: LeagueAdminStatus | null;
  request: { id: number; status: CaptainRequestStatus; created_at: string } | null;
}
/** v0.9.6: one League Admin request as the App Admin sees it. */
export interface LeagueAdminRequest {
  request_id: number; user_id: string; email: string; note: string;
  status: Exclude<CaptainRequestStatus, 'none'>; created_at: string; decided_at: string | null;
  is_league_admin: boolean;
}
/** v0.9.6: one account ever granted League Admin (revoked rows keep their quota). */
export interface LeagueAdmin {
  user_id: string; email: string; active: boolean; team_quota: number; owned_count: number;
}
/** v0.9.6: App Admin ownership metadata; no roster, lineup or game contents. */
export interface TeamOwnership {
  team_id: string; name: string; owner_email: string | null;
  owner_is_league_admin: boolean; member_count: number; needs_review: boolean;
}
export interface TeamRecords { players: CloudPlayer[]; presets: CloudPreset[]; profiles: CloudProfile[]; plans: CloudScheduledPlan[] }
export interface CloudGameRow {
  id: string; team_id: string; config_hash: string; version: number; head_hash: string; status: 'active' | 'complete';
  us: number | null; them: number | null; result: 'W' | 'L' | 'T' | null; game_date: string | null; opponent: string | null; side: string | null;
  scorer_user_id: string | null; scorer_device_id: string | null; authority_epoch: number; discarded_at: string | null; updated_at: string;
  /** v0.9.4: when a Captain or Co-Captain last reopened this Final game. */ reopened_at?: string | null;
}
export interface CloudEvent { seq: number; event_id: string; at: string; action: GameEvent['action']; payload_hash: string; chain_hash: string; /** When the Server accepted this event. Never the device's own `at`. */ received_at: string }
export interface Member { user_id: string; role: Role; joined_at: string; email: string | null }
export interface PlayerWrite { player_id: string; name: string; number: string; category: 'M' | 'F' | null; active: boolean; /** v0.9.2; absent for a player that never had one (the server then derives it from `active`). */ roster_status?: RosterStatus; removed: boolean; expected_row_version: number }
/** What an invited person sees before accepting: the team and the role they would get. */
export interface InvitationPreview { team_name: string; role: Role; expires_at: string }
export interface GameSummary { status: 'active' | 'complete'; us: number; them: number; result: 'W' | 'L' | 'T' | null }

export type Result<T> = ({ ok: true } & T) | Refusal;

export interface RuleTemplateAccess { is_app_admin: boolean; template_ids: string[] }
export interface CloudGateway {
  ruleTemplateAccess(): Promise<RuleTemplateAccess>;
  publishRuleTemplate(profile: LeagueProfile): Promise<Result<{ created: boolean }>>;
  setRuleTemplatePublisher(templateId: string, email: string, grant: boolean): Promise<void>;
  /** The signed-in user's id, or null. */
  readonly userId: string | null;
  /** This installation's device id (scoring authority is per user and device). */
  readonly deviceId: string;

  // Reads (Row Level Security returns only the caller's teams).
  listTeams(): Promise<CloudTeam[]>;
  teamRecords(teamId: string): Promise<TeamRecords>;
  listGames(teamId: string): Promise<CloudGameRow[]>;
  gameDisposition(teamId: string, gameId: string): Promise<Pick<CloudGameRow, 'discarded_at' | 'version' | 'head_hash'> | null>;
  gameConfig(gameId: string): Promise<GameConfig | null>;
  /** Events with seq > afterSeq, in order. */
  gameEvents(gameId: string, afterSeq: number): Promise<CloudEvent[]>;
  /** #148 (D-111): when the Server accepted the newest event, or null when the game has no accepted event. */
  lastAcceptedPlayAt(gameId: string): Promise<string | null>;

  // Teams, rosters, presets, league profiles.
  createTeam(teamId: string, name: string): Promise<Result<{ created: boolean; team_id: string; row_version: number }>>;
  /** `teamType` undefined leaves the team's type as it is (what a v0.9.1 device does). */
  updateTeam(teamId: string, expectedRowVersion: number, name: string, playerOrder: string[], defaultLineup: { lineup: string[]; bench: string[] } | null, mutationId?: string, teamType?: TeamType, roeDefault?: boolean | null): Promise<Result<{ row_version: number }> | (Refusal & { row_version?: number })>;
  savePlayers(teamId: string, players: PlayerWrite[], mutationId?: string): Promise<Result<{ row_versions: Record<string, number> }> | (Refusal & { conflicts?: { player_id: string; row_version: number }[] })>;
  savePreset(teamId: string, presetId: string, expectedRowVersion: number, name: string, lineup: string[], bench: string[], deleted?: boolean, mutationId?: string): Promise<Result<{ row_version: number }> | (Refusal & { row_version?: number })>;
  addProfileVersion(teamId: string, profile: LeagueProfile): Promise<Result<{ created: boolean; content_hash: string }>>;
  deleteTeam(teamId: string): Promise<Result<object>>;

  /** v0.9.5 (SK-10): prepared games. Saving/cancelling needs Co-Captain; starting needs Scorer. */
  saveScheduledGame(teamId: string, planId: string, expectedRowVersion: number, plan: ScheduledPlanWrite, deleted?: boolean, mutationId?: string): Promise<Result<{ row_version: number }> | (Refusal & { row_version?: number; started_game_id?: string })>;
  startScheduledGame(teamId: string, planId: string, deviceId: string, config: GameConfig): Promise<Result<{ created: boolean; config_hash: string; already_started?: boolean; plan_id?: string; plan_row_version?: number } & GameHead> | (Refusal & { plan_id?: string; started_game_id?: string })>;
  /** v1.3.4 (#125, D-110): remove (soft-delete) or repoint a started scheduled row. Co-Captain+, expected row version, retry-safe mutation. */
  manageStartedScheduledGame(teamId: string, planId: string, expectedRowVersion: number, operation: StartedScheduleOperation, newGameId?: string | null, mutationId?: string): Promise<Result<StartedScheduleResult> | (Refusal & { row_version?: number })>;

  /** v0.9.2: may this account create teams? (A team admin may; everyone else joins teams that already exist.) */
  canCreateTeams(): Promise<Result<{ can_create_teams: boolean }>>;

  /** v0.9.5 (B-109): Captain-account request flow and App Admin decisions. */
  requestCaptainAccount(note?: string): Promise<Result<{ request_id?: number; status: CaptainRequestStatus; created_at?: string; already_captain_account?: boolean }>>;
  captainAccountRequestStatus(): Promise<CaptainAccountStatus>;
  adminListCaptainAccountRequests(): Promise<CaptainAccountRequest[]>;
  adminDecideCaptainAccountRequest(requestId: number, approve: boolean): Promise<Result<{ request_id: number; status: 'approved' | 'declined'; is_captain_account: boolean }>>;
  adminSetCaptainAccount(email: string, grant: boolean): Promise<Result<{ user_id: string; email: string; is_captain_account: boolean }>>;

  /** v0.9.6 (B-205): League Admin requests, account status, accountable Owner transfers and App Admin ownership. */
  accountStatus(): Promise<AccountStatus>;
  requestLeagueAdmin(note?: string): Promise<Result<{ request_id?: number; status: CaptainRequestStatus; created_at?: string; already_league_admin?: boolean }>>;
  transferTeamOwnership(teamId: string, email: string): Promise<Result<{ owned_by_email: string; previous_owner?: string; new_owner?: string; prior_role?: Role | null }>>;
  adminListLeagueAdminRequests(): Promise<LeagueAdminRequest[]>;
  adminDecideLeagueAdminRequest(id: number, approve: boolean): Promise<Result<{ request_id: number; status: 'approved' | 'declined'; is_league_admin: boolean }>>;
  adminSetLeagueAdmin(email: string, grant: boolean): Promise<Result<{ user_id: string; email: string; is_league_admin: boolean }>>;
  adminSetTeamQuota(email: string, quota: number): Promise<Result<{ team_quota: number; owned_count: number }>>;
  adminListLeagueAdmins(): Promise<LeagueAdmin[]>;
  adminListTeamOwnership(): Promise<TeamOwnership[]>;
  adminReassignTeamOwner(teamId: string, email: string): Promise<Result<{ owned_by_email: string }>>;

  // Membership and invitations (owners invite; the invited person redeems the code after signing in).
  createInvitation(teamId: string, email: string, role: Role): Promise<Result<{ invitation_id: string; code: string; expires_at: string }>>;
  revokeInvitation(invitationId: string): Promise<Result<object>>;
  acceptInvitation(code: string): Promise<Result<{ team_id: string; role: Role }> | (Refusal & { team_id?: string; role?: Role })>;
  /** v0.9.2: the team name and role behind a code, for the signed-in person it is addressed to. Changes nothing. */
  invitationPreview(code: string): Promise<Result<InvitationPreview> | (Refusal & { team_name?: string; role?: Role })>;
  listMembers(teamId: string): Promise<Member[]>;
  changeRole(teamId: string, userId: string, role: Role): Promise<Result<object>>;
  removeMember(teamId: string, userId: string): Promise<Result<object>>;
  leaveTeam(teamId: string): Promise<Result<object>>;

  // Games: one scoring device per game; every append is version-checked, hash-chained and idempotent.
  createGame(teamId: string, config: GameConfig): Promise<Result<{ created: boolean; config_hash: string } & GameHead>>;
  appendEvents(gameId: string, expectedVersion: number, baseHash: string, epoch: number, events: readonly GameEvent[], summary: GameSummary | null): Promise<Result<{ appended: number; skipped: number; reached_version: number; reached_hash: string } & GameHead> | (Refusal & Partial<GameHead> & { event_id?: string })>;
  claimScoring(gameId: string, expectedEpoch: number): Promise<Result<{ claimed: boolean } & GameHead> | (Refusal & Partial<GameHead>)>;
  releaseScoring(gameId: string, epoch: number, expectedVersion: number): Promise<Result<GameHead> | (Refusal & Partial<GameHead>)>;
  takeOverScoring(gameId: string, expectedEpoch: number): Promise<Result<GameHead> | (Refusal & Partial<GameHead>)>;
  discardGame(gameId: string, expectedVersion: number): Promise<Result<GameHead> | (Refusal & Partial<GameHead>)>;
  undiscardGame(gameId: string): Promise<Result<GameHead>>;
  /** v0.9.4: Captain or Co-Captain; a Final game becomes active again (logged). */
  reopenGame(gameId: string, expectedVersion: number): Promise<Result<{ reopened: boolean } & GameHead> | (Refusal & Partial<GameHead>)>;

  reportError(appVersion: string, kind: string, message: string): Promise<Result<object>>;
}
