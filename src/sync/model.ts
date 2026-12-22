// v0.9.0 sync model: pure rules (no storage, no network, no UI). The engine in src/domain is untouched;
// this module only compares event logs, plans uploads, classifies server answers and maps local records to cloud rows.
import { finalScore } from '../domain/library.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { LineupPreset, LineupSpec, RosterPlayer, RosterStatus, ScheduledPlan, Team, TeamType } from '../domain/teams.ts';
import type { GameConfig, GameEvent, GameState } from '../domain/types.ts';
import { CanonicalError, canonicalJson, chainHashes, contentHash, jsonbTextBytes, eventPayload } from './canonical.ts';
import type { CloudPlayer, CloudPreset, CloudProfile, CloudScheduledPlan, CloudTeam, ConflictCode, GameHead, GameSummary, PlayerWrite } from './gateway.ts';

/** Server limits (supabase/migrations/20261129000200_v090_functions.sql). */
export const LIMITS = Object.freeze({ batch: 200, eventBytes: 16384, events: 10000, summaryScore: 999 });

// ---------------------------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------------------------

/** What this device last had confirmed by the cloud for one game. Advanced only after the server confirms. */
export interface GameAck {
  gameId: string; teamId: string; ackVersion: number; ackHash: string; epoch: number;
  /** Set when this device had confirmed more than the cloud now holds (the cloud was restored): uploads stay a C10 Conflict until the
   *  owner's explicit recovery replaces the acknowledgement. */
  review?: 'C10';
}

export type Unsynced =
  | { kind: 'not-uploaded' }                                       // the cloud has never confirmed this game
  | { kind: 'events'; from: number; events: readonly GameEvent[] } // local events[from...] are waiting (may be empty)
  | { kind: 'mismatch' };                                          // the local log no longer starts with what the cloud confirmed (C5 / C6)

/** Unsynced plays are DERIVED from the game itself (plan 6.2): no separate outbox can drift from it. */
export function deriveUnsynced(config: GameConfig, events: readonly GameEvent[], ack: GameAck | null): Unsynced {
  if (!ack) return { kind: 'not-uploaded' };
  if (ack.ackVersion > events.length) return { kind: 'mismatch' };
  const hashes = chainHashes(config, events.slice(0, ack.ackVersion));
  if (hashes[ack.ackVersion] !== ack.ackHash) return { kind: 'mismatch' };
  return { kind: 'events', from: ack.ackVersion, events: events.slice(ack.ackVersion) };
}

export type LogRelation =
  | { kind: 'in-sync'; version: number }
  | { kind: 'ahead'; common: number }    // local has every cloud event plus more: upload local[common...]
  | { kind: 'behind'; common: number }   // the cloud has every local event plus more: fast-forward (C5)
  | { kind: 'diverged'; common: number };// different plays after `common`: conflict (C6), never overwrite

/** Compares two complete logs of the same game by chain hash (identical config assumed and checked). */
export function compareLogs(config: GameConfig, local: readonly GameEvent[], cloudHashes: readonly string[]): LogRelation {
  const mine = chainHashes(config, local);
  if (mine[0] !== cloudHashes[0]) return { kind: 'diverged', common: -1 };
  let common = 0;
  while (common + 1 < mine.length && common + 1 < cloudHashes.length && mine[common + 1] === cloudHashes[common + 1]) common++;
  const localN = mine.length - 1, cloudN = cloudHashes.length - 1;
  if (common === localN && common === cloudN) return { kind: 'in-sync', version: common };
  if (common === cloudN) return { kind: 'ahead', common };
  if (common === localN) return { kind: 'behind', common };
  return { kind: 'diverged', common };
}

