import type { BoundStart, GameTeamBinding, preparedStartStore } from '../storage/persistence.ts';
import { awaitingLink, linkRefusalText, roleLinkRefusal } from '../domain/preparedGame.ts';
import type { PreparedStart } from '../domain/preparedGame.ts';
// v0.9.0 SyncEngine (Milestone 4): keeps this device's games, teams and league profiles in step with the cloud, in the background.
// - Scoring never waits for it: a play is "Local Saved" once IndexedDB has it (src/storage), exactly as in v0.8.1.
// - Unsynced plays are derived from the acknowledgement (src/sync/model.ts), so there is no separate queue that could drift.
// - Push, then pull. Every write is version-checked and idempotent (src/sync/operations.ts); a refusal becomes a visible Conflict
//   with a downloadable copy, never a silent overwrite.
// - One tab at a time (Web Locks). Retries back off from 2 seconds to 5 minutes, with jitter. "Unreachable" never signs anyone out.
import type { LeagueProfile } from '../domain/profiles.ts';
import { teamsExportJson } from '../domain/teams.ts';
import type { ScheduledPlan, Team } from '../domain/teams.ts';
import type { GameConfig, GameState } from '../domain/types.ts';
import { canEditRoster, canScore, GatewayError, isGatewayError } from './gateway.ts';
import { duplicateGames, inProgressElsewhere } from './gameIntegrity.ts';
import type { CloudGameRow, CloudGateway, CloudTeam, ConflictCode, Role, StartedScheduleOperation } from './gateway.ts';
import { backupJson, importBackup } from '../domain/export.ts';
import { replay } from '../domain/engine.ts';
import { chainHashes, configHash, sha256Hex } from './canonical.ts';
import { compareLogs, deriveUnsynced, syncStatus } from './model.ts';
import type { RecordKey, RecordSync, SyncStatus } from './model.ts';
import { adoptCloudTeam, becomeScorer, downloadGame, hasUnsentTeamEdits, mutationId as stableMutationId, readVerifiedGame, pullTeams, pushProfile, pushTeam, resendAfterRollback, uploadGame } from './operations.ts';
import { conflictVersionJson, historyOfBackup, keepsHistory } from './history.ts';
import { withDeviceGameDisposition } from './cloud.ts';
import type { SyncContext, UploadResult } from './operations.ts';
import { conflictLocalGameId, readableTeam } from './syncStore.ts';
import type { ConflictCopy, RosterRoleSnapshot } from './syncStore.ts';
import { KEEP_MY_GAME_SCORER_MESSAGE, teamCapabilities } from './permissions.ts';
import { shortId } from './diagnostics.ts';
import type { GameFacts, GameLink, SyncDiagnostics } from './diagnostics.ts';
import { gameIndex } from './gameIndex.ts';
import type { GameIndex, LocalCopy } from './gameIndex.ts';

/** The device's own database (src/storage/persistence.ts in the app; in memory in tests). Sync never writes the active slot, except
 *  through `followOpenGame` (#98), which the app guards. */
export interface LocalData {
  activeGame(): Promise<GameState | null>;
  libraryGames(): Promise<GameState[]>;
  /** Adds or extends library copies (never the active slot, never dropping plays the device has). */
  importGames(states: readonly GameState[], teams: ReadonlyMap<string, string>): Promise<void>;
  /** Replaces a library copy after the user chose the cloud's version (never the active slot). */
  replaceGame(state: GameState, source: GameTeamBinding, expectedJson?: string): Promise<void>;
  teams(): Promise<Team[]>;
  saveTeam(team: Team): Promise<void>;
  profiles(): Promise<LeagueProfile[]>;
  addProfile(profile: LeagueProfile): Promise<void>;
  teamCopies?(): Promise<{ team: Team; createName?: string }[]>;
  saveCloudTeam?(team: Team, expected?: Team | null): Promise<boolean>;
  beginTeamShare?(team: Team): Promise<boolean>;
  completeTeamCreate?(teamId: string): Promise<void>;
  /** D-107 (#144): the Server refused to create this new team (NOT_TEAM_ADMIN): keep it, and its games, on this device. Returns the
   *  game IDs that became its device games, or null when nothing was changed. */
  keepTeamOnDevice?(teamId: string): Promise<string[] | null>;
  gameAssignments?(): Promise<Map<string, string>>;
  canOpenGame?(gameId: string, teamId: string): Promise<boolean>;
  /** v0.9.1: what this browser holds for a game (read-only), and the explicit replacement of a copy that is not linked to this account:
   *  it archives the copy inside the device database, then removes it. Null when done, else the reason in plain words. */
  gameCopy?(gameId: string): Promise<{ json: string; events: number; open: boolean; teamId?: string } | null>;
  replaceGameCopy?(gameId: string, expectedJson: string): Promise<string | null>;
  /** v0.9.5 (JF-1): remove the old library identity after a confirmed game re-key. Never the active slot. */
  removeLibraryGame?(gameId: string, expectedJson: string, teamId: string): Promise<void>;
  adoptLegacyGames?(bindings: ReadonlyMap<string, { userId: string; teamId: string }>): Promise<boolean>;
  preparedStarts?: ReturnType<typeof preparedStartStore>;
  /** Older clients kept start receipts in Setup and pending IDs on the team. Neither can release an upload. */
  legacyStarts?(): BoundStart[];
  onPreparedStart?(start: BoundStart): void;
  /** #98: put a newer accepted copy of the open game in place of the open copy (the follower update). The app writes only when the
   *  same game is still open, unchanged, with nothing saving, and the new copy keeps every play of it (keepsHistory); it writes
   *  through persistence.ts with the scoring slot's revision check and keeps the copy's team binding. False when nothing was written. */
  followOpenGame?(state: GameState, source: { userId: string; teamId: string }): Promise<boolean>;
  /** #99: the team each library copy is bound to on this device, for this account (read-only): a cloud team binding, or the device
   *  team chosen at Start. */
  gameTeams?(): Promise<ReadonlyMap<string, { teamId: string; kind: 'cloud' | 'device' }>>;
  /** D-77 (#47, WP-3b): delete this account's library copy of a game the team discarded (never the active slot). Through
   *  persistence.ts, only when the copy still equals `expectedJson` and is bound to this account and team; the binding stays, so a
   *  restore brings the copy back with the same role. Throws when nothing was removed. */
  removeDiscardedCopy?(gameId: string, expectedJson: string, teamId: string): Promise<void>;
  /** D-77: close the open game after the team discarded it. The app empties the scoring slot only when the same game is still open,
   *  its saved copy equals `expectedJson` (the copy sync checked), nothing is saving and the binding matches, and says why.
   *  `kept`: the plays the cloud lacks were kept as a Conflict first. False when nothing changed (sync tries again next round). */
  closeDiscardedGame?(gameId: string, expectedJson: string, source: { userId: string; teamId: string }, kept: boolean): Promise<boolean>;
}

export type Scorer = 'this-device' | 'other-device' | 'nobody' | 'unknown';
export interface GameSync {
  gameId: string; teamId: string; label: string; status: SyncStatus; unsynced: number;
  /** How many plays this device's copy had when `status` was worked out (null: not on this device). A screen holding a
   *  different number shows Local Saved until the next refresh, so a new play is never briefly shown as Cloud Saved. */
  localEvents: number | null;
  scorer: Scorer; row: CloudGameRow | null; conflict: ConflictCopy | null;
  prepared?: PreparedStart;
  scoringAccessLost?: boolean;
  /** Why the game is not uploading (refused, not allowed, cannot be stored), in plain words. */
  problem: string | null;
}
export type TeamStatus = 'cloud-saved' | 'pending' | 'offline' | 'unverified' | 'conflict' | 'blocked';
export interface TeamSync { teamId: string; name: string; role: Role | null; problem: string | null; status: TeamStatus; updatedAt?: string; accessRemoved?: true; /** v0.9.6: this account is the team's accountable Owner (teams.owned_by). */ isOwner?: boolean }
export type Phase = 'idle' | 'syncing' | 'offline' | 'signed-out';
/** One read of a team as the cloud holds it (see cloudTeamSnapshot). */
export interface TeamSnapshot { teamId: string; role: Role; records: ReadonlyMap<RecordKey, RecordSync>; json: string }
export interface SyncSnapshot {
  phase: Phase; lastSyncAt: string | null; nextRetryAt: number | null; message: string | null;
  games: GameSync[]; teams: TeamSync[]; conflicts: ConflictCopy[]; membership: RosterRoleSnapshot;
  /** v0.9.2/v0.9.6: may this account create teams? Derived from account_status().league_admin.active; `undefined` until the cloud has answered (nothing is hidden before then). */
  canCreateTeams?: boolean | null;
  /** v0.9.6: the account's League Admin allocation from account_status; null when never granted. */
  leagueAdmin?: { active: boolean; team_quota: number; owned_count: number } | null;
  /** #99 (WP-3a): one entry per game ID this account may read on this device (src/sync/gameIndex.ts). Absent until the first refresh. */
  index?: GameIndex;
}

export interface EngineOptions {
  ctx: SyncContext; local: LocalData;
  signInId?: string;
  /** Runs `round` only if no other tab is syncing (navigator.locks); returns false when skipped. */
  exclusive?: (round: () => Promise<void>) => Promise<boolean>;
  random?: () => number;
  now?: () => number;
  /** Called after sync wrote teams, profiles or library games, so the screens can re-read them. */
  onLocalChange?: (what: 'teams' | 'profiles' | 'games') => void;
}

/** v1.2.1 (#48): the team's latest copy of a game for a list's Open action, or why it is not offered. */
export type LatestGame = { ok: true; state: GameState; source: GameTeamBinding }
  | { ok: false; reason: 'unavailable' | 'discarded' | 'hidden' | 'offline' | 'changed' | 'not-installed' };
export type PeekGame = { ok: true; state: GameState; source: GameTeamBinding }
  | { ok: false; reason: 'unavailable' | 'discarded' | 'offline' | 'changed' };
export const RETRY_MIN_MS = 2_000, RETRY_MAX_MS = 300_000, POLL_MS = 30_000;
/** The longest Create team waits for the account's capability answer before saving the team (v1.3.3 review). */
export const CAPABILITY_WAIT_MS = 4_000;
export const retryDelay = (failures: number, random: () => number): number => {
  const base = Math.min(RETRY_MAX_MS, RETRY_MIN_MS * 2 ** Math.max(0, failures - 1));
  return Math.round(base / 2 + random() * (base / 2)); // "equal jitter": between half and all of the step
};
const ROSTER_ROLE = 'Your current role in this team cannot change its roster or lineup.';
const label = (s: GameState) => `${s.config.teamName} ${s.config.side === 'home' ? 'vs' : '@'} ${s.config.opponent} · ${s.config.date}`;
/** v0.9.6 (B-205): League Admin wording for account/ownership refusals, shared with the Account screens. */
export const LEAGUE_ADMIN_PROBLEM: Readonly<Record<'NOT_TEAM_ADMIN' | 'QUOTA' | 'NOT_ELIGIBLE' | 'OWNER_MEMBERSHIP', string>> = {
  NOT_TEAM_ADMIN: 'League Admins create cloud teams. Your teams on this device still work.',
  QUOTA: 'No team allocation left. Ask the App Admin for more.',
  NOT_ELIGIBLE: 'That account is not a League Admin.',
  OWNER_MEMBERSHIP: 'Transfer ownership first: the owner stays Captain.',
};
/** Team-write refusals: creation/ownership use League Admin wording; record-limit quotas keep the Server's detail. */
const teamRefusal = (code: string, detail?: string): string => {
  if (code === 'NOT_TEAM_ADMIN') return LEAGUE_ADMIN_PROBLEM.NOT_TEAM_ADMIN;
  if (code === 'QUOTA' && !detail) return LEAGUE_ADMIN_PROBLEM.QUOTA;
  return detail ?? PROBLEM[code] ?? `The cloud refused the team (${code}).`;
};
const PROBLEM: Partial<Record<string, string>> = {
  forbidden: 'Your role in this team cannot add or change this game.',
  NOT_A_MEMBER: 'Your role in this team cannot add or change this game.',
  // QUOTA on a game path means the team's game limit; team creation uses LEAGUE_ADMIN_PROBLEM.
  QUOTA: 'The team has reached its limit of games in the cloud.',
  ID_TAKEN: 'Another team already uses this game id.',
  DISCARDED: 'This game was discarded for the team.',
  GAME_COMPLETE: 'This game is Final in the cloud. A Captain or Co-Captain can reopen it (Game info); until then, changes stay on this device.',
  NOT_TEAM_ADMIN: LEAGUE_ADMIN_PROBLEM.NOT_TEAM_ADMIN,
};

export class SyncEngine {
  private o: EngineOptions; private random: () => number; private now: () => number;
  private snap: SyncSnapshot = { phase: 'idle', lastSyncAt: null, nextRetryAt: null, message: null, games: [], teams: [], conflicts: [], membership: { version: 0, roles: new Map(), seen: new Set() } };
  private listeners = new Set<(s: SyncSnapshot) => void>();
  private failures = 0; private timer: ReturnType<typeof setTimeout> | null = null; private timerAt = 0; private running: Promise<void> | null = null; private again = false;
  private stopped = true; private inFlight = new Set<string>(); private problems = new Map<string, string>();
  /** #125 review: one logical Started action in flight per account/mutation, so a duplicate submit cannot miss the Server's replay. */
  private startedScheduleInFlight = new Map<string, Promise<StartedScheduleCommand>>();
  private rows = new Map<string, CloudGameRow>(); private roles = new Map<string, { name: string; role: Role; isOwner: boolean }>();
  private roleCheckedAt = -Infinity;
  /** #99: true once a pull has read the team lists in this session; before that the index reads the cached lists. */
  private rowsPulled = false;
  /** Library replays are immutable. Reuse their hashes across refreshes while the replay is in memory. */
  private indexHashes = new WeakMap<GameState, string[]>();
  /** The rows the last game index listed (readable teams only); see `listedRow`. */
  private listedRows: ReadonlyMap<string, CloudGameRow> = new Map();
  private roleRequest: Promise<void> | null = null;
  private localRosterRoles: RosterRoleSnapshot = this.snap.membership;

  constructor(o: EngineOptions) { this.o = o; this.random = o.random ?? Math.random; this.now = o.now ?? Date.now; }
  get ctx(): SyncContext { return this.o.ctx; }
  private assertAccount() { if (this.ctx.gateway.userId !== this.ctx.userId) throw signedOut(); }
  snapshot(): SyncSnapshot { return this.snap; }
  subscribe(fn: (s: SyncSnapshot) => void): () => void { this.listeners.add(fn); fn(this.snap); return () => { this.listeners.delete(fn); }; }
  private emit(patch: Partial<SyncSnapshot>) { this.snap = { ...this.snap, ...patch }; for (const fn of this.listeners) fn(this.snap); }

