// v0.9.0 cloud-backed persistence: the operations Milestone 4's SyncEngine schedules (on save, on reconnect, on a timer).
// Each operation is safe to repeat at any time and after any failure:
//   * the local game is always committed first and is never changed, replaced or deleted here;
//   * the cloud acknowledgement advances only after the server confirms, and only to a hash this device computed itself;
//   * a retry after a lost response re-sends the same events or the same mutation id, which the server recognises (C1);
//   * every conflict keeps a copy of the local version and returns a Conflict; nothing is ever overwritten silently.
import { backupJson } from '../domain/export.ts';
import { replay } from '../domain/engine.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { Team } from '../domain/teams.ts';
import type { GameConfig, GameEvent, GameState } from '../domain/types.ts';
import { CanonicalError, canonicalJson, chainHashes, configHash, contentHash, nextChainHash, payloadHash, sha256Hex } from './canonical.ts';
import { GatewayError, isGatewayError } from './gateway.ts';
import type { CloudEvent, CloudGateway, CloudTeam, ConflictCode, GameHead, PlayerWrite } from './gateway.ts';
import { classifyAppend, compareLogs, deriveUnsynced, gameSummary, planBatches, planTeamPush, REMOVED, teamFromCloud, playerShape, presetShape, teamShape } from './model.ts';
import type { ConflictCase, GameAck, RecordKey, RecordSync } from './model.ts';
import type { CachedGame, SyncStore } from './syncStore.ts';

export interface SyncContext { gateway: CloudGateway; store: SyncStore; userId: string; now?: () => string }
const nowIso = (ctx: SyncContext) => (ctx.now ?? (() => new Date().toISOString()))();

export type UploadResult =
  | { kind: 'cloud-saved'; version: number; head: GameHead | null }
  | { kind: 'behind'; cloudVersion: number }                              // C5: the cloud has more plays; load them (nothing local is lost)
  | { kind: 'conflict'; case: ConflictCase | 'C2'; code: ConflictCode | 'INTEGRITY'; conflictId: string; head: Partial<GameHead> }
  | { kind: 'cannot-upload'; reason: string }
  | { kind: 'refused'; code: ConflictCode; detail?: string }
  | { kind: 'offline'; reason: 'unreachable' | 'signed-out' };