export type UploadProblem = { kind: 'cannot-upload'; index: number; reason: string };
/** Splits waiting events into server-sized batches; refuses (never truncates or alters) an event the cloud cannot store. */
export function planBatches(events: readonly GameEvent[], from: number, maxBatch: number = LIMITS.batch): { ok: true; batches: { expectedVersion: number; events: GameEvent[] }[] } | ({ ok: false } & UploadProblem) {
  if (from + events.length > LIMITS.events) return { ok: false, kind: 'cannot-upload', index: LIMITS.events - from, reason: `A cloud game holds at most ${LIMITS.events} plays.` };
  for (let i = 0; i < events.length; i++) {
    try {
      canonicalJson(eventPayload(events[i]));
      if (jsonbTextBytes(eventPayload(events[i])) > LIMITS.eventBytes) return { ok: false, kind: 'cannot-upload', index: from + i, reason: 'This play is larger than the cloud allows (16 KB).' };
    } catch (e) {
      return { ok: false, kind: 'cannot-upload', index: from + i, reason: e instanceof CanonicalError ? e.message : 'This play cannot be stored in the cloud.' };
    }
  }
  const batches: { expectedVersion: number; events: GameEvent[] }[] = [];
  for (let i = 0; i < events.length; i += maxBatch) batches.push({ expectedVersion: from + i, events: events.slice(i, i + maxBatch) });
  return { ok: true, batches };
}

/** The display-only summary sent with an append (statistics always come from replay; the server never trusts this). */
export function gameSummary(state: GameState): GameSummary | null {
  const { us, them } = finalScore(state);
  if (us > LIMITS.summaryScore || them > LIMITS.summaryScore) return null;
  const done = state.view.status === 'complete';
  return { status: state.view.status, us, them, result: done ? (us > them ? 'W' : us < them ? 'L' : 'T') : null };
}

/** Conflict cases of plan section 6.4. C1 (a retry after a lost response) is not a conflict: the server skips stored events. */
export type ConflictCase = 'C2' | 'C3' | 'C4' | 'C6' | 'C7' | 'C10';
export type AppendOutcome =
  | { kind: 'ok'; version: number; hash: string; head: GameHead; appended: number; skipped: number }
  | { kind: 'conflict'; case: ConflictCase; code: ConflictCode; head: Partial<GameHead> }
  | { kind: 'refused'; code: ConflictCode; detail?: string };
export function classifyAppend(expectedVersion: number, ackVersion: number, result: { ok: boolean; code?: ConflictCode; detail?: string; reached_version?: number; reached_hash?: string; appended?: number; skipped?: number } & Partial<GameHead>): AppendOutcome {
  const head: Partial<GameHead> = { version: result.version, head_hash: result.head_hash, authority_epoch: result.authority_epoch, scorer_user_id: result.scorer_user_id, scorer_device_id: result.scorer_device_id, discarded: result.discarded };
  if (result.ok) return { kind: 'ok', version: result.reached_version!, hash: result.reached_hash!, head: head as GameHead, appended: result.appended ?? 0, skipped: result.skipped ?? 0 };
  switch (result.code) {
    case 'EVENT_ID_REUSED': case 'DUPLICATE': return { kind: 'conflict', case: 'C2', code: result.code, head };
    case 'AUTHORITY': return { kind: 'conflict', case: 'C4', code: result.code, head };
    case 'DISCARDED': return { kind: 'conflict', case: 'C7', code: result.code, head };
    case 'VERSION_CONFLICT':
      // The cloud is behind what this device already had confirmed: it was rolled back by a restore (C10). Otherwise it moved on (C3).
      return { kind: 'conflict', case: typeof result.version === 'number' && result.version < Math.max(expectedVersion, ackVersion) ? 'C10' : 'C3', code: result.code, head };
    case 'DIVERGED':
      return { kind: 'conflict', case: typeof result.version === 'number' && result.version < ackVersion ? 'C10' : 'C6', code: result.code, head };
    default: return { kind: 'refused', code: result.code ?? 'QUOTA', detail: result.detail };
  }
}

/** True when this device holds the game's scoring authority (plan 6.5). */
export const holdsAuthority = (head: Pick<GameHead, 'scorer_user_id' | 'scorer_device_id'>, userId: string | null, deviceId: string): boolean =>
  userId !== null && head.scorer_user_id === userId && head.scorer_device_id === deviceId;