  start(): void { this.stopped = false; this.nudge(0); }
  stop(): void { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; }
  /** Something changed locally (a play, a roster edit) or the device came back online: sync soon. */
  nudge(delayMs = 300): void {
    if (this.stopped) return;
    if (this.running) this.again = true; // a round in progress may have read the games before this change: run one more
    this.schedule(delayMs);
    void this.refresh({}).catch(() => {}); // show the change as Local Saved now, not after the round
  }
  /** Sets the next wake-up. An earlier wake-up already set is kept, so a round ending (30-second poll) or a retry wait never
   *  postpones the prompt sync a new play asked for. */
  private schedule(ms: number) {
    if (this.stopped) return;
    const at = Date.now() + ms;
    if (this.timer && this.timerAt <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.timerAt = at; this.timer = setTimeout(() => { this.timer = null; void this.syncNow(); }, ms);
  }

  /** One full round (push, then pull). Concurrent calls share the running round and ask for one more. */
  async syncNow(): Promise<void> {
    if (this.running) { this.again = true; return this.running; }
    this.running = (async () => {
      do {
        this.again = false;
        const ran = this.o.exclusive ? await this.o.exclusive(() => this.round()) : (await this.round(), true);
        // Another tab holds the sync lock (or this tab's previous round is still releasing it): try again shortly. The other tab's
        // round covers this device's database too, so nothing waits longer than one short retry.
        if (!ran) { this.schedule(RETRY_MIN_MS + Math.round(this.random() * 1000)); return; }
      } while (this.again && !this.stopped);
    })().finally(() => { this.running = null; });
    return this.running;
  }

  private async round(): Promise<void> {
    this.emit({ phase: 'syncing', message: null });
    try {
      if (this.o.local.adoptLegacyGames) {
        const { owners } = await this.ctx.store.legacyGameRefs();
        const trusted = new Map<string, { userId: string; teamId: string }>();
        for (const [id, owner] of owners) if (owner?.userId === this.ctx.userId) trusted.set(id, owner);
        this.assertAccount();
        if (await this.o.local.adoptLegacyGames(trusted)) this.o.onLocalChange?.('games');
      }
      await this.readRoles();
      await this.readCapabilities();
      const created = await this.pushTeams();
      if (created.length) {
        await this.readRoles();
        await this.readCapabilities();
        for (const teamId of created) if (this.canEditShared(teamId)) await this.o.local.completeTeamCreate?.(teamId);
      }
      await this.pushScheduledStarts();
      await this.pushGames();
      await this.pull();
      await this.retryKeepGameDiscard();
      this.failures = 0;
      await this.refresh({ phase: 'idle', lastSyncAt: new Date(this.now()).toISOString(), nextRetryAt: null, message: null });
      this.schedule(POLL_MS);
    } catch (e) {
      if (isGatewayError(e, 'signed-out')) { await this.refresh({ phase: 'signed-out', nextRetryAt: null, message: 'Your cloud session ended. Sign in again; nothing on this device was lost.' }); return; }
      this.failures++;
      const wait = retryDelay(this.failures, this.random);
      const offline = isGatewayError(e, 'unreachable') || e instanceof OfflineSignal;
      await this.refresh({ phase: 'offline', nextRetryAt: this.now() + wait, message: offline ? `The cloud cannot be reached. Plays stay saved on this device and upload when it is back.${isGatewayError(e, 'unreachable') && e.status ? ` (The cloud answered with HTTP ${e.status}.)` : ''}` : `Sync stopped: ${e instanceof Error ? e.message : String(e)}` });
      this.schedule(wait);
    } finally { this.inFlight.clear(); }
  }

  /** #131 (audit B1): the Server's answer to "may this account create cloud teams?", asked now when this sign-in has none yet.
   *  Null when the cloud cannot be reached (offline): there is no answer to act on. v1.3.3 review: Create team waits at most
   *  `waitMs` for it; a request still open then also gives null (the team keeps its cloud intent and D-107 applies at the next
   *  sync), and its late answer still updates the snapshot. */
  async canCreateTeamsNow(waitMs = CAPABILITY_WAIT_MS): Promise<boolean | null> {
    if (this.snap.canCreateTeams == null) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<void>(resolve => { timer = setTimeout(resolve, waitMs); });
      try { await Promise.race([this.readCapabilities(), deadline]); } finally { clearTimeout(timer); }
    }
    return this.snap.canCreateTeams ?? null;
  }
  // ---- Push ----
  /** v0.9.6: may this account create teams, and what is its League Admin allocation? Any failure keeps the last answer: this must never stop a sync round. */
  private async readCapabilities(): Promise<void> {
    try {
      const status = await this.ctx.gateway.accountStatus();
      this.assertAccount();
      const canCreate = status.league_admin?.active === true;
      const leagueAdmin = status.league_admin ?? null;
      const previous = this.snap.leagueAdmin;
      if (canCreate !== this.snap.canCreateTeams
        || (leagueAdmin?.active ?? null) !== (previous?.active ?? null)
        || (leagueAdmin?.team_quota ?? null) !== (previous?.team_quota ?? null)
        || (leagueAdmin?.owned_count ?? null) !== (previous?.owned_count ?? null)) {
        this.emit({ canCreateTeams: canCreate, leagueAdmin });
      }
    } catch (e) { if (isGatewayError(e, 'signed-out')) throw e; }
  }
  private readRoles(): Promise<void> {
    if (this.roleRequest) return this.roleRequest;
    this.roleRequest = (async () => {
      this.assertAccount();
      const check = await this.ctx.store.beginRosterRoleCheck(this.ctx.userId);
      const teams = await this.ctx.gateway.listTeams();
      this.assertAccount();
      const local = await this.ctx.store.confirmRosterRoles(this.ctx.userId, check, teams.map(t => [t.id, t.role]),
        teams.some(t => canScore(t.role)) ? this.o.signInId : undefined);
      this.assertAccount();
      this.adoptLocalRoles(local);
      // Only a fresh server response grants a role for sync. A newer durable result can restrict an older overlapping response.
      // v0.9.6: ownership is a separate fact from the Captain role; compare the owner id to this account (no owner email is read).
      this.roles = new Map(teams.filter(t => this.localRosterRoles.roles.get(t.id) === t.role)
        .map(t => [t.id, { name: t.name, role: t.role, isOwner: t.owned_by != null && t.owned_by === this.ctx.userId }]));
      this.roleCheckedAt = this.now();
    })().finally(() => { this.roleRequest = null; });
    return this.roleRequest;
  }

  private adoptLocalRoles(snapshot: RosterRoleSnapshot) {
    if (snapshot.version > this.localRosterRoles.version) {
      this.localRosterRoles = snapshot;
      // Cancel stale roster/game views immediately; push/pull may take longer or fail after this membership check.
      this.emit({ membership: snapshot });
    }
  }

  /** Try live membership first; on transport failure the stored role may only stage changes for this account. */
  async verifyRosterEdit(teamId: string): Promise<boolean> {
    return await this.checkRoles() && this.canEditShared(teamId);
  }
  /** True when membership was read live, or the cloud is unreachable and the stored roles were reloaded; false on any other failure. */
  private async checkRoles(): Promise<boolean> {
    try { await this.readRoles(); }
    catch (e) {
      if (!isGatewayError(e, 'unreachable')) return false;
      // Another tab may have confirmed a downgrade since this engine last ran.
      this.adoptLocalRoles(await this.ctx.store.rosterRoles(this.ctx.userId));
    } finally { void this.refresh({}).catch(() => {}); }
    return true;
  }
  canEditShared(teamId: string): boolean {
    return this.ctx.gateway.userId === this.ctx.userId && canEditRoster(this.localRosterRoles.roles.get(teamId));
  }

  /** Keep the existing scoring check; the durable roster role does not grant game authority. */
  async verifyTeamScoring(teamId: string): Promise<boolean> {
    // v0.9.4: scoring needs Scorer or above; roster editing (Co-Captain or Captain) is no longer required for it.
    return await this.checkRoles() && this.ctx.gateway.userId === this.ctx.userId && canScore(this.localRosterRoles.roles.get(teamId))
      && this.now() - this.roleCheckedAt <= POLL_MS && canScore(this.role(teamId));
  }
  /** D-81 (#96): may this account start a NEW game for the team? Online, the role is read live. Offline, after any wait, the last
   *  role the server confirmed in this sign-in session counts (Scorer or above), so a scorer at a field with no signal can start.
   *  The start is provisional: the game is saved on the device, and the server re-checks the role when it links and uploads.
   *  A role the server removed at the last check, a Viewer, or signing out ends it. Scoring an existing game is unchanged. */
  async verifyTeamStart(teamId: string): Promise<boolean> {
    return await this.checkRoles() && canScore(this.startRole(teamId));
  }
  /** D-81: the role a start would use, for showing or hiding Start before Setup (the server decides at link and upload). */
  startRole(teamId: string, observed?: RosterRoleSnapshot | null): Role | null {
    const membership = observed && observed.version >= this.localRosterRoles.version ? observed : this.localRosterRoles;
    if (this.ctx.gateway.userId !== this.ctx.userId || !this.o.signInId || membership.startSignInId !== this.o.signInId) return null;
    return membership.roles.get(teamId) ?? null;
  }