/** Deterministic, UUID-shaped mutation id: the same change re-sent after a lost response carries the same id. */
export function mutationId(...parts: (string | number)[]): string {
  const h = sha256Hex(parts.join('|'));
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const asEvents = (rows: readonly CloudEvent[]): GameEvent[] => rows.map(r => ({ id: r.event_id, at: r.at, action: r.action }));

async function keepConflict(ctx: SyncContext, state: GameState, teamId: string, c: ConflictCase | 'C2', code: string): Promise<string> {
  const existing = (await ctx.store.listConflicts(ctx.userId)).find(x => x.gameId === state.config.id && x.case === c && x.detail.endsWith(`@${state.events.length}`));
  if (existing) return existing.id;
  const copy = await ctx.store.addConflict({ userId: ctx.userId, gameId: state.config.id, teamId, case: c, createdAt: nowIso(ctx), detail: `${code} with ${state.events.length} local plays @${state.events.length}`, json: backupJson(state) });
  return copy.id;
}

/** Cloud chain hashes 0..n for a game, verified link by link against its config (so a damaged or tampered log is never trusted). */
function verifiedCloudChain(config: GameConfig, rows: readonly CloudEvent[]): string[] | null {
  const hashes = [configHash(config)];
  for (const [i, r] of rows.entries()) {
    if (r.seq !== i + 1) return null;
    const e = { id: r.event_id, at: r.at, action: r.action };
    if (payloadHash(e) !== r.payload_hash) return null;
    const next = nextChainHash(hashes[i], r.payload_hash);
    if (next !== r.chain_hash) return null;
    hashes.push(next);
  }
  return hashes;
}

/** Uploads a locally saved game's unsynced plays (or the whole game the first time). */
export async function uploadGame(ctx: SyncContext, teamId: string, state: GameState): Promise<UploadResult> {
  const { config, events } = state, gameId = config.id;
  try { canonicalJson(config); } catch (e) { return { kind: 'cannot-upload', reason: e instanceof CanonicalError ? e.message : 'This game cannot be stored in the cloud.' }; }
  try {
    let ack = await ctx.store.getAck(ctx.userId, gameId);
    let head: GameHead | null = null;
    if (!ack || deriveUnsynced(config, events, ack).kind === 'mismatch') {
      // First upload, or the local log changed underneath the acknowledgement (a Restore or an import): reconcile by comparing logs.
      const created = await ctx.gateway.createGame(teamId, config);
      if (!created.ok) return { kind: 'refused', code: created.code, detail: created.detail };
      head = { version: created.version, head_hash: created.head_hash, authority_epoch: created.authority_epoch, scorer_user_id: created.scorer_user_id, scorer_device_id: created.scorer_device_id, discarded: created.discarded };
      let common = 0, cloudHash = created.config_hash;
      if (created.version > 0) {
        const cloudChain = verifiedCloudChain(config, await ctx.gateway.gameEvents(gameId, 0));
        if (!cloudChain || (cloudChain.length - 1 === created.version && cloudChain[cloudChain.length - 1] !== created.head_hash)) {
          return { kind: 'conflict', case: 'C6', code: 'INTEGRITY', conflictId: await keepConflict(ctx, state, teamId, 'C6', 'INTEGRITY'), head };
        }
        const rel = compareLogs(config, events, cloudChain);
        if (rel.kind === 'behind') return { kind: 'behind', cloudVersion: cloudChain.length - 1 };
        if (rel.kind === 'diverged') return { kind: 'conflict', case: 'C6', code: 'DIVERGED', conflictId: await keepConflict(ctx, state, teamId, 'C6', 'DIVERGED'), head };
        common = rel.kind === 'in-sync' ? rel.version : rel.common; cloudHash = cloudChain[common];
        if (ack && ack.ackVersion > cloudChain.length - 1) {
          // The cloud is behind what this device already had confirmed (restored from a backup): never re-send automatically (C10).
          return { kind: 'conflict', case: 'C10', code: 'VERSION_CONFLICT', conflictId: await keepConflict(ctx, state, teamId, 'C10', 'VERSION_CONFLICT'), head };
        }
      }
      if (ack && ack.ackVersion > common) {
        return { kind: 'conflict', case: 'C10', code: 'VERSION_CONFLICT', conflictId: await keepConflict(ctx, state, teamId, 'C10', 'VERSION_CONFLICT'), head };
      }
      ack = { gameId, teamId, ackVersion: common, ackHash: cloudHash, epoch: created.authority_epoch, ...(ack?.review ? { review: ack.review } : {}) };
      await ctx.store.advanceAck(ctx.userId, ack, true);
    }
    if (ack.review === 'C10') return { kind: 'conflict', case: 'C10', code: 'VERSION_CONFLICT', conflictId: await keepConflict(ctx, state, teamId, 'C10', 'VERSION_CONFLICT'), head: head ?? {} };
    const unsynced = deriveUnsynced(config, events, ack);
    if (unsynced.kind !== 'events') return { kind: 'conflict', case: 'C6', code: 'DIVERGED', conflictId: await keepConflict(ctx, state, teamId, 'C6', 'DIVERGED'), head: head ?? {} };
    if (unsynced.events.length === 0) return { kind: 'cloud-saved', version: ack.ackVersion, head };
    const plan = planBatches(unsynced.events, unsynced.from);
    if (!plan.ok) return { kind: 'cannot-upload', reason: plan.reason };
    const local = chainHashes(config, events);
    for (const [i, batch] of plan.batches.entries()) {
      const last = i === plan.batches.length - 1;
      const r = await ctx.gateway.appendEvents(gameId, batch.expectedVersion, local[batch.expectedVersion], ack.epoch, batch.events, last ? gameSummary(state) : null);
      const outcome = classifyAppend(batch.expectedVersion, ack.ackVersion, r);
      if (outcome.kind === 'refused') return { kind: 'refused', code: outcome.code, detail: outcome.detail };
      if (outcome.kind === 'conflict') return { kind: 'conflict', case: outcome.case, code: outcome.code, conflictId: await keepConflict(ctx, state, teamId, outcome.case, outcome.code), head: outcome.head };
      if (outcome.hash !== local[outcome.version]) {
        // The server confirmed a different history than this device computed: stop, keep a copy, never advance the acknowledgement.
        return { kind: 'conflict', case: 'C6', code: 'INTEGRITY', conflictId: await keepConflict(ctx, state, teamId, 'C6', 'INTEGRITY'), head: outcome.head };
      }
      ack = { ...ack, ackVersion: outcome.version, ackHash: outcome.hash, epoch: outcome.head.authority_epoch };
      await ctx.store.advanceAck(ctx.userId, ack);
      head = outcome.head;
    }
    return { kind: 'cloud-saved', version: ack.ackVersion, head };
  } catch (e) {
    if (isGatewayError(e, 'unreachable')) return { kind: 'offline', reason: 'unreachable' };
    if (isGatewayError(e, 'signed-out')) return { kind: 'offline', reason: 'signed-out' };
    if (isGatewayError(e, 'invalid')) return { kind: 'cannot-upload', reason: e.message };
    throw e;
  }
}

export class CloudIntegrityError extends Error {}
/** Downloads (or tops up) a teammate-visible game, verifies every hash link, replays it with the real engine and caches it.
 *  Returns the replayed state. Statistics are computed from it exactly as for local games.
 *  `head` (from listGames) lets a cache that no longer matches the cloud (restored from a backup) be detected and replaced. */
export async function downloadGame(ctx: SyncContext, teamId: string, gameId: string, head?: Pick<GameHead, 'version' | 'head_hash'>): Promise<{ state: GameState; cached: CachedGame }> {
  let cached = await ctx.store.getGameCache(ctx.userId, gameId);
  if (cached?.teamId !== teamId) cached = null;
  if (cached && head && (head.version < cached.events.length || (head.version === cached.events.length && head.head_hash !== cached.hashes[cached.hashes.length - 1]))) cached = null;
  try { return await fetchVerified(ctx, teamId, gameId, cached); }
  catch (e) {
    if (!(e instanceof CloudIntegrityError) || !cached) throw e;
    return fetchVerified(ctx, teamId, gameId, null); // the cache no longer continues into the cloud's log: start again from play 1
  }
}
async function fetchVerified(ctx: SyncContext, teamId: string, gameId: string, cached: CachedGame | null): Promise<{ state: GameState; cached: CachedGame }> {
  const config = cached?.config ?? await ctx.gateway.gameConfig(gameId);
  if (!config) throw new GatewayError('forbidden', 'This game is not available to you.');
  if (config.id !== gameId) throw new CloudIntegrityError(`Cloud game ${gameId} has a mismatched scorebook ID.`);
  const from = cached?.events.length ?? 0;
  const rows = await ctx.gateway.gameEvents(gameId, from);
  const hashes = cached ? [...cached.hashes] : [configHash(config)];
  for (const [i, r] of rows.entries()) {
    if (r.seq !== from + i + 1 || payloadHash({ id: r.event_id, at: r.at, action: r.action }) !== r.payload_hash) throw new CloudIntegrityError(`Cloud game ${gameId} failed verification at play ${r.seq}.`);
    const next = nextChainHash(hashes[hashes.length - 1], r.payload_hash);
    if (next !== r.chain_hash) throw new CloudIntegrityError(`Cloud game ${gameId} failed verification at play ${r.seq}.`);
    hashes.push(next);
  }
  const events = [...(cached?.events ?? []), ...asEvents(rows)];
  const replayed = replay(config, events);
  if (!replayed.ok) throw new CloudIntegrityError(`Cloud game ${gameId} does not replay: ${replayed.error.message}`);
  const next: CachedGame = { gameId, teamId, config, events, hashes, fetchedAt: nowIso(ctx) };
  if (!cached || rows.length) await ctx.store.putGameCache(ctx.userId, next);
  return { state: replayed.state, cached: next };
}

/** D-91: reads and verifies a cloud game for read-only viewing without writing the game cache (a removed download stays removed). */
export async function readVerifiedGame(ctx: SyncContext, gameId: string): Promise<GameState> {
  const config = await ctx.gateway.gameConfig(gameId);
  if (!config) throw new GatewayError('forbidden', 'This game is not available to you.');
  if (config.id !== gameId) throw new CloudIntegrityError(`Cloud game ${gameId} has a mismatched scorebook ID.`);
  const rows = await ctx.gateway.gameEvents(gameId, 0);
  const hashes = [configHash(config)];
  for (const [i, r] of rows.entries()) {
    if (r.seq !== i + 1 || payloadHash({ id: r.event_id, at: r.at, action: r.action }) !== r.payload_hash) throw new CloudIntegrityError(`Cloud game ${gameId} failed verification at play ${r.seq}.`);
    const next = nextChainHash(hashes[hashes.length - 1], r.payload_hash);
    if (next !== r.chain_hash) throw new CloudIntegrityError(`Cloud game ${gameId} failed verification at play ${r.seq}.`);
    hashes.push(next);
  }
  const replayed = replay(config, asEvents(rows));
  if (!replayed.ok) throw new CloudIntegrityError(`Cloud game ${gameId} does not replay: ${replayed.error.message}`);
  return replayed.state;
}
/** Claims a released game, or takes over scoring (owner, or the same user on another device).
 *  The acknowledgement records the new epoch. It moves forward to the cloud head only when the cloud still holds exactly what this
 *  device confirmed (checked by hash); the caller then loads the newer plays. If this device had confirmed MORE than the cloud holds,
 *  or a different history (the cloud was restored), or the game is already marked C10, the acknowledgement keeps its version and the
 *  marker, and the result says C10: uploads stay a Conflict and nothing is re-sent or replaced until the owner's explicit recovery. */
export async function becomeScorer(ctx: SyncContext, teamId: string, gameId: string, mode: 'claim' | 'take-over', expectedEpoch: number): Promise<{ ok: true; head: GameHead; conflict: 'C10' | null } | { ok: false; code: ConflictCode }> {
  const r = mode === 'claim' ? await ctx.gateway.claimScoring(gameId, expectedEpoch) : await ctx.gateway.takeOverScoring(gameId, expectedEpoch);
  if (!r.ok) return { ok: false, code: r.code };
  const head: GameHead = { version: r.version, head_hash: r.head_hash, authority_epoch: r.authority_epoch, scorer_user_id: r.scorer_user_id, scorer_device_id: r.scorer_device_id, discarded: r.discarded };
  const ack = await ctx.store.getAck(ctx.userId, gameId);
  let ahead = !!ack && (ack.review === 'C10' || ack.ackVersion > head.version || (ack.ackVersion === head.version && ack.ackHash !== head.head_hash));
  // The authority moved on the server already: record the new epoch first, so a failed read below never leaves a stale epoch.
  if (ack) await ctx.store.advanceAck(ctx.userId, { ...ack, epoch: head.authority_epoch });
  if (ack && !ahead && ack.ackVersion > 0 && head.version > ack.ackVersion) {
    // The cloud has more plays: move forward only if it still holds exactly what this device confirmed at ackVersion.
    const at = (await ctx.gateway.gameEvents(gameId, ack.ackVersion - 1))[0];
    ahead = !at || at.seq !== ack.ackVersion || at.chain_hash !== ack.ackHash;
  }
  if (ahead) { await ctx.store.advanceAck(ctx.userId, { ...ack!, epoch: head.authority_epoch, review: 'C10' }); return { ok: true, head, conflict: 'C10' }; }
  await ctx.store.advanceAck(ctx.userId, { gameId, teamId, ackVersion: head.version, ackHash: head.head_hash, epoch: head.authority_epoch });
  return { ok: true, head, conflict: null };
}

/** C10 recovery, confirmed by the owner (or the scorer holding the game, who must hold its authority now): the cloud was restored
 *  to an earlier point. Only when the cloud's verified log is still a prefix of this device's game is the acknowledgement moved back
 *  to that point (an explicit, allowed regression); the missing plays then go up as normal versioned, authority-checked appends. */
export async function resendAfterRollback(ctx: SyncContext, teamId: string, state: GameState, head: Pick<GameHead, 'version' | 'head_hash' | 'authority_epoch'>): Promise<UploadResult> {
  const { config, events } = state, gameId = config.id;
  try {
    const chain = verifiedCloudChain(config, await ctx.gateway.gameEvents(gameId, 0));
    if (!chain || chain.length - 1 !== head.version || chain[chain.length - 1] !== head.head_hash) return { kind: 'conflict', case: 'C6', code: 'INTEGRITY', conflictId: await keepConflict(ctx, state, teamId, 'C6', 'INTEGRITY'), head: {} };
    const rel = compareLogs(config, events, chain);
    if (rel.kind === 'behind') return { kind: 'behind', cloudVersion: chain.length - 1 };
    if (rel.kind === 'diverged') return { kind: 'conflict', case: 'C6', code: 'DIVERGED', conflictId: await keepConflict(ctx, state, teamId, 'C6', 'DIVERGED'), head: {} };
    const common = rel.kind === 'in-sync' ? rel.version : rel.common;
    await ctx.store.advanceAck(ctx.userId, { gameId, teamId, ackVersion: common, ackHash: chain[common], epoch: head.authority_epoch }, true);
    for (const c of await ctx.store.listConflicts(ctx.userId)) if (c.gameId === gameId && c.case === 'C10') await ctx.store.removeConflict(c.id);
  } catch (e) {
    if (isGatewayError(e, 'unreachable')) return { kind: 'offline', reason: 'unreachable' };
    if (isGatewayError(e, 'signed-out')) return { kind: 'offline', reason: 'signed-out' };
    throw e;
  }
  return uploadGame(ctx, teamId, state);
}
// ---------------------------------------------------------------------------------------------
// Teams, rosters, presets, league profiles
// ---------------------------------------------------------------------------------------------
export type TeamPushResult =
  | { kind: 'cloud-saved'; sent: number }
  | { kind: 'conflict'; records: string[]; conflictId: string }
  | { kind: 'refused'; code: ConflictCode; detail?: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'offline'; reason: 'unreachable' | 'signed-out' };

/** Sends only the records that changed since they were last synced, each checked against the row version it was based on. */
export async function pushTeam(ctx: SyncContext, team: Team, createName: string | null = team.name): Promise<TeamPushResult> {
  const conflicts: string[] = [];
  const conflictResult = async (): Promise<TeamPushResult> => {
    // One copy per (team, conflicting records, local content): timer retries never pile up copies.
    const detail = `Changed on another device: ${conflicts.join(', ')} @${contentHash(team)}`;
    const existing = (await ctx.store.listConflicts(ctx.userId)).find(c => c.teamId === team.teamId && c.case === 'record' && c.detail === detail);
    const copy = existing ?? await ctx.store.addConflict({ userId: ctx.userId, gameId: null, teamId: team.teamId, case: 'record', createdAt: nowIso(ctx), detail, json: JSON.stringify({ format: 'diamond-ledger-teams', schema: 1, exportedAt: nowIso(ctx), teams: [team] }) });
    return { kind: 'conflict', records: [...conflicts], conflictId: copy.id };
  };
  try {
    const synced = await ctx.store.getRecords(ctx.userId, team.teamId);
    if (!synced.has(`team:${team.teamId}`)) {
      if (createName === null) return { kind: 'refused', code: 'NOT_A_MEMBER' };
      const created = await ctx.gateway.createTeam(team.teamId, createName);
      if (!created.ok) {
        if (created.code === 'ID_TAKEN') { conflicts.push(`team:${team.teamId}`); return conflictResult(); }
        return { kind: 'refused', code: created.code, detail: created.detail };
      }
      const fresh = { name: createName.trim(), playerOrder: [] as string[], defaultLineup: null };
      if (!created.created) {
        // The team already exists in the cloud. Continue only if it is still exactly as this device would have created it
        // (a retry after a lost answer). Otherwise the cloud copy is someone's work: adopt it first (pullTeams + adoptCloudTeam).
        const row = (await ctx.gateway.listTeams()).find(t => t.id === team.teamId);
        if (!row || row.row_version !== 1 || row.name !== fresh.name || row.player_order.length || row.default_lineup) { conflicts.push(`team:${team.teamId}`); return conflictResult(); }
      }
      if (created.team_id !== team.teamId) return { kind: 'invalid', message: 'The cloud returned a different team ID.' };
      synced.set(`team:${team.teamId}`, { rowVersion: created.row_version, hash: contentHash(fresh) });
      await ctx.store.recordTeamRegistration(ctx.userId, team.teamId, synced);
    }
    const push = planTeamPush(team, synced);
    let sent = 0;
    const playerHash = (p: PlayerWrite) => p.removed ? REMOVED : contentHash(playerShape({ id: p.player_id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}), active: p.active, ...(p.roster_status ? { rosterStatus: p.roster_status } : {}) }));
    // Removals first (planTeamPush orders them so), then additions and edits; players before the team, so the batting order never
    // names a player the cloud has not stored. Once anything conflicts, no further addition is sent: at the server's limits an
    // addition could only fail, and the Conflict is what the user must see.
    for (let i = 0; i < push.players.length; i += 60) {
      const rows = push.players.slice(i, i + 60).filter(p => p.removed || !conflicts.length);
      if (!rows.length) continue;
      const r = await ctx.gateway.savePlayers(team.teamId, rows, mutationId(ctx.userId, 'save_players', team.teamId, ...rows.map(p => `${p.player_id}:${p.expected_row_version}:${playerHash(p)}`)));
      if (r.ok) {
        for (const p of rows) synced.set(`player:${p.player_id}`, { rowVersion: r.row_versions[p.player_id], hash: playerHash(p) });
        sent += rows.length; await ctx.store.setRecords(ctx.userId, team.teamId, synced);
      } else if (r.code === 'ROW_VERSION_CONFLICT') conflicts.push(...('conflicts' in r && r.conflicts ? r.conflicts.map(c => `player:${c.player_id}`) : ['players']));
      else return { kind: 'refused', code: r.code, detail: r.detail };
    }
    for (const x of push.presets) {
      if (!x.deleted && conflicts.length) continue;
      const hash = x.deleted ? REMOVED : contentHash(x.shape);
      const r = await ctx.gateway.savePreset(team.teamId, x.presetId, x.expectedRowVersion, x.shape.name, x.shape.lineup, x.shape.bench, x.deleted, mutationId(ctx.userId, 'save_preset', team.teamId, x.presetId, x.expectedRowVersion, hash));
      if (r.ok) { synced.set(`preset:${x.presetId}`, { rowVersion: r.row_version, hash }); sent++; await ctx.store.setRecords(ctx.userId, team.teamId, synced); }
      else if (r.code === 'ROW_VERSION_CONFLICT') conflicts.push(`preset:${x.presetId}`);
      else return { kind: 'refused', code: r.code, detail: r.detail };
    }
    for (const x of push.plans ?? []) {
      if (!x.deleted && conflicts.length) continue;
      const hash = x.deleted ? REMOVED : contentHash(x.shape);
      const r = await ctx.gateway.saveScheduledGame(team.teamId, x.planId, x.expectedRowVersion, x.shape, x.deleted, mutationId(ctx.userId, 'save_scheduled_game', team.teamId, x.planId, x.expectedRowVersion, hash));
      if (r.ok) { synced.set(`plan:${x.planId}`, { rowVersion: r.row_version, hash }); sent++; await ctx.store.setRecords(ctx.userId, team.teamId, synced); }
      else if (r.code === 'ROW_VERSION_CONFLICT') conflicts.push(`plan:${x.planId}`);
      else if (r.code === 'ALREADY_STARTED') conflicts.push(`plan:${x.planId}`);
      else return { kind: 'refused', code: r.code, detail: r.detail };
    }
    if (push.team && !conflicts.length) {
      const s = push.team.shape, hash = contentHash(s), base = synced.get(`team:${team.teamId}`)!.rowVersion;
      const r = await ctx.gateway.updateTeam(team.teamId, base, s.name, s.playerOrder, s.defaultLineup, mutationId(ctx.userId, 'update_team', team.teamId, base, hash), s.teamType, s.roeDefault ?? null);
      if (r.ok) { synced.set(`team:${team.teamId}`, { rowVersion: r.row_version, hash }); sent++; await ctx.store.setRecords(ctx.userId, team.teamId, synced); }
      else if (r.code === 'ROW_VERSION_CONFLICT') conflicts.push(`team:${team.teamId}`);
      else return { kind: 'refused', code: r.code, detail: r.detail };
    }
    if (conflicts.length) return conflictResult();
    return { kind: 'cloud-saved', sent };
  } catch (e) {
    if (isGatewayError(e, 'unreachable')) return { kind: 'offline', reason: 'unreachable' };
    if (isGatewayError(e, 'signed-out')) return { kind: 'offline', reason: 'signed-out' };
    if (isGatewayError(e, 'invalid')) return conflicts.length ? conflictResult() : { kind: 'invalid', message: e.message };
    throw e;
  }
}