// ---------------------------------------------------------------------------------------------
// Status shown to the user (plan 6.3). Exact labels; NOT SAVED (a local failure) outranks every sync state.
// ---------------------------------------------------------------------------------------------
export type SyncStatus = 'not-saved' | 'conflict' | 'syncing' | 'local-saved' | 'cloud-saved';
export const STATUS_LABEL: Record<SyncStatus, string> = { 'not-saved': 'NOT SAVED', conflict: 'Conflict', syncing: 'Syncing', 'local-saved': 'Local Saved', 'cloud-saved': 'Cloud Saved' };
export function syncStatus(s: { localSaveFailed: boolean; conflict: boolean; inFlight: boolean; unsynced: number; uploaded: boolean }): SyncStatus {
  if (s.localSaveFailed) return 'not-saved';
  if (s.conflict) return 'conflict';
  if (s.inFlight) return 'syncing';
  if (s.unsynced > 0 || !s.uploaded) return 'local-saved';
  return 'cloud-saved';
}

// ---------------------------------------------------------------------------------------------
// Teams, rosters, presets and league profiles <-> cloud rows
// ---------------------------------------------------------------------------------------------
// v0.9.2: `teamType` and `rosterStatus` are present only when set. A team or player that never had one hashes exactly as it did in v0.9.1,
// so upgrading does not make every synced record look changed (and nothing is re-sent or flagged as a conflict).
export interface TeamShape { name: string; playerOrder: string[]; defaultLineup: LineupSpec | null; teamType?: TeamType; roeDefault?: boolean }
export interface PlayerShape { name: string; number: string; category: 'M' | 'F' | null; active: boolean; rosterStatus?: RosterStatus }
export interface PresetShape { name: string; lineup: string[]; bench: string[] }
export const teamShape = (t: Team): TeamShape => ({ name: t.name, playerOrder: t.players.map(p => p.id), defaultLineup: t.defaultLineup ? { lineup: [...t.defaultLineup.lineup], bench: [...t.defaultLineup.bench] } : null, ...(t.teamType ? { teamType: t.teamType } : {}), ...(typeof t.roeDefault === 'boolean' ? { roeDefault: t.roeDefault } : {}) });
export const playerShape = (p: RosterPlayer): PlayerShape => ({ name: p.name, number: p.number, category: p.category ?? null, active: p.active, ...(p.rosterStatus ? { rosterStatus: p.rosterStatus } : {}) });
export const presetShape = (p: LineupPreset): PresetShape => ({ name: p.name, lineup: [...p.lineup], bench: [...p.bench] });
/** v0.9.5 (SK-10): the part of a scheduled game that syncs. Start state and the local pending-start marker are not editable content. */
export interface PlanShape { opponent: string; date: string; time: string; side: 'away' | 'home'; profileId: string; profileVersion: number; lineup: string[]; bench: string[]; notAttending: string[] }
export const planShape = (p: ScheduledPlan): PlanShape => ({ opponent: p.opponent, date: p.date, time: p.time, side: p.side, profileId: p.profileId, profileVersion: p.profileVersion, lineup: [...p.lineup], bench: [...p.bench], notAttending: [...p.notAttending] });
export const cloudPlanShape = (p: CloudScheduledPlan): PlanShape => ({ opponent: p.opponent, date: p.game_date, time: p.game_time, side: p.side, profileId: p.profile_id, profileVersion: p.profile_version, lineup: [...p.lineup], bench: [...p.bench], notAttending: [...p.not_attending] });
export const planFromCloud = (p: CloudScheduledPlan): ScheduledPlan => ({ id: p.plan_id, opponent: p.opponent, date: p.game_date, time: p.game_time, side: p.side, profileId: p.profile_id, profileVersion: p.profile_version, lineup: [...p.lineup], bench: [...p.bench], notAttending: [...p.not_attending], status: p.status, ...(p.started_game_id ? { startedGameId: p.started_game_id } : {}), ...(p.deleted_at ? { deletedAt: p.deleted_at } : {}) });
const REMOVED_PLAN: PlanShape = { opponent: 'Removed', date: '2000-01-01', time: '', side: 'away', profileId: 'removed', profileVersion: 1, lineup: [], bench: [], notAttending: [] };