  private async pushTeams(): Promise<string[]> {
    const created: string[] = [];
    const copies = await (this.o.local.teamCopies?.() ?? this.o.local.teams().then(teams => teams.map(team => ({ team, createName: undefined }))));
    for (const { team, createName } of copies) {
      this.assertAccount();
      const synced = await this.ctx.store.getRecords(this.ctx.userId, team.teamId), key = `team:${team.teamId}`;
      if ((!createName && !synced.size) || !(await hasUnsentTeamEdits(this.ctx, team))) {
        if (createName && synced.size && this.canEditShared(team.teamId)) await this.o.local.completeTeamCreate?.(team.teamId);
        continue;
      }
      const role = this.role(team.teamId);
      if (!canEditRoster(role) && !(createName && !synced.size && role === null)) { this.problems.set(key, ROSTER_ROLE); continue; }
      let r: Awaited<ReturnType<typeof pushTeam>>;
      try { r = await pushTeam(this.ctx, team, createName ?? null); }
      catch (e) { if (!isGatewayError(e, 'forbidden')) throw e; this.problems.set(key, ROSTER_ROLE); continue; }
      if (r.kind === 'offline') throw r.reason === 'signed-out' ? signedOut() : new OfflineSignal();
      // D-107 (#144): a team this account started here, never in the cloud, that the Server refuses because the account may not create
      // cloud teams stays on this device as a Device_Team with its games; the person is told once, and nothing is asked.
      if (r.kind === 'refused' && r.code === 'NOT_TEAM_ADMIN' && createName && !synced.size && this.o.local.keepTeamOnDevice
        && !(await this.ctx.store.knownTeamIds()).has(team.teamId)) {
        this.assertAccount();
        // The sync assignments go first (v1.3.3 review): once the team is on this device no assignment to it may remain, or a restart
        // in between would read it as legacy provenance and bind the game to the team again. If the move then fails or the app
        // closes, the games keep their bindings (adopted at the start of every round) and the next round moves them.
        const unassigned = await this.ctx.store.unassignTeam(this.ctx.userId, team.teamId);
        const kept = await this.o.local.keepTeamOnDevice(team.teamId);
        if (kept) {
          for (const id of new Set([...kept, ...unassigned])) this.problems.delete(id);
          this.problems.delete(key);
          continue;
        }
      }
      if (r.kind === 'refused' || r.kind === 'invalid') this.problems.set(key, r.kind === 'refused' ? teamRefusal(r.code, r.detail) : r.message);
      else this.problems.delete(key);
      if (r.kind === 'cloud-saved' && createName) created.push(team.teamId);
    }
    return created;
  }
  private async candidates(): Promise<{ state: GameState; teamId: string; active: boolean }[]> {
    const assigned = await this.ctx.store.assignments(this.ctx.userId);
    for (const [gameId, teamId] of await this.o.local.gameAssignments?.() ?? []) assigned.set(gameId, teamId);
    const acks = new Map((await this.ctx.store.listAcks(this.ctx.userId)).map(a => [a.gameId, a.teamId]));
    const hidden = await this.ctx.store.hiddenGames(this.ctx.userId);
    const active = await this.o.local.activeGame();
    const byId = new Map<string, { state: GameState; active: boolean }>();
    for (const s of await this.o.local.libraryGames()) byId.set(s.config.id, { state: s, active: false });
    if (active) byId.set(active.config.id, { state: active, active: true });
    const out: { state: GameState; teamId: string; active: boolean }[] = [];
    for (const [id, g] of byId) {
      const ackTeam = acks.get(id), assignedTeam = assigned.get(id);
      if (ackTeam && assignedTeam && ackTeam !== assignedTeam) continue;
      const teamId = ackTeam ?? assignedTeam;
      if (teamId && !hidden.has(id)) out.push({ ...g, teamId });
    }
    return out;
  }
  /** v0.9.1 fix 2. "Scoring was taken over" (C4) is recorded when this device wrote while another device was the scorer, and it stops
   *  uploads for that game until the user chooses. If this device is the scorer again and its game already contains the whole cloud
   *  game, and the copy the Conflict kept too, then nothing disagrees any more and nothing would be lost: the Conflict ends and the
   *  waiting plays upload. Anything else (another scorer, a different history, an unreadable copy, an unreachable cloud) keeps it. */
  private async endStaleScoringConflicts() {
    const stale = (await this.ctx.store.listConflicts(this.ctx.userId)).filter(c => c.gameId && c.case === 'C4');
    for (const c of stale) {
      const id = c.gameId!, row = this.rows.get(id);
      if (!row || this.scorerOf(id) !== 'this-device') continue;
      try {
        const mine = await this.localGame(id); if (!mine) continue;
        const copy = importBackup(c.json); if (!copy.ok) continue;
        const { cached } = await downloadGame(this.ctx, row.team_id, id, row);
        if (cached.events.length !== row.version || cached.hashes[cached.hashes.length - 1] !== row.head_hash) continue;
        const own = (rel: { kind: string }) => rel.kind === 'ahead' || rel.kind === 'in-sync';
        if (!own(compareLogs(mine.config, mine.events, cached.hashes)) || !own(compareLogs(mine.config, mine.events, chainHashes(copy.state.config, copy.state.events)))) continue;
        await this.ctx.store.removeConflict(c.id);
      } catch (e) { if (isGatewayError(e, 'signed-out')) throw e; /* anything else: the Conflict stays and the user can still choose */ }
    }
  }
  /** Upgrade v1.2.2 markers before considering any uploads. A cancelled plan may already have
   * disappeared from the team by the time its Setup receipt is read. Never infer a link by name. */
  private async pushScheduledStarts(): Promise<void> {
    const { local } = this.o, store = local.preparedStarts;
    const legacy = [...(local.legacyStarts?.() ?? [])];
    const copies = await (local.teamCopies?.() ?? local.teams().then(teams => teams.map(team => ({ team, createName: undefined }))));
    const creating = new Set(copies.filter(c => c.createName).map(c => c.team.teamId));
    const markers = new Set<string>();
    for (const { team } of copies) for (const plan of team.scheduledGames ?? []) {
      if (!plan.pendingStartGameId) continue;
      markers.add(plan.pendingStartGameId);
      legacy.push({ teamId: team.teamId, gameId: plan.pendingStartGameId, prepared: { planId: plan.id, link: 'pending' } });
    }
    if (!store) {
      if (legacy.length) throw new Error('Cannot verify scheduled starts. Games remain on this device.');
      return;
    }
    const starts = new Map((await store.list()).map(s => [s.gameId, s]));
    const old = new Map<string, BoundStart>();
    for (const entry of legacy) {
      if (starts.has(entry.gameId)) continue;
      const previous = old.get(entry.gameId);
      if (previous && (previous.teamId !== entry.teamId || previous.prepared.planId !== entry.prepared.planId)) {
        previous.prepared = { planId: previous.prepared.planId, link: 'refused', reason: 'AMBIGUOUS' };
      } else if (previous?.prepared.link !== 'refused') old.set(entry.gameId, { ...entry });
    }
    // A signed-in user can also start a device-only plan. A Setup receipt alone must never
    // assign that game to a team or prevent unrelated team uploads.
    const assigned = new Map((old.size ? await this.candidates() : []).map(g => [g.state.config.id, g.teamId]));
    for (const [id, entry] of old) {
      const teamId = assigned.get(id);
      if (!teamId) continue;
      if (teamId !== entry.teamId) {
        entry.teamId = teamId;
        entry.prepared = { planId: entry.prepared.planId, link: 'refused', reason: 'AMBIGUOUS' };
      }
      if (!await store.change(id, entry.teamId, undefined, entry.prepared)) {
        throw new Error('The saved schedule link could not be verified. The game remains on this device.');
      }
      starts.set(id, entry);
    }
    for (const entry of starts.values()) {
      this.assertAccount();
      const { teamId, gameId } = entry;
      let { prepared } = entry;
      const role = this.role(teamId);
      if (role === 'viewer' && (prepared.link === 'pending' || (prepared.link === 'refused' && roleLinkRefusal(prepared.reason) && prepared.reason !== 'SCORING_ACCESS_CHANGED'))) {
        const paused: PreparedStart = { planId: prepared.planId, link: 'refused', reason: 'SCORING_ACCESS_CHANGED' };
        if (await store.change(gameId, teamId, prepared, paused)) await this.projectStart({ gameId, teamId, prepared: paused });
        continue;
      }
      if (prepared.link === 'refused' && prepared.reason === 'SCORING_ACCESS_CHANGED' && canScore(role)) {
        const pending: PreparedStart = { planId: prepared.planId, link: 'pending' };
        if (!await store.change(gameId, teamId, prepared, pending)) continue;
        prepared = pending;
        await this.projectStart({ gameId, teamId, prepared });
      }
      if (prepared.link !== 'pending') {
        if (markers.has(gameId)) await this.projectStart(entry);
        continue;
      }
      if (creating.has(teamId)) continue;
      const game = await this.localGame(gameId);
      if (!game) continue; // inaccessible after removal, or the user removed this copy
      const result = await this.startScheduledGame(teamId, prepared.planId, game.config);
      if (result.kind === 'offline') throw new OfflineSignal();
    }
  }
  /** Team and Setup are projections. A stale roster write cannot clear the binding's upload guard. */
  private async projectStart(entry: BoundStart) {
    const { gameId, teamId, prepared } = entry;
    this.o.local.onPreparedStart?.(entry);
    const started = prepared.link === 'linked' ? gameId : prepared.winnerId;
    await this.updateLocalPlan(teamId, prepared.planId, plan => {
      if (plan.pendingStartGameId && plan.pendingStartGameId !== gameId) return plan;
      if (started) return { ...plan, status: 'started', startedGameId: started, pendingStartGameId: undefined };
      return { ...plan, pendingStartGameId: prepared.link === 'pending' ? gameId : undefined };
    });
  }
  /** Save a plan update in the account-scoped copy used by a signed-in cloud team (falling back to the device store in tests). */
  private async updateLocalPlan(teamId: string, planId: string, update: (plan: ScheduledPlan) => ScheduledPlan): Promise<boolean> {
    const team = (await this.o.local.teams()).find(t => t.teamId === teamId);
    if (!team) return false;
    let found = false;
    const scheduledGames = (team.scheduledGames ?? []).map(p => {
      if (p.id !== planId) return p;
      found = true; return update(p);
    });
    if (!found) return false;
    const next = { ...team, scheduledGames };
    const saved = this.o.local.saveCloudTeam ? await this.o.local.saveCloudTeam(next, team) : (await this.o.local.saveTeam(next), true);
    if (saved) this.o.onLocalChange?.('teams');
    return saved;
  }
  /** A scheduled-start race keeps the local log under its own id and points the Conflict at the cloud game that won the plan. */
  private async recordScheduledConflict(teamId: string, local: GameState, otherGameId?: string): Promise<void> {
    const localId = local.config.id;
    const detail = `Another game was started from the scheduled game: ${otherGameId ?? 'unknown'} · this game ${localId}`;
    const existing = (await this.ctx.store.listConflicts(this.ctx.userId)).find(c => c.case === 'C6' && conflictLocalGameId(c) === localId && c.detail === detail);
    if (existing) return;
    await this.ctx.store.addConflict({
      userId: this.ctx.userId, gameId: otherGameId ?? localId, teamId, case: 'C6',
      createdAt: new Date(this.now()).toISOString(), detail, json: backupJson(local),
    });
  }
  private async pushGames() {
    await this.endStaleScoringConflicts();
    const blocked = new Set((await this.o.local.preparedStarts?.list() ?? []).filter(s => awaitingLink(s.prepared)).map(s => s.gameId));
    const conflicted = new Set<string>();
    for (const c of await this.ctx.store.listConflicts(this.ctx.userId)) {
      if (c.gameId) conflicted.add(c.gameId);
      const localId = conflictLocalGameId(c); if (localId) conflicted.add(localId);
    }
    const creating = new Set((await this.o.local.teamCopies?.() ?? []).filter(c => c.createName).map(c => c.team.teamId));
    const due: { state: GameState; teamId: string }[] = [];
    for (const g of await this.candidates()) {
      const id = g.state.config.id;
      if (creating.has(g.teamId) || blocked.has(id)) continue;
      if (!canScore(this.role(g.teamId))) {   // v0.9.4: game uploads need Scorer or above (was the roster rule)
        this.problems.set(id, PROBLEM.forbidden!);
        continue;
      }
      if (conflicted.has(id)) continue; // a Conflict waits for the user's choice; retrying would only repeat it
      // v0.9.4 (B-106): a Final game the cloud refused waits for a reopening (its row turns active) instead of being re-sent every round.
      if (this.problems.get(id) === PROBLEM.GAME_COMPLETE && this.rows.get(id)?.status === 'complete') continue;
      const ack = await this.ctx.store.getAck(this.ctx.userId, id);
      const u = deriveUnsynced(g.state.config, g.state.events, ack);
      if (u.kind === 'events' && u.events.length === 0 && !ack?.review) continue; // Cloud Saved: no call needed
      due.push(g); this.inFlight.add(id);
    }
    if (due.length) await this.refresh({});
    for (const g of due) {
      const id = g.state.config.id;
      // A concurrent first save can land after the round enumerates pending starts. Neither
      // a stored assignment nor a previous acknowledgement is evidence of a plan link.
      if (awaitingLink(await this.o.local.preparedStarts?.get(id, g.teamId))) { this.inFlight.delete(id); continue; }
      this.assertAccount();
      const r = await this.upload(g.teamId, g.state);
      this.inFlight.delete(id);
      if (r.kind === 'offline') throw r.reason === 'signed-out' ? signedOut() : new OfflineSignal();
      if (r.kind === 'refused') this.problems.set(id, PROBLEM[r.code] ?? `The cloud refused this game (${r.code}).`);
      else if (r.kind === 'cannot-upload') this.problems.set(id, `This game cannot be stored in the cloud: ${r.reason}`);
      else this.problems.delete(id);
    }
  }
  private async upload(teamId: string, state: GameState): Promise<UploadResult> {
    try {
      const recovered = await this.recoverDownloadAck(teamId, state);
      if (recovered) return recovered;
      return await uploadGame(this.ctx, teamId, state);
    } catch (e) {
      if (isGatewayError(e, 'forbidden')) return { kind: 'refused', code: 'NOT_A_MEMBER', detail: PROBLEM.forbidden };
      throw e;
    }
  }

  /** A download and its acknowledgement use separate stores. The cache is written before the
   * local copy, so it can identify a possible interrupted install even after a restart. */
  private async recoverDownloadAck(teamId: string, state: GameState): Promise<UploadResult | null> {
    const { store, userId, gateway } = this.ctx;
    const id = state.config.id;
    const ack = await store.getAck(userId, id);
    if (!ack || ack.teamId !== teamId || ack.review || ack.ackVersion >= state.events.length) return null;
    const cached = await store.getGameCache(userId, id);
    if (!cached || cached.teamId !== teamId || !keepsHistory(state, cached)) return null;

    const localVersion = state.events.length;
    if (cached.hashes[ack.ackVersion] !== ack.ackHash) return null;
    const live = await gateway.gameDisposition(teamId, id);
    // Require a live, matching head. A stale cache must never acknowledge plays lost in a
    // server rollback, plays in a discarded game, or any local tail the team has not accepted.
    if (!live || live.discarded_at || live.version < localVersion) return null;
    const proof = live.version >= cached.hashes.length
      ? (await downloadGame(this.ctx, teamId, id, { version: live.version, head_hash: live.head_hash })).cached
      : cached;
    if (proof.hashes[live.version] !== live.head_hash || proof.hashes[localVersion] !== cached.hashes[localVersion]) return null;
    this.assertAccount();
    // The download proves the plays were accepted. It does not confer scoring authority.
    await store.advanceAck(userId, { ...ack, ackVersion: localVersion, ackHash: proof.hashes[localVersion] });
    return { kind: 'cloud-saved', version: localVersion, head: null };
  }

  // ---- Pull ----
  private async pull() {
    const pulled = await pullTeams(this.ctx);
    const local = new Map((await this.o.local.teams()).map(t => [t.teamId, t]));
    let teamsChanged = false;
    for (const p of pulled) {
      this.assertAccount();
      const mine = local.get(p.team.teamId);
      const synced = await this.ctx.store.getRecords(this.ctx.userId, p.team.teamId);
      // Only this account's scoped copy may be adopted. Old device-wide cloud records are retained, not pushed.
      if (!mine || (synced.size > 0 && !(await hasUnsentTeamEdits(this.ctx, mine)))) {
        if (!mine || JSON.stringify(teamBody(mine)) !== JSON.stringify(teamBody(p.team))) {
          const team = { ...p.team, createdAt: mine?.createdAt ?? p.team.createdAt };
          if (this.o.local.saveCloudTeam) { if (!await this.o.local.saveCloudTeam(team, mine ?? null)) continue; }
          else await this.o.local.saveTeam(team);
          teamsChanged = true;
        }
        await adoptCloudTeam(this.ctx, p.team.teamId, p.records);
      }
    }
    // Games: teammates' games are downloaded, verified, replayed and added to this device's library (Stats shows them as usual).
    const hidden = await this.ctx.store.hiddenGames(this.ctx.userId);
    const library = new Map((await this.o.local.libraryGames()).map(s => [s.config.id, s]));
    const active = await this.o.local.activeGame();
    const fresh: GameState[] = [], provenance = new Map<string, string>();
    let followed = false;
    // Publish the full team list before a single game's download can fail.
    const rows = new Map<string, CloudGameRow>();
    for (const p of pulled) {
      if (!this.roles.has(p.team.teamId)) continue;
      const cache = await this.ctx.store.getTeamCache(this.ctx.userId, p.team.teamId);
      for (const row of cache?.games ?? []) if (row.team_id === p.team.teamId) rows.set(row.id, row);
    }
    this.assertAccount();
    this.rows = rows;
    this.rowsPulled = true;
    // D-105: a Final game of the team counts in its season on every device. When this device does not keep its accepted plays in the
    // library (removed here, or a copy with a different tail), they are fetched into the sync cache only, never the library.
    const seasonOnly: CloudGameRow[] = [];
    for (const row of rows.values()) {
      if (row.discarded_at) continue;
      const have = active?.config.id === row.id ? active : library.get(row.id);
      // A copy with as many plays as the team accepted is the accepted log only when its chain ends at the row's head: another
      // history of the same length is kept as it is here, and the season reads the accepted copy from the cache (#68 review).
      if (hidden.has(row.id) || (have && (have.events.length > row.version || (have.events.length === row.version && !this.endsAtHead(have, row))))) {
        if (row.status === 'complete' && row.version > 0) seasonOnly.push(row);
        if (hidden.has(row.id)) continue;
      }
      // A game with no accepted plays is not downloaded (#93), except where this account held it before a team discard removed it
      // (D-77): its team binding stays, so a restore brings it back here too.
      if (row.version === 0 && (have || !await this.heldBefore(row))) continue;
      if (have && have.events.length >= row.version) continue; // nothing newer (a different history is found when uploading)
      if (active?.config.id === row.id) {
        // The open game is never written underneath, except a clean follower's copy (#98): see followOpen.
        try { if (await this.followOpen(row, active)) followed = true; }
        catch (e) { if (isGatewayError(e, 'unreachable') || isGatewayError(e, 'signed-out')) throw e; this.problems.set(row.id, `This game could not be downloaded: ${e instanceof Error ? e.message : String(e)}`); }
        continue;
      }
      try { fresh.push((await downloadGame(this.ctx, row.team_id, row.id, row)).state); provenance.set(row.id, row.team_id); }
      catch (e) { if (isGatewayError(e, 'unreachable') || isGatewayError(e, 'signed-out')) throw e; this.problems.set(row.id, `This game could not be downloaded: ${e instanceof Error ? e.message : String(e)}`); }
    }
    if (fresh.length) await withDeviceGameDisposition(async () => {
      this.assertAccount();
      const hiddenNow = await this.ctx.store.hiddenGames(this.ctx.userId);
      // D-77: a game discarded for the team while it was downloading (here, by this person) is not added back.
      const visible = fresh.filter(g => !hiddenNow.has(g.config.id) && !this.rows.get(g.config.id)?.discarded_at);
      if (visible.length) await this.o.local.importGames(visible, provenance);
    });
    for (const row of seasonOnly) await this.cacheForSeason(row);
    const removed = await this.applyTeamDiscards();
    if (teamsChanged) this.o.onLocalChange?.('teams');
    if (fresh.length || followed || removed) this.o.onLocalChange?.('games');
  }
  /** #149 (D-111): retry this account's failed Keep my game discards after pull has refreshed roles and game rows. Each original
   *  game has its own record, so resolving one Conflict cannot clear or overwrite another's. Success, an already-discarded original,
   *  or a lost role/capability (including Server FORBIDDEN) clears only that record. Offline, VERSION_CONFLICT and other transient
   *  failures leave it for the next sync. Another account's key is never read. */
  private async retryKeepGameDiscard(): Promise<void> {
    const { store, userId } = this.ctx;
    const retries = await store.listKeepGameRetries(userId);
    for (const retry of retries) {
      this.assertAccount();
      if (!teamCapabilities({ role: this.role(retry.teamId) }).keepMyGame) {
        await store.clearKeepGameRetry(userId, retry.gameId);
        continue;
      }
      const row = this.rows.get(retry.gameId);
      if (row?.discarded_at) {
        await store.clearKeepGameRetry(userId, retry.gameId);
        continue;
      }
      if (!row || row.team_id !== retry.teamId) continue; // not listed yet: a later sync can retry
      try {
        this.assertAccount();
        const result = await this.ctx.gateway.discardGame(retry.gameId, row.version);
        if (result.ok || result.code === 'DISCARDED') {
          await store.clearKeepGameRetry(userId, retry.gameId);
          // The final refresh reads this map, so the UI sees the discard without waiting for another sync.
          this.rows.set(row.id, { ...row, discarded_at: row.discarded_at ?? new Date(this.now()).toISOString() });
        }
        // VERSION_CONFLICT and other transient refusals keep the record for the next sync.
      } catch (e) {
        if (isGatewayError(e, 'forbidden')) {
          // The Server confirms the role is gone; this is not a transient failure.
          await store.clearKeepGameRetry(userId, retry.gameId);
          continue;
        }
        if (isGatewayError(e, 'signed-out')) throw e;
        // Offline and other transient failures leave the record for the next sync.
      }
    }
  }

