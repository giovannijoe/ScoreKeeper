// v0.9.0 CloudGateway: everything the app may ask of the cloud, independent of how it is reached.
// Implementations: SupabaseGateway (the real server, src/sync/supabaseGateway.ts) and FakeCloud (in-memory, tests only).
// One shared contract suite (tests/v09/contract.ts) runs against both, so the fake provably behaves like the server.
import type { GameConfig, GameEvent } from '../domain/types.ts';
import type { LeagueProfile } from '../domain/profiles.ts';

export type Role = 'owner' | 'scorer' | 'viewer';
export const canEditRoster = (role: Role | null | undefined): boolean => role === 'owner' || role === 'scorer';
/** Expected conflicts and refusals the server RETURNS (nothing was written). */
export type ConflictCode =
  | 'VERSION_CONFLICT' | 'DIVERGED' | 'AUTHORITY' | 'AUTHORITY_HELD' | 'AUTHORITY_CHANGED' | 'EVENT_ID_REUSED' | 'DUPLICATE'
  | 'ROW_VERSION_CONFLICT' | 'ID_TAKEN' | 'QUOTA' | 'DISCARDED' | 'RATE_LIMITED' | 'INVALID_INVITATION' | 'ALREADY_MEMBER'
  | 'PROFILE_VERSION_EXISTS' | 'NOT_A_MEMBER' | 'NOT_OPEN';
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
export interface GameHead { version: number; head_hash: string; authority_epoch: number; scorer_user_id: string | null; scorer_device_id: string | null; discarded: boolean }

export interface CloudTeam { id: string; name: string; player_order: string[]; default_lineup: { lineup: string[]; bench: string[] } | null; row_version: number; created_at: string; updated_at: string; role: Role }
export interface CloudPlayer { player_id: string; name: string; number: string; category: 'M' | 'F' | null; active: boolean; removed_at: string | null; row_version: number }
export interface CloudPreset { preset_id: string; name: string; lineup: string[]; bench: string[]; row_version: number; deleted_at: string | null }
export interface CloudProfile { profile_id: string; version: number; body: LeagueProfile; content_hash: string }
export interface TeamRecords { players: CloudPlayer[]; presets: CloudPreset[]; profiles: CloudProfile[] }
export interface CloudGameRow {
  id: string; team_id: string; config_hash: string; version: number; head_hash: string; status: 'active' | 'complete';
  us: number | null; them: number | null; result: 'W' | 'L' | 'T' | null; game_date: string | null; opponent: string | null; side: string | null;
  scorer_user_id: string | null; scorer_device_id: string | null; authority_epoch: number; discarded_at: string | null; updated_at: string;
}
export interface CloudEvent { seq: number; event_id: string; at: string; action: GameEvent['action']; payload_hash: string; chain_hash: string }
export interface Member { user_id: string; role: Role; joined_at: string; email: string | null }
export interface PlayerWrite { player_id: string; name: string; number: string; category: 'M' | 'F' | null; active: boolean; removed: boolean; expected_row_version: number }
export interface GameSummary { status: 'active' | 'complete'; us: number; them: number; result: 'W' | 'L' | 'T' | null }

export type Result<T> = ({ ok: true } & T) | Refusal;

export interface CloudGateway {
  /** The signed-in user's id, or null. */
  readonly userId: string | null;
  /** This installation's device id (scoring authority is per user and device). */
  readonly deviceId: string;

  // Reads (Row Level Security returns only the caller's teams).
  listTeams(): Promise<CloudTeam[]>;
  teamRecords(teamId: string): Promise<TeamRecords>;
  listGames(teamId: string): Promise<CloudGameRow[]>;
  gameConfig(gameId: string): Promise<GameConfig | null>;
  /** Events with seq > afterSeq, in order. */
  gameEvents(gameId: string, afterSeq: number): Promise<CloudEvent[]>;

  // Teams, rosters, presets, league profiles.
  createTeam(teamId: string, name: string): Promise<Result<{ created: boolean; team_id: string; row_version: number }>>;
  updateTeam(teamId: string, expectedRowVersion: number, name: string, playerOrder: string[], defaultLineup: { lineup: string[]; bench: string[] } | null, mutationId?: string): Promise<Result<{ row_version: number }> | (Refusal & { row_version?: number })>;
  savePlayers(teamId: string, players: PlayerWrite[], mutationId?: string): Promise<Result<{ row_versions: Record<string, number> }> | (Refusal & { conflicts?: { player_id: string; row_version: number }[] })>;
  savePreset(teamId: string, presetId: string, expectedRowVersion: number, name: string, lineup: string[], bench: string[], deleted?: boolean, mutationId?: string): Promise<Result<{ row_version: number }> | (Refusal & { row_version?: number })>;
  addProfileVersion(teamId: string, profile: LeagueProfile): Promise<Result<{ created: boolean; content_hash: string }>>;
  deleteTeam(teamId: string): Promise<Result<object>>;

  // Membership and invitations (owners invite; the invited person redeems the code after signing in).
  createInvitation(teamId: string, email: string, role: Role): Promise<Result<{ invitation_id: string; code: string; expires_at: string }>>;
  revokeInvitation(invitationId: string): Promise<Result<object>>;
  acceptInvitation(code: string): Promise<Result<{ team_id: string; role: Role }> | (Refusal & { team_id?: string; role?: Role })>;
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

  reportError(appVersion: string, kind: string, message: string): Promise<Result<object>>;
}