/** Last synced state of one record: its row version and the content hash that version had. */
export interface RecordSync { rowVersion: number; hash: string }
export type RecordKey = `team:${string}` | `player:${string}` | `preset:${string}` | `plan:${string}`;

/** What must be sent so the cloud matches the local team. Only changed records are sent, each with the row version it was based on
 *  (a mismatch is a per-record Conflict, never an overwrite). Removed players, presets and scheduled games are soft-deleted. */
export interface PlanPush { planId: string; expectedRowVersion: number; shape: PlanShape; deleted: boolean }
export interface TeamPush {
  team: { expectedRowVersion: number; shape: TeamShape } | null;
  players: PlayerWrite[];
  presets: { presetId: string; expectedRowVersion: number; shape: PresetShape; deleted: boolean }[];
  /** v0.9.5: absent when there is nothing to send, so older callers and expectations stay valid. */
  plans?: PlanPush[];
}
export function planTeamPush(team: Team, synced: ReadonlyMap<RecordKey, RecordSync>): TeamPush {
  const changed = (key: RecordKey, value: unknown) => { const s = synced.get(key); return !s || s.hash !== contentHash(value); };
  const ts = teamShape(team);
  const push: TeamPush = { team: null, players: [], presets: [] };
  if (changed(`team:${team.teamId}`, ts)) push.team = { expectedRowVersion: synced.get(`team:${team.teamId}`)?.rowVersion ?? 0, shape: ts };
  const ids = new Set<string>();
  for (const p of team.players) {
    ids.add(p.id); const shape = playerShape(p);
    if (changed(`player:${p.id}`, shape)) push.players.push({ player_id: p.id, name: shape.name, number: shape.number, category: shape.category, active: shape.active, ...(shape.rosterStatus ? { roster_status: shape.rosterStatus } : {}), removed: false, expected_row_version: synced.get(`player:${p.id}`)?.rowVersion ?? 0 });
  }
  const presetIds = new Set<string>();
  for (const x of team.presets ?? []) {
    presetIds.add(x.id); const shape = presetShape(x);
    if (changed(`preset:${x.id}`, shape)) push.presets.push({ presetId: x.id, expectedRowVersion: synced.get(`preset:${x.id}`)?.rowVersion ?? 0, shape, deleted: false });
  }
  const planIds = new Set<string>(), plans: PlanPush[] = [];
  for (const x of team.scheduledGames ?? []) {
    planIds.add(x.id);
    if (x.status === 'started') continue;   // the start transition is startScheduledGame's job, not an edit
    const shape = planShape(x);
    if (x.deletedAt) {
      if (synced.get(`plan:${x.id}`)?.hash !== REMOVED) plans.push({ planId: x.id, expectedRowVersion: synced.get(`plan:${x.id}`)?.rowVersion ?? 0, shape, deleted: true });
    } else if (changed(`plan:${x.id}`, shape)) plans.push({ planId: x.id, expectedRowVersion: synced.get(`plan:${x.id}`)?.rowVersion ?? 0, shape, deleted: false });
  }
  // Removals go FIRST, so replacing a player or preset at the server's limits (60 active players, 20 presets) never fails.
  const removedPlayers: PlayerWrite[] = [], removedPresets: TeamPush['presets'] = [], removedPlans: PlanPush[] = [];
  for (const [key, s] of synced) {
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    if (kind === 'player' && !ids.has(id) && s.hash !== REMOVED) removedPlayers.push({ player_id: id, name: '', number: '', category: null, active: false, removed: true, expected_row_version: s.rowVersion });
    if (kind === 'preset' && !presetIds.has(id) && s.hash !== REMOVED) removedPresets.push({ presetId: id, expectedRowVersion: s.rowVersion, shape: { name: 'Removed', lineup: [], bench: [] }, deleted: true });
    if (kind === 'plan' && !planIds.has(id) && s.hash !== REMOVED) removedPlans.push({ planId: id, expectedRowVersion: s.rowVersion, shape: REMOVED_PLAN, deleted: true });
  }
  push.players = [...removedPlayers, ...push.players];
  push.presets = [...removedPresets, ...push.presets];
  const allPlans = [...removedPlans, ...plans];
  if (allPlans.length) push.plans = allPlans;
  return push;
}
/** Hash recorded for a record that was removed (soft-deleted) in the cloud. */
export const REMOVED = 'removed';