  /** True when this copy's hash chain at the row's version is the row's head (the same accepted plays). Unprovable copies are false. */
  private endsAtHead(state: GameState, row: CloudGameRow): boolean {
    let local = this.indexHashes.get(state);
    if (!local) {
      try { local = chainHashes(state.config, state.events); } catch { return false; }
      this.indexHashes.set(state, local);
    }
    return local[row.version] === row.head_hash;
  }
  /** D-105: keep the team's accepted log of a Final game in the sync cache (verified like every download), for the season only. */
  private async cacheForSeason(row: CloudGameRow): Promise<void> {
    const c = await this.ctx.store.getGameCache(this.ctx.userId, row.id);
    if (c?.teamId === row.team_id && c.events.length === row.version && c.hashes[row.version] === row.head_hash) return;
    try { await downloadGame(this.ctx, row.team_id, row.id, row); }
    catch (e) { if (isGatewayError(e, 'unreachable') || isGatewayError(e, 'signed-out')) throw e; /* counted again once it verifies */ }
  }
  /** D-77 (#47, WP-3b): once the team list is read, a game the team discarded leaves this device, so it leaves the library, Stats,
   *  Home and team lists. Only this account's copies bound to that team are touched: device-only, unbound and other teams' copies
   *  never are. A clean copy (the team accepted every play of it) is deleted. A copy holding plays the cloud lacks is first kept as a
   *  C7 Conflict (Download my version, Keep my game), then removed, so scoring it stops here. Nothing is deleted without proof: a copy
   *  that cannot be read or checked now waits for the next sync. The open game is closed only by the app (closeDiscardedGame). No
   *  device-removal mark is written, so a Captain's restore brings the game back at the next sync. True when a copy was removed. */
  private async applyTeamDiscards(): Promise<boolean> {
    const { local } = this.o, { userId } = this.ctx;
    if (!local.gameCopy || !local.removeDiscardedCopy) return false;
    const discarded = [...this.rows.values()].filter(r => r.discarded_at);
    if (!discarded.length) return false;
    const uploads = new Map((await this.candidates()).map(g => [g.state.config.id, g.teamId]));
    const bound = await local.gameTeams?.() ?? new Map<string, { teamId: string; kind: 'cloud' | 'device' }>();
    let removed = false;
    for (const row of discarded) {
      const id = row.id, teamId = row.team_id, binding = bound.get(id);
      if ((uploads.get(id) ?? (binding?.kind === 'cloud' ? binding.teamId : undefined)) !== teamId) continue;
      const copy = await local.gameCopy(id).catch(() => null);
      if (!copy?.json || copy.teamId !== teamId) continue;
      const parsed = importBackup(copy.json);
      if (!parsed.ok || parsed.state.config.id !== id) continue;
      const clean = await this.acceptedByTeam(row, parsed.state);
      if (clean === null) continue;
      if (!clean) await this.keepDiscardedPlays(row, parsed.state);
      else await this.endAcceptedDiscardConflicts(row);
      this.assertAccount();
      if (copy.open) {
        if (await local.closeDiscardedGame?.(id, copy.json, { userId, teamId }, !clean)) removed = true;
        continue;
      }
      try { await local.removeDiscardedCopy(id, copy.json, teamId); removed = true; }
      catch { /* the copy changed or was opened meanwhile: the next sync checks it again */ }
    }
    return removed;
  }
  /** D-77: this account held a copy of the game here (its team binding remains) and it is gone now. */
  private async heldBefore(row: CloudGameRow): Promise<boolean> {
    const copy = await this.o.local.gameCopy?.(row.id).catch(() => null);
    return !!copy && !copy.json && copy.teamId === row.team_id;
  }
  /** True when the team accepted every play of this copy (its history is the accepted history or a prefix of it); false when it
   *  holds plays the cloud lacks or a different history; null when that cannot be established now (it is checked again next sync). */
  private async acceptedByTeam(row: CloudGameRow, state: GameState): Promise<boolean | null> {
    let local: string[];
    try { local = chainHashes(state.config, state.events); } catch { return null; }
    const n = state.events.length;
    if (n > row.version) return false;
    if (local[n] === row.head_hash && n === row.version) return true;
    if (local[0] !== row.config_hash) return false;
    const cached = await this.ctx.store.getGameCache(this.ctx.userId, row.id);
    let chain = cached?.teamId === row.team_id && cached.hashes.length === row.version + 1 && cached.hashes[row.version] === row.head_hash ? cached.hashes : null;
    if (!chain) {
      try { chain = (await downloadGame(this.ctx, row.team_id, row.id, row)).cached.hashes; }
      catch (e) { if (isGatewayError(e, 'unreachable') || isGatewayError(e, 'signed-out')) throw e; return null; }
    }
    return chain[row.version] === row.head_hash ? chain[n] === local[n] : null;
  }
  /** A lost upload answer leaves the acknowledgement behind, so the next push meets the discard and records C7 although the team
   *  accepted every play. Once that is proven against the cloud chain, the Conflict has nothing to recover and ends (a Keep my game
   *  would only publish a duplicate). A Conflict holding any play the cloud lacks, or one that cannot be checked, stays. */
  private async endAcceptedDiscardConflicts(row: CloudGameRow): Promise<void> {
    const { store, userId } = this.ctx, id = row.id;
    for (const c of await store.listConflicts(userId)) {
      if (c.case !== 'C7' || c.gameId !== id || conflictLocalGameId(c) !== id) continue;
      const kept = importBackup(c.json);
      if (!kept.ok || await this.acceptedByTeam(row, kept.state) !== true) continue;
      this.assertAccount();
      await store.removeConflict(c.id);
    }
  }
  /** Keep the plays the cloud lacks as a C7 Conflict before the copy leaves this device. A Conflict that already holds every play of
   *  this copy (the upload's own C7 refusal, for example) is reused. */
  private async keepDiscardedPlays(row: CloudGameRow, state: GameState): Promise<void> {
    const { store, userId } = this.ctx, id = row.id;
    for (const c of await store.listConflicts(userId)) {
      if (c.gameId !== id && conflictLocalGameId(c) !== id) continue;
      const kept = historyOfBackup(c.json);
      if (kept && keepsHistory(state, kept)) return;
    }
    this.assertAccount();
    await store.addConflict({ userId, gameId: id, teamId: row.team_id, case: 'C7', createdAt: new Date(this.now()).toISOString(),
      detail: `DISCARDED with ${state.events.length} local plays @${state.events.length}`, json: backupJson(state) });
  }
  /** #98 (audit 2.2 item 5): the open copy follows the team's newer accepted version only when this device does not score it and the
   *  copy has nothing the cloud lacks: no unsent plays, no pending start link, no open Conflict, and the cloud's history contains every
   *  play of it. A scorer's copy, or any copy with a local tail or a Conflict, is never written underneath (unchanged). */
  private async followOpen(row: CloudGameRow, active: GameState): Promise<boolean> {
    const follow = this.o.local.followOpenGame, { store, userId } = this.ctx, id = row.id;
    if (!follow || this.scorerOf(id) === 'this-device') return false;
    if ((await store.listConflicts(userId)).some(c => c.gameId === id || conflictLocalGameId(c) === id)) return false;
    if (awaitingLink(await this.o.local.preparedStarts?.get(id, row.team_id))) return false;
    const mine = (await this.candidates()).find(g => g.state.config.id === id);
    if (mine) {
      // A copy this device uploads (a previous scorer after a handoff): every play must be accepted already.
      if (mine.teamId !== row.team_id) return false;
      const ack = await store.getAck(userId, id);
      const u = ack ? deriveUnsynced(active.config, active.events, ack) : null;
      if (!ack || ack.review || !u || u.kind !== 'events' || u.events.length > 0) return false;
    }
    const { state, cached } = await downloadGame(this.ctx, row.team_id, id, row);
    if (!keepsHistory(active, state) || state.events.length <= active.events.length) return false;
    this.assertAccount();
    if (!await follow(state, { userId, teamId: row.team_id })) return false;
    // The open copy now equals the team's verified history, so its plays are accepted: move the acknowledgement forward (never back)
    // so the next push does not try to send another device's plays as its own.
    if (mine) await store.advanceAck(userId, { gameId: id, teamId: row.team_id, ackVersion: cached.events.length, ackHash: cached.hashes[cached.hashes.length - 1], epoch: row.authority_epoch });
    return true;
  }