/** Reads every team the user belongs to, as local Team records, with the row versions the cloud holds for each record.
 *  It does NOT change what this device last synced: a device with unsent edits must keep the row versions those edits were based
 *  on, so the server can refuse them as a Conflict instead of letting them overwrite a teammate's change. Call `adoptCloudTeam`
 *  only after the cloud copy has actually replaced the local team (or when the device has no local copy of it). */
export async function pullTeams(ctx: SyncContext): Promise<{ team: Team; role: CloudTeam['role']; profiles: LeagueProfile[]; records: Map<RecordKey, RecordSync> }[]> {
  const out: { team: Team; role: CloudTeam['role']; profiles: LeagueProfile[]; records: Map<RecordKey, RecordSync> }[] = [];
  for (const row of await ctx.gateway.listTeams()) {
    const records = await ctx.gateway.teamRecords(row.id);
    const { team, synced } = teamFromCloud(row, records.players, records.presets, records.plans);
    await ctx.store.putTeamCache(ctx.userId, row.id, { team: row, records, games: await ctx.gateway.listGames(row.id), fetchedAt: nowIso(ctx) });
    out.push({ team, role: row.role, profiles: records.profiles.map(p => p.body), records: synced });
  }
  return out;
}
/** Records that this device now holds exactly the cloud's copy of a team (from pullTeams). */
export function adoptCloudTeam(ctx: SyncContext, teamId: string, records: ReadonlyMap<RecordKey, RecordSync>): Promise<void> {
  return ctx.store.setRecords(ctx.userId, teamId, records);
}
/** True when the local team has edits the cloud has not confirmed (so the cloud copy must not simply replace it). */
export async function hasUnsentTeamEdits(ctx: SyncContext, team: Team): Promise<boolean> {
  const p = planTeamPush(team, await ctx.store.getRecords(ctx.userId, team.teamId));
  return p.team !== null || p.players.length > 0 || p.presets.length > 0 || (p.plans?.length ?? 0) > 0
    || (team.scheduledGames ?? []).some(x => !!x.pendingStartGameId);
}

/** League profile versions are insert-only: the same version with the same content is a no-op; different content is a conflict. */
export async function pushProfile(ctx: SyncContext, teamId: string, profile: LeagueProfile): Promise<{ kind: 'cloud-saved'; created: boolean } | { kind: 'conflict' | 'refused'; code: ConflictCode } | { kind: 'offline'; reason: 'unreachable' | 'signed-out' }> {
  try {
    const r = await ctx.gateway.addProfileVersion(teamId, profile);
    if (r.ok) return { kind: 'cloud-saved', created: r.created };
    return { kind: r.code === 'PROFILE_VERSION_EXISTS' ? 'conflict' : 'refused', code: r.code };
  } catch (e) {
    if (isGatewayError(e, 'unreachable')) return { kind: 'offline', reason: 'unreachable' };
    if (isGatewayError(e, 'signed-out')) return { kind: 'offline', reason: 'signed-out' };
    throw e;
  }
}
// Re-exported for the engine (Milestone 4) and tests.
export { teamShape, presetShape, playerShape };
export type { GameAck, RecordKey, RecordSync };