/** Rebuilds a local Team from cloud rows: roster in the team's saved order (players not in it follow, oldest first), removed players and
 *  deleted presets left out, and the per-record sync state that matches it. */
export function teamFromCloud(row: CloudTeam, players: readonly CloudPlayer[], presets: readonly CloudPreset[], plans: readonly CloudScheduledPlan[] = []): { team: Team; synced: Map<RecordKey, RecordSync> } {
  const synced = new Map<RecordKey, RecordSync>();
  const live = players.filter(p => p.removed_at === null);
  const order = new Map(row.player_order.map((id, i) => [id, i]));
  const sorted = [...live].sort((a, b) => (order.get(a.player_id) ?? Infinity) - (order.get(b.player_id) ?? Infinity));
  const roster: RosterPlayer[] = sorted.map(p => ({
    ...(p.imported_player_ids?.length ? { importedPlayerIds: [...p.imported_player_ids] } : {}),
    id: p.player_id, name: p.name, number: p.number,
    ...(p.category ? { category: p.category } : {}),
    active: p.active, ...(p.roster_status ? { rosterStatus: p.roster_status } : {}),
  }));
  for (const p of players) synced.set(`player:${p.player_id}`, { rowVersion: p.row_version, hash: p.removed_at === null ? contentHash(playerShape(roster.find(r => r.id === p.player_id)!)) : REMOVED });
  const livePresets = presets.filter(x => x.deleted_at === null);
  for (const x of presets) synced.set(`preset:${x.preset_id}`, { rowVersion: x.row_version, hash: x.deleted_at === null ? contentHash({ name: x.name, lineup: x.lineup, bench: x.bench }) : REMOVED });
  const livePlans = plans.filter(p => p.deleted_at === null);
  for (const p of plans) synced.set(`plan:${p.plan_id}`, { rowVersion: p.row_version, hash: p.deleted_at === null ? contentHash(cloudPlanShape(p)) : REMOVED });
  const team: Team = {
    teamId: row.id, name: row.name, players: roster, createdAt: row.created_at, updatedAt: row.updated_at,
    ...(typeof row.roe_default === 'boolean' ? { roeDefault: row.roe_default } : {}),
    ...(row.team_type ? { teamType: row.team_type } : {}),
    ...(row.default_lineup ? { defaultLineup: { lineup: [...row.default_lineup.lineup], bench: [...row.default_lineup.bench] } } : {}),
    ...(livePresets.length ? { presets: livePresets.map(x => ({ id: x.preset_id, name: x.name, lineup: [...x.lineup], bench: [...x.bench] })) } : {}),
    ...(livePlans.length ? { scheduledGames: livePlans.map(planFromCloud) } : {}),
  };
  synced.set(`team:${row.id}`, { rowVersion: row.row_version, hash: contentHash(teamShape(team)) });
  return { team, synced };
}

/** League profiles are insert-only versions in the cloud; a version is identified by (profileId, version) and its content hash. */
export const profileKey = (p: Pick<LeagueProfile, 'profileId' | 'version'>): string => `${p.profileId}@${p.version}`;
export const profileHash = (p: LeagueProfile): string => contentHash(p);