  // ---- What the screens show ----
  private refreshSeq = 0;
  async refresh(patch: Partial<SyncSnapshot>): Promise<void> {
    const seq = ++this.refreshSeq;
    this.adoptLocalRoles(await this.ctx.store.rosterRoles(this.ctx.userId));
    const copies = await (this.o.local.teamCopies?.() ?? this.o.local.teams().then(teams => teams.map(team => ({ team, createName: undefined }))));
    const byId = new Map(copies.map(x => [x.team.teamId, x]));
    const knownTeams = copies.some(c => c.createName) ? await this.ctx.store.knownTeamIds() : new Set<string>();
    const canRead = (id: string) => readableTeam(this.localRosterRoles, id, !!byId.get(id)?.createName && !knownTeams.has(id));
    const conflicts = (await this.ctx.store.listConflicts(this.ctx.userId)).filter(c => !c.teamId || canRead(c.teamId));
    const conflictFor = (id: string) => conflicts.find(c => c.gameId === id || conflictLocalGameId(c) === id) ?? null;
    const games: GameSync[] = [];
    const startList = await this.o.local.preparedStarts?.list() ?? [];
    const starts = new Map(startList.map(s => [s.gameId, s.prepared]));
    const uploading = new Map<string, { teamId: string; unsent: number; needsReview: boolean }>();
    for (const g of await this.candidates()) {
      if (!canRead(g.teamId)) continue;
      const id = g.state.config.id, ack = await this.ctx.store.getAck(this.ctx.userId, id), u = deriveUnsynced(g.state.config, g.state.events, ack);
      const prepared = starts.get(id), blocked = awaitingLink(prepared);
      const unsynced = blocked ? g.state.events.length : u.kind === 'events' ? u.events.length : u.kind === 'not-uploaded' ? g.state.events.length : 0;
      const conflict = conflictFor(id), row = this.rows.get(id) ?? null;
      const refused = prepared?.link === 'refused' || prepared?.link === 'conflict';
      uploading.set(id, { teamId: g.teamId, unsent: unsynced, needsReview: refused || !!ack?.review || u.kind === 'mismatch' });
      const scoringAccessLost = this.localRosterRoles.roles.get(g.teamId) === 'viewer'
        && (unsynced > 0 || blocked || u.kind === 'not-uploaded');
      games.push({
        gameId: id, teamId: g.teamId, label: label(g.state), unsynced, localEvents: g.state.events.length, row, conflict, prepared, scoringAccessLost,
        problem: refused ? linkRefusalText(prepared.reason) : this.problems.get(id) ?? null,
        scorer: this.scorerOf(id, !ack),
        status: syncStatus({ localSaveFailed: false, conflict: refused || !!conflict || ack?.review === 'C10', inFlight: !blocked && this.inFlight.has(id), unsynced, uploaded: !blocked && !!ack }),
      });
    }
    // Games in progress elsewhere in the user's teams (for Score this game / Take over scoring), shown from the cloud's game list.
    const listed = new Set(games.map(g => g.gameId)), hidden = await this.ctx.store.hiddenGames(this.ctx.userId);
    for (const row of this.rows.values()) {
      if (!canRead(row.team_id) || listed.has(row.id) || hidden.has(row.id) || !inProgressElsewhere(row)) continue;   // v0.9.4: and not empty
      const teamName = this.roles.get(row.team_id)?.name ?? 'Team';
      games.push({ gameId: row.id, teamId: row.team_id, label: `${teamName} ${row.side === 'home' ? 'vs' : '@'} ${row.opponent ?? ''} · ${row.game_date ?? ''}`, unsynced: 0, localEvents: null, row, conflict: null, problem: this.problems.get(row.id) ?? null, scorer: this.scorerOf(row.id), status: 'cloud-saved' });
    }
    // Refreshes can overlap (a nudge during a round): an older read never replaces a newer one's games; its patch still applies.
    const index = await this.readIndex(canRead, conflicts, uploading, startList, copies.map(c => c.team));
    if (seq !== this.refreshSeq) { if (Object.keys(patch).length) this.emit(patch); return; }
    const teams: TeamSync[] = [];
    for (const teamId of new Set([...this.roles.keys(), ...copies.filter(c => c.createName || this.o.local.teamCopies).map(c => c.team.teamId)])) {
      const copy = byId.get(teamId), role = this.role(teamId), remote = this.roles.get(teamId);
      const pending = copy ? await hasUnsentTeamEdits(this.ctx, copy.team) : false;
      if (!canRead(teamId)) {
        if (pending) teams.push({ teamId, name: 'Team access removed', role: null, accessRemoved: true, problem: 'Your role no longer permits access. Local changes are kept privately and were not uploaded.', status: 'blocked' });
        continue;
      }
      const refused = pending && !copy?.createName && this.localRosterRoles.version > 0 && !canEditRoster(this.localRosterRoles.roles.get(teamId));
      const problem = this.problems.get(`team:${teamId}`) ?? (refused ? ROSTER_ROLE : null);
      const conflict = conflicts.some(c => c.gameId === null && c.teamId === teamId);
      const phase = patch.phase ?? this.snap.phase;
      const membershipUnverified = phase === 'offline' || phase === 'signed-out' || this.now() - this.roleCheckedAt > POLL_MS;
      const status: TeamStatus = conflict ? 'conflict' : problem ? 'blocked'
        : pending || copy?.createName ? (phase === 'offline' ? 'offline' : 'pending')
        : membershipUnverified ? 'unverified' : role ? 'cloud-saved' : 'blocked';
      teams.push({ teamId, name: copy?.team.name ?? remote!.name, role, problem, status, updatedAt: copy?.team.updatedAt, isOwner: remote?.isOwner ?? false });
    }
    if (seq !== this.refreshSeq) { if (Object.keys(patch).length) this.emit(patch); return; }
    this.emit({ ...patch, games, conflicts, index, teams: teams.sort((a, b) => a.name.localeCompare(b.name)) });
  }
  /** #99: gather this account's facts on this device and hand them to the pure selector (src/sync/gameIndex.ts). Reads only. */
  private async readIndex(canRead: (teamId: string) => boolean, conflicts: readonly ConflictCopy[], uploading: ReadonlyMap<string, { teamId: string; unsent: number; needsReview: boolean }>,
    starts: readonly BoundStart[], teams: readonly Team[]): Promise<GameIndex> {
    const { store, userId, gateway } = this.ctx;
    let rows: CloudGameRow[];
    if (this.rowsPulled) rows = [...this.rows.values()];
    else {
      rows = [];
      for (const teamId of this.localRosterRoles.roles.keys()) {
        for (const r of (await store.getTeamCache(userId, teamId))?.games ?? []) if (r.team_id === teamId) rows.push(r);
      }
    }
    rows = rows.filter(r => canRead(r.team_id));
    const byRow = new Map(rows.map(r => [r.id, r]));
    this.listedRows = byRow;
    const bound = await this.o.local.gameTeams?.() ?? new Map<string, { teamId: string; kind: 'cloud' | 'device' }>();
    const active = await this.o.local.activeGame();
    const states = new Map<string, GameState>();
    for (const s of await this.o.local.libraryGames()) states.set(s.config.id, s);
    if (active) states.set(active.config.id, active);
    const local: LocalCopy[] = [];
    for (const [id, s] of states) {
      const up = uploading.get(id), tm = bound.get(id), row = byRow.get(id);
      const team = up ? { teamId: up.teamId, uploads: true }
        : tm?.kind === 'cloud' ? { teamId: tm.teamId, uploads: false }
        : row && tm?.kind !== 'device' ? { teamId: row.team_id, uploads: false } : undefined;
      if (team && !canRead(team.teamId)) continue;
      let unsent = up?.unsent ?? null;
      let needsReview = up?.needsReview ?? false;
      if (team && row?.team_id === team.teamId) {
        const proof = await this.indexHistory(row, s);
        if (proof) {
          unsent = proof.unsent;
          needsReview ||= proof.diverged;
        } else {
          unsent = null;
        }
      }
      local.push({ gameId: id, plays: s.events.length, final: s.view.status === 'complete', open: active?.config.id === id, unsent, needsReview,
        ...(team ? { team } : {}), ...(!team && tm?.kind === 'device' ? { deviceTeamId: tm.teamId } : {}) });
    }
    const conflicted = new Set<string>();
    for (const c of conflicts) { if (c.gameId) conflicted.add(c.gameId); const localId = conflictLocalGameId(c); if (localId) conflicted.add(localId); }
    const plans: { teamId: string; planId: string; gameId: string }[] = [];
    for (const team of teams) for (const p of team.scheduledGames ?? []) {
      if (p.deletedAt) continue;
      const gameId = p.startedGameId ?? p.pendingStartGameId;
      if (gameId) plans.push({ teamId: team.teamId, planId: p.id, gameId });
    }
    for (const s of starts) if (s.prepared.link !== 'detached') plans.push({ teamId: s.teamId, planId: s.prepared.planId, gameId: s.gameId });
    return gameIndex({ rows, local, conflicts: conflicted, plans, device: { userId, deviceId: gateway.deviceId } });
  }
  /** Use only the listed head or a verified cached chain containing that head. A shorter local
   * log and a newer list row alone cannot prove that the histories agree. */
  private async indexHistory(row: CloudGameRow, state: GameState): Promise<{ unsent: number | null; diverged: boolean } | null> {
    const { config, events } = state;
    let local = this.indexHashes.get(state);
    if (!local) {
      try { local = chainHashes(config, events); }
      catch { return null; } // A legacy copy may not have a cloud-compatible encoding.
      this.indexHashes.set(state, local);
    }
    if (local[row.version] === row.head_hash) return { unsent: events.length - row.version, diverged: false };
    if (local[0] !== row.config_hash) return { unsent: events.length, diverged: true };
    const cached = await this.ctx.store.getGameCache(this.ctx.userId, row.id);
    if (cached?.teamId === row.team_id && cached.hashes[row.version] === row.head_hash) {
      let common = 0;
      while (common < Math.min(events.length, row.version) && local[common + 1] === cached.hashes[common + 1]) common++;
      return { unsent: events.length - common, diverged: common < Math.min(events.length, row.version) };
    }
    return local.length > row.version ? { unsent: null, diverged: true } : null;
  }

  /** Who may score a game, as far as this device knows. A game this device created and has not uploaded is its own. */
  scorerOf(gameId: string, neverUploaded = false): Scorer {
    const row = this.rows.get(gameId);
    if (!row) return neverUploaded ? 'this-device' : 'unknown';
    if (!row.scorer_device_id) return 'nobody';
    return row.scorer_device_id === this.ctx.gateway.deviceId && row.scorer_user_id === this.ctx.userId ? 'this-device' : 'other-device';
  }
  /** Sync details for troubleshooting (src/sync/diagnostics.ts). Reads only: no upload, retry, claim or conflict change. Lists the open
   *  game, every game linked to a cloud team for this account, and games in progress on another device, newest first. */
  async diagnostics(meta: { app: string; online: boolean | null; at?: string; limit?: number }): Promise<SyncDiagnostics> {
    const { store, userId, gateway } = this.ctx;
    const acks = new Map((await store.listAcks(userId)).map(a => [a.gameId, a]));
    const assigned = await store.assignments(userId);
    for (const [gameId, teamId] of await this.o.local.gameAssignments?.() ?? []) assigned.set(gameId, teamId);
    const hidden = await store.hiddenGames(userId), conflicts = await store.listConflicts(userId);
    const active = await this.o.local.activeGame();
    const local = new Map<string, GameState>();
    for (const s of await this.o.local.libraryGames()) local.set(s.config.id, s);
    if (active) local.set(active.config.id, active);
    const cloudOf = (row: CloudGameRow | undefined): GameFacts['cloud'] => row ? {
      version: row.version, final: row.status === 'complete', epoch: row.authority_epoch, scorer: this.scorerOf(row.id),
      scorerAccount: row.scorer_user_id ? (row.scorer_user_id === userId ? 'this account' : 'another account') : null,
      scorerDevice: row.scorer_device_id ? shortId(row.scorer_device_id) : null, discarded: !!row.discarded_at,
    } : null;
    const games: (GameFacts & { sortKey: string })[] = [];
    for (const [id, s] of local) {
      const ack = acks.get(id) ?? null, row = this.rows.get(id), open = active?.config.id === id;
      const link: GameLink = ack || assigned.has(id) ? 'uploads' : row ? 'downloaded' : 'device-only';
      if (!open && link === 'device-only') continue;
      const teamId = ack?.teamId ?? assigned.get(id) ?? row?.team_id ?? null;
      const u = link === 'uploads' ? deriveUnsynced(s.config, s.events, ack) : null;
      const unsynced = !u ? 0 : u.kind === 'events' ? u.events.length : u.kind === 'not-uploaded' ? s.events.length : 0;
      games.push({
        gameId: id, label: label(s), teamId, open, link, localPlays: s.events.length, localFinal: s.view.status === 'complete', unsynced,
        ack: ack ? { version: ack.ackVersion, epoch: ack.epoch, ...(ack.review ? { review: ack.review } : {}) } : null,
        cloud: cloudOf(row), role: teamId ? this.role(teamId) : null,
        conflicts: conflicts.filter(c => c.gameId === id || conflictLocalGameId(c) === id).map(c => ({ case: c.case, detail: c.detail ?? '', createdAt: c.createdAt })),
        problem: this.problems.get(id) ?? null, hidden: hidden.has(id), uploading: this.inFlight.has(id),
        sortKey: `${open ? '1' : '0'}${row?.updated_at ?? s.config.date ?? ''}`,
      });
    }
    for (const row of this.rows.values()) {
      if (local.has(row.id) || hidden.has(row.id) || !inProgressElsewhere(row)) continue;
      const teamName = this.roles.get(row.team_id)?.name ?? 'Team';
      games.push({
        gameId: row.id, label: `${teamName} ${row.side === 'home' ? 'vs' : '@'} ${row.opponent ?? ''} · ${row.game_date ?? ''}`, teamId: row.team_id, open: false,
        link: 'cloud-only', localPlays: null, localFinal: null, unsynced: 0, ack: null, cloud: cloudOf(row), role: this.role(row.team_id), conflicts: [],
        problem: this.problems.get(row.id) ?? null, hidden: false, uploading: false, sortKey: `0${row.updated_at}`,
      });
    }
    games.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
    const limit = meta.limit ?? 12, shown = games.slice(0, limit).map(({ sortKey: _k, ...g }) => g);
    const snap = this.snap;
    return {
      at: meta.at ?? new Date(this.now()).toISOString(), app: meta.app, online: meta.online,
      device: shortId(gateway.deviceId), account: shortId(userId), phase: snap.phase, message: snap.message,
      lastSyncAt: snap.lastSyncAt, nextRetryAt: snap.nextRetryAt === null ? null : new Date(snap.nextRetryAt).toISOString(),
      teams: snap.teams.map(t => ({ teamId: t.teamId, name: t.name, role: t.role, status: t.status, problem: t.problem })),
      games: shown, omitted: games.length - shown.length,
    };
  }
  /** This device's own copy of a game (the open game or a library copy). */
  async localGame(gameId: string): Promise<GameState | null> {
    const active = await this.o.local.activeGame();
    return active?.config.id === gameId ? active : (await this.o.local.libraryGames()).find(g => g.config.id === gameId) ?? null;
  }
  /** A Viewer can download their saved game while their team membership still permits reading it. */
  async unsyncedGameFile(gameId: string, teamId: string): Promise<string | null> {
    const { store, userId, gateway } = this.ctx;
    const readable = async () => (await store.rosterRoles(userId)).roles.has(teamId) && gateway.userId === userId;
    if (!await readable()) return null;
    const copy = (await this.candidates()).find(g => g.teamId === teamId && g.state.config.id === gameId);
    return copy && await readable() ? backupJson(copy.state) : null;
  }
  role(teamId: string): Role | null { return this.roles.get(teamId)?.role ?? null; }
  /** v0.9.6: true only for the team's accountable Owner (also its Captain). */
  isOwner(teamId: string): boolean { return this.roles.get(teamId)?.isOwner === true; }
  gameRow(gameId: string): CloudGameRow | null { return this.rows.get(gameId) ?? null; }
  /** The team record's row the game index lists for this game: the last pull, or the cached team record before one (offline after a
   *  restart). Only rows of teams this account reads. For a listed game's date and opponent (#82, #68 review). Reads only. */
  listedRow(gameId: string): CloudGameRow | null { return this.listedRows.get(gameId) ?? null; }
  /** D-105: the team's accepted copy of each Final game, from the sync cache (no network, so it works offline). A game is returned only
   *  when the cache holds exactly `version` plays of a team this account still reads and they replay to a Final game. Reads only. */
  async seasonStates(want: readonly { gameId: string; version: number }[]): Promise<Map<string, GameState>> {
    const out = new Map<string, GameState>();
    for (const { gameId, version } of want) {
      const c = await this.ctx.store.getGameCache(this.ctx.userId, gameId);
      if (!c || c.events.length !== version || !this.localRosterRoles.roles.has(c.teamId)) continue;
      const r = replay(c.config, c.events);
      if (r.ok && r.state.view.status === 'complete') out.set(gameId, r.state);
    }
    return out;
  }
  /** #122 (D-87 (3)): when this device last read the team's record from the cloud (its cached team), for the offline season label.
   *  Reads only; null when the team is not cached for this account. */
  async teamFetchedAt(teamId: string): Promise<string | null> {
    return (await this.ctx.store.getTeamCache(this.ctx.userId, teamId))?.fetchedAt ?? null;
  }

  // ---- Commands (each is an explicit user action) ----
  /** "Playing for" a cloud team: the new game belongs to that team and uploads from now on. */
  async assign(gameId: string, teamId: string): Promise<void> { await this.ctx.store.assignGame(this.ctx.userId, gameId, teamId); this.nudge(0); }
  /** True when this user has the team in the cloud, known from this device's own records (works offline, before any sync). */
  async isCloudTeam(teamId: string): Promise<boolean> {
    if (this.roles.has(teamId) || (await this.o.local.teamCopies?.())?.some(c => c.team.teamId === teamId)) return true;
    if ((await this.ctx.store.getRecords(this.ctx.userId, teamId)).size > 0) return true;
    return !!(await this.ctx.store.getTeamCache(this.ctx.userId, teamId));
  }
  /** "Playing for" a team: a game for a cloud team belongs to it and uploads (also when it was started offline). */
  async assignIfCloud(gameId: string, teamId: string): Promise<boolean> {
    if (!teamId || !(await this.isCloudTeam(teamId))) return false;
    if (this.role(teamId) === 'viewer') return false;
    await this.assign(gameId, teamId); return true;
  }
  /** Puts a team that is only on this device into the cloud, with this user as its owner. */
  async shareTeam(team: Team): Promise<string | null> {
    this.assertAccount();
    if (this.o.local.beginTeamShare) {
      if (!await this.o.local.beginTeamShare(team)) return 'This is no longer a local-only team, or its saved copy changed. Nothing was sent.';
      this.o.onLocalChange?.('teams');
      await this.syncNow();
      const sync = this.snap.teams.find(t => t.teamId === team.teamId);
      return sync?.status === 'cloud-saved' ? null : sync?.problem ?? 'Saved on this device. The team is waiting to upload.';
    }
    const r = await pushTeam(this.ctx, team);
    this.nudge(0);
    if (r.kind === 'cloud-saved') return null;
    if (r.kind === 'offline') return r.reason === 'signed-out' ? 'Sign in again first.' : 'The cloud cannot be reached. Try again when you are online.';
    if (r.kind === 'conflict') return 'A team with this id is already in the cloud and differs. Nothing was overwritten.';
    return r.kind === 'refused' ? teamRefusal(r.code, r.detail) : r.message;
  }
  /** Hand off scoring: only when every play is Cloud Saved, so the next scorer starts from the complete game. */
  async release(gameId: string): Promise<string | null> {
    const ack = await this.ctx.store.getAck(this.ctx.userId, gameId);
    if (!ack) return 'This game is not in the cloud yet.';
    const g = (await this.candidates()).find(x => x.state.config.id === gameId);
    const u = g ? deriveUnsynced(g.state.config, g.state.events, ack) : null;
    if (!u || u.kind !== 'events' || u.events.length > 0 || ack.review) return 'Some plays are not in the cloud yet. Sync first, then hand off scoring.';
    const r = await this.ctx.gateway.releaseScoring(gameId, ack.epoch, ack.ackVersion);
    await this.syncNow();
    return r.ok ? null : r.code === 'VERSION_CONFLICT' ? 'Some plays are not in the cloud yet. Sync first.' : `Scoring was not handed off (${r.code}).`;
  }
  /** v0.9.1: what this browser holds for a game, so the screen can say what a replacement would remove (read-only). */
  async gameCopy(gameId: string): Promise<{ json: string; events: number; open: boolean; teamId?: string } | null> { return (await this.o.local.gameCopy?.(gameId)) ?? null; }
  /** Score this game here (it was handed off) or take over scoring (owner, or the same user's other device). Returns the
   *  game as the cloud has it, to open for scoring, or a reason. */
  async becomeScorer(gameId: string, mode: 'claim' | 'take-over', options: { replaceForeignCopy?: boolean; /** the copy the person confirmed and downloaded: a copy that changed since is kept */ expectedJson?: string } = {}): Promise<{ state: GameState; source: GameTeamBinding; c10: boolean } | { reason: string; foreignCopy?: true }> {
    const row = this.rows.get(gameId);
    if (!row || !this.roles.has(row.team_id)) return { reason: 'Sync first: this game is not available to this account.' };
    if (this.o.local.canOpenGame && !await this.o.local.canOpenGame(gameId, row.team_id)) {
      const reason = 'This browser holds a separate copy of this game that is not linked to this account, so scoring was not moved.';
      if (!options.replaceForeignCopy) return { reason, foreignCopy: true };
      if (this.snap.phase === 'offline' || this.snap.phase === 'signed-out') return { reason: 'The cloud cannot be reached right now, so nothing was replaced. Try again when it is back.' };
      // v0.9.1: only on the person's explicit choice, after the screen downloaded the copy. The copy is archived before it is removed.
      const copy = await this.o.local.gameCopy?.(gameId);
      if (!copy || !this.o.local.replaceGameCopy) return { reason };
      if (copy.teamId && copy.teamId !== row.team_id) return { reason: 'This browser holds a copy of this game that belongs to another team. Nothing was replaced.' };
      const failed = await this.o.local.replaceGameCopy(gameId, options.expectedJson ?? copy.json);
      if (failed) return { reason: failed };
      if (!await this.o.local.canOpenGame(gameId, row.team_id)) return { reason };
    }
    let r: Awaited<ReturnType<typeof becomeScorer>>;
    try { r = await becomeScorer(this.ctx, row.team_id, gameId, mode, row.authority_epoch); }
    catch (e) { return { reason: commandFailure(e) }; }
    if (!r.ok) return { reason: r.code === 'AUTHORITY_CHANGED' || r.code === 'AUTHORITY_HELD' ? 'Someone else changed who scores this game. Sync and try again.' : r.code === 'GAME_COMPLETE' ? 'This game is Final. A Captain or Co-Captain can reopen it in Game info first.' : `Not allowed (${r.code}).` };
    await this.ctx.store.assignGame(this.ctx.userId, gameId, row.team_id);
    const { state: cloud, cached } = await downloadGame(this.ctx, row.team_id, gameId, r.head);
    // This device's own copy may hold plays the cloud does not have (scored here offline). They are never dropped: if the cloud is
    // still a prefix of them they are simply uploaded next; if the cloud moved on differently, they are kept as a conflict copy.
    const mine = await this.localGame(gameId);
    let state = cloud;
    if (mine) {
      const rel = compareLogs(mine.config, mine.events, cached.hashes);
      if (rel.kind === 'ahead' || rel.kind === 'in-sync') state = mine;
      else if (rel.kind === 'diverged') {
        const detail = `TAKE_OVER with ${mine.events.length} local plays @${mine.events.length}`;
        if (!(await this.ctx.store.listConflicts(this.ctx.userId)).some(c => c.gameId === gameId && c.detail === detail)) await this.ctx.store.addConflict({ userId: this.ctx.userId, gameId, teamId: row.team_id, case: 'C4', createdAt: new Date(this.now()).toISOString(), detail, json: backupJson(mine) });
      }
    }
    this.assertAccount();
    this.rows.set(gameId, { ...row, scorer_device_id: r.head.scorer_device_id, scorer_user_id: r.head.scorer_user_id, authority_epoch: r.head.authority_epoch, version: r.head.version, head_hash: r.head.head_hash });
    await this.refresh({});
    return { state, source: { userId: this.ctx.userId, teamId: row.team_id, upload: true }, c10: r.conflict === 'C10' };
  }
  /** #94: the same operation handles first sync, reconnect and explicit retry. Only a confirmed
   * link can unblock ordinary upload. A lost response repeats the idempotent plan/game pair. */
  async startScheduledGame(teamId: string, planId: string, config: GameConfig): Promise<{ kind: 'cloud-saved' } | { kind: 'offline' } | { kind: 'conflict'; startedGameId?: string } | { kind: 'refused'; code: string }> {
    const store = this.o.local.preparedStarts, gameId = config.id;
    if (!store) throw new Error('Cannot save the scheduled start.');
    let pending = await store.get(gameId, teamId);
    if (!pending) {
      pending = { planId, link: 'pending' };
      if (!await store.change(gameId, teamId, undefined, pending)) throw new Error('The game changed. Sync again.');
    }
    if (pending.planId !== planId || pending.link !== 'pending') throw new Error('This start is no longer pending.');
    this.assertAccount();
    let next: PreparedStart;
    try {
      const result = await this.ctx.gateway.startScheduledGame(teamId, planId, this.ctx.gateway.deviceId, config);
      if (result.ok) {
        if (result.plan_id !== planId || result.config_hash !== configHash(config)) throw new Error('The team’s scheduled start could not be verified.');
        next = { planId, link: 'linked' };
      } else if ((result.code === 'PLAN_ALREADY_STARTED' || result.code === 'ALREADY_STARTED') && 'started_game_id' in result && result.started_game_id) {
        next = { planId, link: 'conflict', winnerId: result.started_game_id, reason: 'PLAN_ALREADY_STARTED' };
      } else next = { planId, link: 'refused', reason: result.code };
    } catch (e) {
      if (isGatewayError(e, 'unreachable')) {
        if ((await store.get(gameId, teamId))?.link === 'pending') await this.projectStart({ gameId, teamId, prepared: pending });
        return { kind: 'offline' };
      }
      if (!isGatewayError(e, 'forbidden') && !isGatewayError(e, 'invalid')) throw e;
      next = { planId, link: 'refused', reason: isGatewayError(e, 'forbidden') ? 'FORBIDDEN' : 'INVALID' };
    }
    this.assertAccount();
    if (next.link === 'conflict') {
      // The scorer can keep recording while the network request is outstanding.
      const mine = await this.localGame(gameId);
      if (!mine) throw new Error('The scheduled game is no longer available.');
      await this.recordScheduledConflict(teamId, mine, next.winnerId);
    }
    if (await store.change(gameId, teamId, pending, next)) {
      await this.projectStart({ gameId, teamId, prepared: next });
    } else {
      const current = await store.get(gameId, teamId);
      if (current?.planId !== planId || current.link !== next.link || current.winnerId !== next.winnerId || current.reason !== next.reason) {
        throw new Error('This scheduled start changed on the device. Sync again to check its link.');
      }
    }
    if (next.link === 'linked') return { kind: 'cloud-saved' };
    if (next.link === 'conflict') return { kind: 'conflict', startedGameId: next.winnerId };
    return { kind: 'refused', code: next.reason! };
  }
  /** A refusal is stable until the scorer chooses repair. Never detach a request that may
   * already have succeeded, or resolve a race behind the existing Conflict choices. */
  async resolvePreparedStart(gameId: string, action: 'retry' | 'unscheduled'): Promise<string | null> {
    const store = this.o.local.preparedStarts;
    const found = (await store?.list())?.find(s => s.gameId === gameId);
    if (!store || !found || found.prepared.link !== 'refused' || !await this.localGame(gameId)) return 'This start is no longer available for repair.';
    const { teamId, prepared } = found;
    if (action === 'retry' && prepared.reason === 'AMBIGUOUS') return linkRefusalText(prepared.reason);
    if (action === 'unscheduled' && roleLinkRefusal(prepared.reason)) return 'Retry the scheduled link when scoring access returns.';
    if (!await this.verifyTeamScoring(teamId)) return 'Connect to confirm your scoring access before sharing this game.';
    const next: PreparedStart = { planId: prepared.planId, link: action === 'retry' ? 'pending' : 'detached' };
    if (!await store.change(gameId, teamId, prepared, next)) return 'This start changed. Check the game and try again.';
    await this.projectStart({ gameId, teamId, prepared: next });
    await this.refresh({});
    this.nudge(0);
    return null;
  }
  /** #125 (D-110): the Started card's audited action. The expected row version comes only from this account's sync records:
   *  a row the Server has not confirmed is never guessed. Offline and Server refusals keep the existing plain reasons.
   *  Callers pass the stable ID of this logical action; it is scoped to the confirmed row generation so a retained ID cannot
   *  replay an earlier action after sync has advanced the scheduled row. A caller that omits it gets a deterministic ID. */
  async manageStartedSchedule(
    teamId: string, planId: string,
    operation: StartedScheduleOperation, newGameId?: string | null, mutationId?: string,
  ): Promise<StartedScheduleCommand> {
    this.assertAccount();
    const expectedRowVersion = (await this.ctx.store.getRecords(this.ctx.userId, teamId)).get(`plan:${planId}`)?.rowVersion;
    if (expectedRowVersion === undefined) return { ok: false, reason: 'Sync first: this scheduled game is not available yet.' };
    const actionId = mutationId ?? stableMutationId(
      this.ctx.userId, 'manage_started_scheduled_game', teamId, planId, operation, newGameId ?? '',
    );
    const retryMutationId = stableMutationId(
      this.ctx.userId, 'manage_started_scheduled_game_row', actionId, expectedRowVersion,
    );
    return this.manageStartedScheduledGame(teamId, planId, expectedRowVersion, operation, newGameId, retryMutationId);
  }
  /** #125 (D-110): remove or repoint a started scheduled game through the audited Server action. The Server decides; this maps its
   *  answer for the Started card. Offline is never queued: the mutation id makes an online retry of the same action safe.
   *  #125 review: a duplicate submit while the first request is in flight shares its promise. The Server's replay row is only
   *  visible after the first commits, so letting both callers reach it can make the second read the new row version and report a
   *  false conflict. */
  async manageStartedScheduledGame(
    teamId: string, planId: string, expectedRowVersion: number,
    operation: StartedScheduleOperation, newGameId?: string | null, mutationId?: string,
  ): Promise<StartedScheduleCommand> {
    this.assertAccount();
    const id = mutationId ?? stableMutationId(
      this.ctx.userId, 'manage_started_scheduled_game', teamId, planId, operation, newGameId ?? '',
    );
    const key = `${this.ctx.userId}|${id}`;
    const existing = this.startedScheduleInFlight.get(key);
    if (existing) return existing;
    const pending = this.sendStartedSchedule(teamId, planId, expectedRowVersion, operation, newGameId, mutationId);
    this.startedScheduleInFlight.set(key, pending);
    try { return await pending; }
    finally {
      if (this.startedScheduleInFlight.get(key) === pending) this.startedScheduleInFlight.delete(key);
    }
  }
  private async sendStartedSchedule(
    teamId: string, planId: string, expectedRowVersion: number,
    operation: StartedScheduleOperation, newGameId?: string | null, mutationId?: string,
  ): Promise<StartedScheduleCommand> {
    try {
      const r = await this.ctx.gateway.manageStartedScheduledGame(teamId, planId, expectedRowVersion, operation, newGameId ?? null, mutationId);
      if (!r.ok) {
        if (r.code === 'ROW_VERSION_CONFLICT') this.nudge(0);
        return { ok: false, code: r.code, reason: STARTED_SCHEDULE_REFUSAL[r.code] ?? `Not changed (${r.code}).` };
      }
      // The cloud has the new row; refresh so every entry point reads the same Started card. A read failure after the write is
      // not a failure of the action: the next sync reads it.
      await this.refresh({}).catch(() => {});
      this.nudge(0);
      return {
        ok: true, planId: r.plan_id, rowVersion: r.row_version, status: r.status,
        startedGameId: r.started_game_id, deletedAt: r.deleted_at,
      };
    } catch (e) {
      if (isGatewayError(e, 'unreachable')) return { ok: false, reason: STARTED_SCHEDULE_OFFLINE };
      return { ok: false, reason: commandFailure(e) };
    }
  }
  /** C10: re-send this device's plays after the cloud was restored to an earlier point (owner or holder; explicit). */
  async resend(gameId: string, state: GameState): Promise<string | null> {
    let row = this.rows.get(gameId);
    if (!row) return 'Sync first.';
    if (awaitingLink(await this.o.local.preparedStarts?.get(gameId, row.team_id))) return 'Resolve the scheduled start before sending plays.';
    if (this.scorerOf(gameId) !== 'this-device') {
      const t = await this.ctx.gateway.takeOverScoring(gameId, row.authority_epoch);
      if (!t.ok) return `Scoring could not be taken over (${t.code}).`;
      row = { ...row, authority_epoch: t.authority_epoch, scorer_device_id: t.scorer_device_id, scorer_user_id: t.scorer_user_id, version: t.version, head_hash: t.head_hash };
      this.rows.set(gameId, row);
    }
    const r = await resendAfterRollback(this.ctx, row.team_id, state, row);
    await this.syncNow();
    return r.kind === 'cloud-saved' ? null : r.kind === 'offline' ? 'The cloud cannot be reached.' : r.kind === 'conflict' ? 'The cloud copy is not a part of this device\'s game. Nothing was sent.' : r.kind === 'behind' ? 'The cloud already has more plays than this device.' : 'Nothing was sent.';
  }
  private async conflictGameVersion(conflictId: string) {
    const { store, userId } = this.ctx;
    const conflict = await store.getConflict(userId, conflictId);
    if (!conflict?.gameId || !conflict.teamId || !(await store.rosterRoles(userId)).roles.has(conflict.teamId)) return null;
    this.assertAccount();
    const localId = conflictLocalGameId(conflict) ?? conflict.gameId;
    const current = await this.localGame(localId);
    if (!(await store.rosterRoles(userId)).roles.has(conflict.teamId)) return null;
    this.assertAccount();
    return { gameId: conflict.gameId, teamId: conflict.teamId, localId, json: conflictVersionJson(conflict.json, current ? backupJson(current) : undefined) };
  }
  async conflictGameFile(conflictId: string): Promise<string | null> {
    return (await this.conflictGameVersion(conflictId))?.json ?? null;
  }
  /** Check every local copy about to be replaced or removed against the histories that will still be recoverable. */
  private async recoveryCopies(localId: string, gameId: string, teamId: string, mine: GameState, cloud: GameState): Promise<Map<string, string> | null> {
    const copies = new Map<string, string>();
    for (const id of new Set([localId, gameId])) {
      if (this.o.local.canOpenGame && !await this.o.local.canOpenGame(id, teamId)) return null;
      const copy = await this.o.local.gameCopy?.(id);
      const working = copy?.json ? importBackup(copy.json) : null;
      if (working && !working.ok) return null;
      const state = working?.state ?? await this.localGame(id);
      if (state && !keepsHistory(state, mine) && !keepsHistory(state, cloud)) return null;
      copies.set(id, copy?.json ?? (state ? backupJson(state) : ''));
    }
    this.assertAccount();
    return copies;
  }
  /** Install the team copy after checking that the downloaded local version still belongs to this exact conflict. */
  async useCloudCopy(conflictId: string, downloadedJson: string, isActive: boolean, writeActive?: (state: GameState, source: GameTeamBinding) => Promise<boolean>): Promise<GameState | string> {
    const version = await this.conflictGameVersion(conflictId);
    if (!version || version.json !== downloadedJson) return 'This conflict changed. Check the current version and try again.';
    const { gameId, teamId, localId } = version, row = this.rows.get(gameId);
    if (!row || row.team_id !== teamId) return 'Sync first: the cloud copy is not available to this account.';
    // D-77: a game discarded for the team has no team copy to install; Download my version and Keep my game stay available.
    if (row.discarded_at) return 'This game was discarded for the team, so there is no team copy to use. Your version was kept: download it, or keep it as a new game.';
    const mine = importBackup(downloadedJson);
    if (!mine.ok) return 'The saved version could not be verified. The conflict was kept.';
    const { state, cached } = await downloadGame(this.ctx, teamId, gameId, row);
    const copies = await this.recoveryCopies(localId, gameId, teamId, mine.state, state);
    if (!copies) return 'This device has a different version with plays that were not downloaded. Its game and conflict were kept.';
    const source = { userId: this.ctx.userId, teamId: row.team_id, upload: false };
    this.assertAccount();
    const active = await this.o.local.activeGame();
    const makeActive = isActive || active?.config.id === gameId || active?.config.id === localId;
    if (makeActive) { if (!writeActive || !(await writeActive(state, source))) return 'The open game was not replaced. Nothing changed.'; }
    else { await this.o.local.replaceGame(state, source, copies.get(gameId)); this.o.onLocalChange?.('games'); }
    this.assertAccount();
    if (localId !== gameId) {
      try { await this.o.local.removeLibraryGame?.(localId, copies.get(localId)!, teamId); }
      catch { return 'The cloud game is on this device. The earlier copy could not be removed, so the conflict stays.'; }
      await this.ctx.store.removeAck(this.ctx.userId, localId);
    }
    await this.ctx.store.advanceAck(this.ctx.userId, { gameId, teamId, ackVersion: cached.events.length,
      ackHash: cached.hashes[cached.hashes.length - 1], epoch: row.authority_epoch }, true);
    await this.ctx.store.removeConflict(conflictId);
    await this.refresh({});
    return state;
  }
  /** v0.9.5 (JF-1): the cloud's version as a backup file, before "Keep my game" changes anything. */
  async cloudGameFile(gameId: string): Promise<string | null> {
    const row = this.rows.get(gameId);
    if (!row || !(await this.ctx.store.rosterRoles(this.ctx.userId)).roles.has(row.team_id)) return null;
    try {
      this.assertAccount();
      const { state } = await downloadGame(this.ctx, row.team_id, gameId, row);
      if (!(await this.ctx.store.rosterRoles(this.ctx.userId)).roles.has(row.team_id)) return null;
      this.assertAccount();
      return backupJson(state);
    }
    catch { return null; }
  }
  /** v0.9.5 (JF-1 option A): keep this device's log as a NEW cloud game, then remove the old local identity. The old cloud log is
   *  never edited. #149 (D-111): only a Captain (role `owner`) or Co-Captain may keep it; a Scorer's version stays on this device
   *  and remains downloadable. Both versions were downloaded by the screen. */
  async keepMyGame(conflictId: string, downloadedJson: string, cloudJson: string, isActive: boolean, writeActive?: (state: GameState, source: GameTeamBinding) => Promise<boolean>): Promise<{ state: GameState; message: string } | string> {
    const version = await this.conflictGameVersion(conflictId);
    if (!version || version.json !== downloadedJson) return 'This conflict changed. Download the current version and try again.';
    const { gameId, teamId, localId } = version;
    // #149 (D-111): this is an app rule, not a Server permission boundary. Refuse before any upload, Conflict change or discard.
    if (!teamCapabilities({ role: this.role(teamId) }).keepMyGame) return KEEP_MY_GAME_SCORER_MESSAGE;
    const row = this.rows.get(gameId);
    if (!row || row.team_id !== teamId) return 'Sync first: the cloud game is not available to this account.';
    const mine = importBackup(downloadedJson), cloud = importBackup(cloudJson);
    if (!mine.ok || !cloud.ok || cloud.state.config.id !== gameId) return 'The downloaded versions could not be verified. The conflict was kept.';
    // #89: compare the downloaded cloud version with the live head. The last sync's row can be behind a device still scoring.
    let live: Awaited<ReturnType<CloudGateway['gameDisposition']>>;
    try { live = await this.ctx.gateway.gameDisposition(teamId, gameId); }
    catch (e) { if (isGatewayError(e, 'unreachable')) return 'The cloud cannot be reached, so nothing was changed. Try again when it is back.'; throw e; }
    if (!live) return 'Sync first: the cloud game is not available to this account.';
    const cloudHashes = chainHashes(cloud.state.config, cloud.state.events);
    if (cloud.state.events.length !== live.version || cloudHashes.at(-1) !== live.head_hash) return 'The cloud game changed. Sync and download both versions again.';
    if (!await this.recoveryCopies(localId, gameId, teamId, mine.state, cloud.state)) return 'A copy on this device could not be verified against the downloaded versions. Its game and conflict were kept.';
    // Retries reuse the ID for this conflict. Separate conflicts for the same game keep separate histories.
    const newGameId = `kept-${sha256Hex(`keep-my-game:${conflictId}`).slice(0, 32)}`;
    const replayed = replay({ ...mine.state.config, id: newGameId }, mine.state.events);
    if (!replayed.ok) return `This game cannot be kept as a new game: ${replayed.error.message}`;
    const state = replayed.state;
    const source = { userId: this.ctx.userId, teamId: row.team_id, upload: true };
    const uploaded = await uploadGame(this.ctx, row.team_id, state);
    if (uploaded.kind !== 'cloud-saved') {
      return uploaded.kind === 'offline' ? 'The cloud cannot be reached, so nothing was changed. Try again when it is back.'
        : uploaded.kind === 'conflict' ? 'The new game could not be uploaded without a conflict. Nothing was changed.'
        : `The new game was not uploaded (${'reason' in uploaded ? uploaded.reason : 'code' in uploaded ? uploaded.code : 'the cloud is ahead'}). Nothing was changed.`;
    }
    const head = (await this.ctx.gateway.listGames(teamId)).find(game => game.id === newGameId);
    if (!head || head.discarded_at || head.version !== state.events.length
      || head.head_hash !== chainHashes(state.config, state.events).at(-1)) {
      return 'The new cloud game could not be verified against the download. The conflict and earlier game were kept.';
    }
    const copies = await this.recoveryCopies(localId, gameId, teamId, mine.state, cloud.state);
    if (!copies || !await this.ctx.store.getConflict(this.ctx.userId, conflictId)) {
      return 'The new game was published, but the copies on this device changed. Review them before continuing.';
    }
    this.assertAccount();
    const active = await this.o.local.activeGame();
    const makeActive = isActive || active?.config.id === localId || active?.config.id === gameId;
    if (active?.config.id === newGameId) {
      if (!keepsHistory(state, active)) return 'The kept game on this device changed. Its game and conflict were kept.';
    } else if (makeActive) {
      if (!writeActive || !await writeActive(state, source)) return { state, message: 'The new cloud game was uploaded, but the open game was not replaced. Retry Keep my game to finish; it reuses the same new game id.' };
    } else {
      try { await this.o.local.replaceGame(state, source); }
      catch { return 'The new cloud game was uploaded, but this device could not replace its local copy. Retry Keep my game to finish; it reuses the same new game id.'; }
    }
    for (const oldId of new Set([localId, gameId])) {
      if (oldId === newGameId) continue;
      try { await this.o.local.removeLibraryGame?.(oldId, copies.get(oldId)!, teamId); }
      catch { return { state, message: 'The new game was published. This device kept a copy that could not be removed. Review the conflict before trying again.' }; }
      await this.ctx.store.removeAck(this.ctx.userId, oldId);
    }
    this.assertAccount();
    await this.ctx.store.removeConflict(conflictId);
    let message = 'Your game is now a new cloud game. The earlier cloud game is unchanged.';
    const retry = { conflictId, gameId, teamId, createdAt: new Date(this.now()).toISOString() };
    if (live.discarded_at !== null) {
      await this.ctx.store.clearKeepGameRetry(this.ctx.userId, gameId);
      this.rows.set(gameId, { ...row, discarded_at: live.discarded_at });
      message += ' The earlier cloud game was already discarded.';
    } else if (teamCapabilities({ role: this.role(row.team_id) }).keepMyGame) {
      try {
        this.assertAccount();
        const d = await this.ctx.gateway.discardGame(gameId, live.version);
        if (d.ok || d.code === 'DISCARDED') {
          await this.ctx.store.clearKeepGameRetry(this.ctx.userId, gameId);
          this.rows.set(gameId, { ...row, discarded_at: new Date(this.now()).toISOString() });
          message += ' The earlier cloud game was discarded for the team; a Captain can restore it.';
        } else {
          // VERSION_CONFLICT and other transient refusals: the next sync retries at the row's current version.
          await this.ctx.store.setKeepGameRetry(this.ctx.userId, retry);
          message += ' The earlier cloud game could not be discarded yet. The app will retry at each sync.';
        }
      } catch {
        // #149 (D-111): the kept game is published; only the original's discard is pending.
        await this.ctx.store.setKeepGameRetry(this.ctx.userId, retry);
        message += ' The earlier cloud game could not be discarded yet. The app will retry at each sync.';
      }
    } else {
      // The role changed between the capability check and the discard; no retry can succeed.
      await this.ctx.store.clearKeepGameRetry(this.ctx.userId, gameId);
      message += ' The earlier cloud game was not discarded because your team role changed.';
    }
    this.o.onLocalChange?.('games');
    await this.refresh({});
    return { state, message };
  }
  /** Team conflict (or edits this user's role may not send): take the cloud's team, players and presets. The screen downloads
   *  the device's version first. */
  async useCloudTeam(teamId: string): Promise<string | null> {
    const p = (await pullTeams(this.ctx)).find(x => x.team.teamId === teamId);
    if (!p) return 'You are no longer a member of this team.';
    const mine = (await this.o.local.teams()).find(t => t.teamId === teamId);
    this.assertAccount();
    const cloud = { ...p.team, createdAt: mine?.createdAt ?? p.team.createdAt };
    if (this.o.local.saveCloudTeam) { if (!await this.o.local.saveCloudTeam(cloud, mine ?? null)) return 'The roster changed while the cloud copy was loading. Nothing was replaced.'; }
    else await this.o.local.saveTeam(cloud);
    await adoptCloudTeam(this.ctx, teamId, p.records);
    for (const c of await this.ctx.store.listConflicts(this.ctx.userId)) if (c.teamId === teamId && c.gameId === null) await this.ctx.store.removeConflict(c.id);
    await this.o.local.completeTeamCreate?.(teamId);
    this.problems.delete(`team:${teamId}`);
    this.o.onLocalChange?.('teams'); await this.refresh({});
    return null;
  }
  /** v0.9.2 (SK-12): share a profile saved on this device with a team this account OWNS. A version is insert-only: once shared it never changes. */
  async shareProfile(teamId: string, profile: LeagueProfile): Promise<string | null> {
    if (this.role(teamId) !== 'owner') return 'Only the team’s Captain can share a rule profile with the team.';
    let r: Awaited<ReturnType<typeof pushProfile>>;
    try { r = await pushProfile(this.ctx, teamId, profile); } catch (e) { return isGatewayError(e, 'forbidden') ? 'Only the team’s Captain can share a rule profile with the team.' : commandFailure(e); }
    if (r.kind === 'cloud-saved') { await this.syncNow(); return null; }
    if (r.kind === 'offline') return r.reason === 'signed-out' ? 'Sign in again first.' : 'The cloud cannot be reached. Try again when you are online.';
    if (r.kind === 'conflict') return 'The team already has a different profile with this name and version. Save these rules as a new version first, then share that one.';
    return r.code === 'BUILT_IN_PROFILE' ? 'Built-in profiles are part of the app and are never shared.' : r.code === 'QUOTA' ? 'The team has reached its limit of shared profile versions.' : `The cloud did not accept this profile (${r.code}).`;
  }
  /** v0.9.2: ONE read of the cloud's copy of a team. Its file (for the person to keep) and the row versions "Keep my team" later builds on come
   *  from this same read, so a teammate's change made after it can never be replaced without being in the file or a new Conflict. */
  async cloudTeamSnapshot(teamId: string): Promise<TeamSnapshot | null> {
    const p = (await pullTeams(this.ctx)).find(x => x.team.teamId === teamId);
    this.assertAccount();
    return p ? { teamId, role: p.role, records: p.records, json: teamsExportJson([p.team], new Date(this.now()).toISOString()) } : null;
  }
  /** v0.9.2 "Keep my team" for a roster, lineup or preset Conflict: this device's team becomes the one the cloud holds. Nothing is sent
   *  here. The cloud copy's row versions are adopted, so the next sync sends this device's content ON TOP of them, every record
   *  version-checked as usual (a teammate who changes it again in the meantime is a new Conflict, never a silent overwrite).
   *  The screen has already saved the snapshot's file; the row versions adopted here are the snapshot's own (no second read). */
  async keepMyTeam(teamId: string, snapshot: TeamSnapshot): Promise<string | null> {
    const p = snapshot;
    if (p.teamId !== teamId) return 'The saved copy is of a different team. Nothing changed.';
    if (!canEditRoster(p.role)) return ROSTER_ROLE;
    const mine = (await this.o.local.teams()).find(t => t.teamId === teamId);
    if (!mine) return 'This device has no copy of the team to keep. Nothing changed.';
    this.assertAccount();
    await adoptCloudTeam(this.ctx, teamId, p.records);
    for (const c of await this.ctx.store.listConflicts(this.ctx.userId)) if (c.teamId === teamId && c.gameId === null) await this.ctx.store.removeConflict(c.id);
    this.problems.delete(`team:${teamId}`);
    await this.refresh({});
    await this.syncNow();
    const sync = this.snap.teams.find(t => t.teamId === teamId);
    return sync?.status === 'cloud-saved' ? null : sync?.problem ?? 'Your team is kept on this device and will upload when the cloud can be reached.';
  }
  /** A list open verifies the current cloud disposition, including after fetching plays.
   *  An explicit re-download clears the device mark only after the caller installs the game. */
  async latest(gameId: string, { includeHidden = false, install }: {
    includeHidden?: boolean;
    install?: (state: GameState, source: GameTeamBinding) => Promise<boolean>;
  } = {}): Promise<LatestGame> {
    const row = this.rows.get(gameId);
    if (!row || !this.roles.has(row.team_id)) return { ok: false, reason: 'unavailable' };
    const { team_id: teamId } = row, { gateway, store, userId } = this.ctx;
    try {
      const head = await gateway.gameDisposition(teamId, gameId);
      if (!head) return { ok: false, reason: 'unavailable' };
      if (head.discarded_at) return { ok: false, reason: 'discarded' };
      const wasHidden = (await store.hiddenGames(userId)).has(gameId);
      if (wasHidden && !includeHidden) return { ok: false, reason: 'hidden' };
      const { state, cached } = await downloadGame(this.ctx, teamId, gameId, head);
      const current = await gateway.gameDisposition(teamId, gameId);
      if (!current) return { ok: false, reason: 'unavailable' };
      if (current.discarded_at) return { ok: false, reason: 'discarded' };
      if (current.version !== cached.events.length || current.head_hash !== cached.hashes.at(-1)) return { ok: false, reason: 'changed' };
      const source = { userId, teamId, upload: false };
      return await withDeviceGameDisposition<LatestGame>(async () => {
        this.assertAccount();
        const hiddenNow = (await store.hiddenGames(userId)).has(gameId);
        if (hiddenNow && !(wasHidden && includeHidden)) return { ok: false, reason: 'hidden' };
        if (install) {
          if (!await install(state, source)) return { ok: false, reason: 'not-installed' };
          if (hiddenNow) await store.unhideGame(userId, gameId);
        }
        return { ok: true, state, source };
      });
    } catch (error) {
      if (isGatewayError(error, 'unreachable')) return { ok: false, reason: 'offline' };
      if (isGatewayError(error, 'forbidden') || isGatewayError(error, 'signed-out')) return { ok: false, reason: 'unavailable' };
      throw error;
    }
  }
  /** D-91: reads a listed team game for the read-only Game page. Writes neither the game cache nor the library, so a device's
   *  remove-download choice stands. `allowDiscarded` is only for a Captain's preview before restore. */
  async peekGame(gameId: string, { allowDiscarded = false }: { allowDiscarded?: boolean } = {}): Promise<PeekGame> {
    const row = this.rows.get(gameId);
    if (!row || !this.roles.has(row.team_id)) return { ok: false, reason: 'unavailable' };
    const { team_id: teamId, gateway, userId } = { ...this.ctx, team_id: row.team_id } as const;
    try {
      const head = await gateway.gameDisposition(teamId, gameId);
      if (!head) return { ok: false, reason: 'unavailable' };
      if (head.discarded_at && !allowDiscarded) return { ok: false, reason: 'discarded' };
      const state = await readVerifiedGame(this.ctx, gameId);
      const current = await gateway.gameDisposition(teamId, gameId);
      if (!current) return { ok: false, reason: 'unavailable' };
      if (current.discarded_at && !allowDiscarded) return { ok: false, reason: 'discarded' };
      if (current.version !== state.events.length) return { ok: false, reason: 'changed' };
      return { ok: true, state, source: { userId, teamId, upload: false } };
    } catch (error) {
      if (isGatewayError(error, 'unreachable')) return { ok: false, reason: 'offline' };
      if (isGatewayError(error, 'forbidden') || isGatewayError(error, 'signed-out')) return { ok: false, reason: 'unavailable' };
      throw error;
    }
  }
  /** v1.2.1 (#48): the person downloaded a game again that they had removed from this device; sync keeps it here from now on. */
  async keepHere(gameId: string): Promise<void> {
    await withDeviceGameDisposition(async () => {
      this.assertAccount();
      await this.ctx.store.unhideGame(this.ctx.userId, gameId);
    });
    await this.refresh({});
  }
  /** v0.9.4 (D-26): active cloud games of the team with the same date and opponent, from the last list this device read. */
  duplicates(teamId: string, date: string, opponent: string, newGameId?: string): CloudGameRow[] {
    return this.roles.has(teamId) ? duplicateGames([...this.rows.values()], teamId, date, opponent, newGameId) : [];
  }
  /** When this device last read the team's games (null: never). */
  get lastChecked(): string | null { return this.snap.lastSyncAt; }
  /** #129: an online team import checks the server before saving. If it is unreachable, the app uses its last known game index. */
  async discardedImportIds(teamId: string, gameIds: readonly string[]): Promise<Set<string>> {
    const discarded = new Set<string>();
    if (!gameIds.length) return discarded;
    this.assertAccount();
    try {
      if (gameIds.length === 1) {
        const row = await this.ctx.gateway.gameDisposition(teamId, gameIds[0]);
        if (row?.discarded_at) discarded.add(gameIds[0]);
      } else {
        const requested = new Set(gameIds);
        for (const row of await this.ctx.gateway.listGames(teamId)) {
          if (row.discarded_at && requested.has(row.id)) discarded.add(row.id);
        }
      }
    } catch (e) {
      if (!isGatewayError(e, 'unreachable')) throw e;
    }
    this.assertAccount();
    return discarded;
  }
  /** v0.9.4 (B-101): discard a game for the whole team (soft; the Captain can restore it). Null when done, else the reason in plain words. */
  async discardForTeam(gameId: string): Promise<string | null> {
    this.assertAccount();
    const row = this.rows.get(gameId); if (!row) return 'This game is not in the cloud list yet. Sync first.';
    try {
      const r = await this.ctx.gateway.discardGame(gameId, row.version);
      if (!r.ok) { if (r.code === 'VERSION_CONFLICT') this.nudge(0); return r.code === 'VERSION_CONFLICT' ? 'The cloud has newer plays for this game. Sync, then try again.' : `Not discarded (${r.code}).`; }
    } catch (e) { return commandFailure(e); }
    this.rows.set(gameId, { ...row, discarded_at: new Date(this.now()).toISOString() }); await this.refresh({}); this.nudge(0); return null;
  }
  async restoreGame(gameId: string): Promise<string | null> {
    this.assertAccount();
    try { const r = await this.ctx.gateway.undiscardGame(gameId); if (!r.ok) return `Not restored (${r.code}).`; } catch (e) { return commandFailure(e); }
    // D-77: it comes back at the next sync on every device, this one included. A copy someone removed from this device on purpose
    // stays removed: the restore is the team's decision, the removal mark is this device's own (WP-3b review).
    const row = this.rows.get(gameId); if (row) this.rows.set(gameId, { ...row, discarded_at: null });
    await this.refresh({}); this.nudge(0); return null;
  }
  /** v0.9.4 (B-106, D-27): a Captain or Co-Captain reopens a Final game in the cloud. */
  async reopen(gameId: string): Promise<string | null> {
    this.assertAccount();
    const row = this.rows.get(gameId); if (!row) return 'This game is not in the cloud list yet. Sync first.';
    try {
      const r = await this.ctx.gateway.reopenGame(gameId, row.version);
      if (!r.ok) { if (r.code === 'VERSION_CONFLICT') this.nudge(0); return r.code === 'VERSION_CONFLICT' ? 'The cloud has newer plays for this game. Sync, then try again.' : `Not reopened (${r.code}).`; }
      this.rows.set(gameId, { ...row, status: 'active', reopened_at: r.reopened_at ?? null });
    } catch (e) { return commandFailure(e); }
    await this.refresh({}); this.nudge(0); return null;
  }
  /** D-77 (#47): after this person discarded a game for the team, delete this device's copy without a device-removal mark, so a
   *  Captain's restore brings it back here at the next sync, as on every other device. */
  async removeDiscarded<T>(gameId: string, remove: () => Promise<T>): Promise<T> {
    return withDeviceGameDisposition(async () => {
      this.assertAccount();
      if (!this.rows.get(gameId)?.discarded_at) throw new Error('This game is not discarded for the team. Nothing was removed.');
      return await remove();
    });
  }
  /** A game removed from this device stays in the cloud for the team; it is not downloaded here again. */
  async forget(gameId: string): Promise<void> {
    await this.removeHere(gameId, async () => {});
    await this.refresh({});
  }

  /** Commit the account's hide mark before deleting local bytes. A failed delete only rolls back
   *  a mark added by this attempt. A process interrupted after deletion leaves the mark durable. */
  async removeHere<T>(gameId: string, remove: () => Promise<T>): Promise<T> {
    return withDeviceGameDisposition(async () => {
      this.assertAccount();
      const { store, userId } = this.ctx;
      const alreadyHidden = (await store.hiddenGames(userId)).has(gameId);
      if (!alreadyHidden) await store.hideGame(userId, gameId);
      try {
        this.assertAccount();
        return await remove();
      } catch (error) {
        if (!alreadyHidden) {
          try { await store.unhideGame(userId, gameId); }
          catch { throw new Error('The copy is still on this device, but its download is paused. Try removing it again.', { cause: error }); }
        }
        throw error;
      }
    });
  }
}

class OfflineSignal extends Error {}
/** A refused or offline remove/repoint keeps the Started card unchanged; a success mirrors the audited Server row. */
export type StartedScheduleCommand =
  | { ok: true; planId: string; rowVersion: number; status: 'scheduled' | 'started'; startedGameId: string | null; deletedAt: string | null }
  | { ok: false; code?: ConflictCode; reason: string };
/** #125 (D-110): the audited Server action is required, so a started schedule change is never queued offline. */
export const STARTED_SCHEDULE_OFFLINE = 'The cloud cannot be reached. Removing or linking a started scheduled game needs the team cloud, so try again when you are online.';
const STARTED_SCHEDULE_REFUSAL: Partial<Record<ConflictCode, string>> = {
  NOT_FOUND: 'This scheduled game is no longer available. Sync and try again.',
  ROW_VERSION_CONFLICT: 'This scheduled game changed. Sync, then try again.',
  NOT_STARTED: 'Only a started scheduled game can be removed or linked to a different game.',
  ALREADY_REMOVED: 'This scheduled game has already been removed.',
  INVALID_TARGET: 'Choose a game from this team that is not discarded and has not started another scheduled game.',
};
/** A command's failure in plain words (the command changed nothing on this device). */
export function commandFailure(e: unknown): string {
  if (isGatewayError(e, 'forbidden')) return 'Your role in this team does not allow this.';
  // v0.9.2: a server error (HTTP 5xx, 429, 408) is not "cannot be reached": say which, so the cause of "Use the cloud game" failing while Sync works can be found.
  if (isGatewayError(e, 'unreachable')) return e.status ? `The cloud cannot be reached right now: it answered with an error (HTTP ${e.status}). Nothing on this device changed. Try again in a minute.` : 'The cloud cannot be reached. Try again when you are online.';
  if (isGatewayError(e, 'signed-out')) return 'Sign in again first.';
  return e instanceof Error ? e.message : String(e);
}
const signedOut = () => new GatewayError('signed-out', 'Your cloud session ended. Sign in again; nothing on this device was lost.');
/** What a team looks like to its members (local timestamps are not part of it). */
const teamBody = (t: Team) => ({ name: t.name, roeDefault: t.roeDefault ?? null, teamType: t.teamType ?? null, players: t.players, defaultLineup: t.defaultLineup ?? null, presets: t.presets ?? [], scheduledGames: t.scheduledGames ?? [] });
