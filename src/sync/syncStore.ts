// v0.9.0 sync store: a NEW IndexedDB database (diamond-ledger-sync-1). It never opens or touches the game database
// (diamond-ledger-v4), so local games, teams and profiles stay exactly where v0.8.1 keeps them.
// It holds: this device's id; per signed-in user, what the cloud has confirmed (game acknowledgements, record row versions),
// conflict copies (never deleted automatically) and a cache of the cloud's teams and games.
import { newId } from '../newId.ts';
import type { GameConfig, GameEvent } from '../domain/types.ts';
import type { CloudGameRow, CloudTeam, Role, TeamRecords } from './gateway.ts';
import type { GameAck, RecordKey, RecordSync } from './model.ts';

export const SYNC_DB_NAME = 'diamond-ledger-sync-1';
const SYNC_DB_VERSION = 1;
const STORES = ['meta', 'acks', 'records', 'conflicts', 'cache'] as const;
type Store = (typeof STORES)[number];

export interface ConflictCopy {
  id: string; userId: string; gameId: string | null; teamId: string | null;
  /** Plan 6.4 case (C2…C10) or 'record' for a team/player/preset edit made on two devices. */
  case: string; createdAt: string; detail: string;
  /** The local version that could not be uploaded, as a normal game backup (or record JSON) the existing Restore can open. */
  json: string;
}
/** #149 (D-111): a failed Keep my game discard, retried automatically at each sync. Account-scoped through its meta key. */
export interface KeepGameRetry {
  conflictId: string;
  gameId: string;
  teamId: string;
  createdAt: string;
}
/** The local game id inside a conflict backup. A scheduling-race Conflict points at the other cloud game, so this can differ from gameId. */
export function conflictLocalGameId(c: Pick<ConflictCopy, 'json'>): string | null {
  try { const id = JSON.parse(c.json)?.config?.id; return typeof id === 'string' && id ? id : null; }
  catch { return null; }
}
export interface CachedTeam { team: CloudTeam; records: TeamRecords; games: CloudGameRow[]; fetchedAt: string }
export interface CachedGame { gameId: string; teamId: string; config: GameConfig; events: GameEvent[]; hashes: string[]; fetchedAt: string }

export interface RosterRoleSnapshot { version: number; roles: ReadonlyMap<string, Role>; seen: ReadonlySet<string>; startSignInId?: string }
export const readableTeam = (membership: RosterRoleSnapshot, teamId: string, pendingCreate = false): boolean =>
  membership.version === 0 || membership.roles.has(teamId) || (pendingCreate && !membership.seen.has(teamId));
export const readableGameTeam = (membership: RosterRoleSnapshot | null | undefined, teamId: string, pendingCreate = false): boolean =>
  !!membership && ((membership.version > 0 && membership.roles.has(teamId)) || (pendingCreate && !membership.seen.has(teamId)));
interface StoredRosterRoles { requested: number; confirmed: number; roles: [string, Role][]; seen?: string[]; registrations?: [string, number][]; startSignInId?: string }
const emptyRosterRoles = (): StoredRosterRoles => ({ requested: 0, confirmed: 0, roles: [] });
const rosterSnapshot = (state: StoredRosterRoles): RosterRoleSnapshot => ({
  version: state.confirmed, roles: new Map(state.roles), seen: new Set(state.seen ?? state.roles.map(([teamId]) => teamId)),
  ...(state.startSignInId ? { startSignInId: state.startSignInId } : {}),
});

interface CacheEntry { userId: string; kind: 'team' | 'game'; value: CachedTeam | CachedGame }
export class AckRegressionError extends Error {}

const key = (...parts: string[]) => parts.map(p => encodeURIComponent(p)).join('|');

function membershipChannel(name: string): BroadcastChannel | null {
  try { return typeof BroadcastChannel === 'function' ? new BroadcastChannel(`${name}:roster-roles`) : null; }
  catch { return null; }
}

export class SyncStore {
  private dbPromise: Promise<IDBDatabase> | undefined;
  private name: string;
  constructor(name: string = SYNC_DB_NAME) { this.name = name; }

  private db(): Promise<IDBDatabase> {
    if (!this.dbPromise) this.dbPromise = new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) { reject(new Error('IndexedDB is unavailable.')); return; }
      const request = indexedDB.open(this.name, SYNC_DB_VERSION);
      request.onupgradeneeded = () => { for (const s of STORES) if (!request.result.objectStoreNames?.contains?.(s)) request.result.createObjectStore(s); };
      request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); this.dbPromise = undefined; }; resolve(db); };
      request.onerror = () => { this.dbPromise = undefined; reject(request.error ?? new Error('Cannot open the sync store.')); };
      request.onblocked = () => { this.dbPromise = undefined; reject(new Error('The sync store is blocked by another tab.')); };
    });
    return this.dbPromise;
  }
  /** One transaction; `body` queues its requests synchronously and may abort by throwing inside a request callback via `fail`. */
  private tx<T>(store: Store, mode: IDBTransactionMode, body: (s: IDBObjectStore, done: (value: T) => void, fail: (e: Error) => void) => void): Promise<T> {
    return this.db().then(db => new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode); let value: T | undefined; let failure: Error | undefined;
      body(tx.objectStore(store), v => { value = v; }, e => { failure = e; tx.abort(); });
      tx.oncomplete = () => resolve(value as T);
      tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Sync store write failed.'));
    }));
  }
  private get<T>(store: Store, k: string): Promise<T | undefined> {
    return this.tx<T | undefined>(store, 'readonly', (s, done) => { const r = s.get(k); r.onsuccess = () => done(r.result as T | undefined); });
  }
  private all<T>(store: Store): Promise<T[]> {
    return this.tx<T[]>(store, 'readonly', (s, done) => { done([]); const r = s.getAll(); r.onsuccess = () => done((r.result ?? []) as T[]); });
  }
  private put(store: Store, k: string, value: unknown): Promise<void> { return this.tx<void>(store, 'readwrite', s => { s.put(structuredClone(value), k); }); }
  private del(store: Store, k: string): Promise<void> { return this.tx<void>(store, 'readwrite', s => { s.delete(k); }); }

  /** This installation's device id: created once, then never changes (scoring authority is held per user and device). */
  deviceId(): Promise<string> {
    return this.tx<string>('meta', 'readwrite', (s, done) => {
      const r = s.get('deviceId');
      r.onsuccess = () => { if (typeof r.result === 'string' && r.result) done(r.result); else { const id = newId(); s.put(id, 'deviceId'); done(id); } };
    });
  }

  // ---- Game acknowledgements: advanced only after the server confirms, never moved backwards by accident ----
  getAck(userId: string, gameId: string): Promise<GameAck | null> { return this.get<GameAck & { userId: string }>('acks', key(userId, gameId)).then(a => { if (!a) return null; const { userId: _u, ...rest } = a; return rest; }); }
  async listAcks(userId: string): Promise<GameAck[]> { return (await this.all<GameAck & { userId: string }>('acks')).filter(a => a.userId === userId).map(({ userId: _u, ...a }) => a); }
  /** Moves the acknowledgement forward (same game, version >= the stored one). A lower version is refused unless `allowRegression`
   *  is set by an explicit, user-confirmed recovery (C5 fast-forward is never a regression; C10 re-send is). */
  advanceAck(userId: string, ack: GameAck, allowRegression = false): Promise<void> {
    return this.tx<void>('acks', 'readwrite', (s, _done, fail) => {
      const k = key(userId, ack.gameId), r = s.get(k);
      r.onsuccess = () => {
        const old = r.result as GameAck | undefined;
        if (old && !allowRegression && (ack.ackVersion < old.ackVersion || (ack.ackVersion === old.ackVersion && ack.ackHash !== old.ackHash))) { fail(new AckRegressionError(`Refusing to move the cloud acknowledgement of ${ack.gameId} backwards (${old.ackVersion} -> ${ack.ackVersion}).`)); return; }
        s.put({ ...structuredClone(ack), userId }, k);
      };
    });
  }
  removeAck(userId: string, gameId: string): Promise<void> { return this.del('acks', key(userId, gameId)); }

  // ---- Games this user put in a cloud team (chosen under "Playing for" when the game was started) and games removed from this device ----
  async assignments(userId: string): Promise<Map<string, string>> {
    return new Map(Object.entries((await this.get<Record<string, string>>('meta', key('assign', userId))) ?? {}));
  }
  /** D-107 (#144): forget this account's game assignments to a team the Server refused to create. Returns the game IDs. */
  unassignTeam(userId: string, teamId: string): Promise<string[]> {
    let removed: string[] = [];
    return this.tx<void>('meta', 'readwrite', s => {
      const k = key('assign', userId), r = s.get(k);
      r.onsuccess = () => {
        const all = (r.result ?? {}) as Record<string, string>;
        removed = Object.keys(all).filter(id => all[id] === teamId);
        if (removed.length) s.put(Object.fromEntries(Object.entries(all).filter(([, t]) => t !== teamId)), k);
      };
    }).then(() => removed);
  }
  assignGame(userId: string, gameId: string, teamId: string): Promise<void> {
    return this.tx<void>('meta', 'readwrite', s => { const k = key('assign', userId), r = s.get(k); r.onsuccess = () => s.put({ ...(r.result ?? {}), [gameId]: teamId }, k); });
  }
  async hiddenGames(userId: string): Promise<Set<string>> { return new Set((await this.get<string[]>('meta', key('hidden', userId))) ?? []); }
  /** A game removed from this device is never downloaded into it again (it stays in the cloud for the team). */
  hideGame(userId: string, gameId: string): Promise<void> {
    return this.tx<void>('meta', 'readwrite', s => { const k = key('hidden', userId), r = s.get(k); r.onsuccess = () => { const list = (r.result as string[] | undefined) ?? []; if (!list.includes(gameId)) s.put([...list, gameId], k); }; });
  }
  /** v0.9.4 (B-101): a game the Captain restored is downloaded into this device again. */
  unhideGame(userId: string, gameId: string): Promise<void> {
    return this.tx<void>('meta', 'readwrite', s => { const k = key('hidden', userId), r = s.get(k); r.onsuccess = () => { const list = (r.result as string[] | undefined) ?? []; if (list.includes(gameId)) s.put(list.filter(x => x !== gameId), k); }; });
  }

  // ---- Last confirmed membership, for local roster staging only (never remote authorization) ----
  async rosterRoles(userId: string): Promise<RosterRoleSnapshot> {
    return rosterSnapshot(await this.get<StoredRosterRoles>('meta', key('roster-roles', userId)) ?? emptyRosterRoles());
  }

  /** Notifications contain only the account key. Every tab loads the confirmed result from disk. */
  watchRosterRoles(userId: string, receive: (snapshot: RosterRoleSnapshot | null) => void) {
    let closed = false, sequence = 0;
    const reload = async () => {
      const read = ++sequence;
      const snapshot = await this.rosterRoles(userId).catch(() => null);
      if (!closed && read === sequence) receive(snapshot);
    };
    const channel = membershipChannel(this.name);
    if (channel) channel.onmessage = event => { if (event.data === userId) void reload(); };
    void reload();
    return { reload, close: () => { closed = true; channel?.close(); } };
  }

  beginRosterRoleCheck(userId: string): Promise<number> {
    return this.tx<number>('meta', 'readwrite', (s, done) => {
      const k = key('roster-roles', userId), r = s.get(k);
      r.onsuccess = () => {
        const state = (r.result as StoredRosterRoles | undefined) ?? emptyRosterRoles();
        state.requested++;
        s.put(state, k); done(state.requested);
      };
    });
  }

  async confirmRosterRoles(userId: string, check: number, roles: [string, Role][], startSignInId?: string): Promise<RosterRoleSnapshot> {
    const { snapshot, changed } = await this.tx<{ snapshot: RosterRoleSnapshot; changed: boolean }>('meta', 'readwrite', (s, done) => {
      const k = key('roster-roles', userId), r = s.get(k);
      r.onsuccess = () => {
        let state = (r.result as StoredRosterRoles | undefined) ?? emptyRosterRoles();
        let changed = false;
        // A complete response replaces the whole list, so downgrades and omissions survive reload. A slower older request cannot undo that.
        if (check > state.confirmed && check <= state.requested) {
          const old = new Map(state.roles), seen = new Set(rosterSnapshot(state).seen), oldSeen = seen.size;
          const registrations = new Map(state.registrations);
          for (const [teamId, requested] of registrations) {
            if (check > requested) { seen.add(teamId); registrations.delete(teamId); }
          }
          for (const [teamId] of roles) { seen.add(teamId); registrations.delete(teamId); }
          changed = state.confirmed === 0 || old.size !== roles.length || seen.size !== oldSeen || roles.some(([teamId, role]) => old.get(teamId) !== role);
          changed ||= state.startSignInId !== startSignInId;
          state = { ...state, confirmed: check, roles, seen: [...seen], registrations: [...registrations], startSignInId };
          s.put(state, k);
        }
        done({ snapshot: rosterSnapshot(state), changed });
      };
    });
    if (changed) {
      const channel = membershipChannel(this.name);
      try { channel?.postMessage(userId); } catch { /* Tabs also reread on focus and visibility. */ } finally { channel?.close(); }
    }
    return snapshot;
  }

  // ---- Record sync state (teams, players, presets): row version and content hash last confirmed ----
  async getRecords(userId: string, teamId: string): Promise<Map<RecordKey, RecordSync>> {
    const v = await this.get<[RecordKey, RecordSync][]>('records', key(userId, teamId));
    return new Map(v ?? []);
  }
  setRecords(userId: string, teamId: string, records: ReadonlyMap<RecordKey, RecordSync>): Promise<void> { return this.put('records', key(userId, teamId), [...records]); }

  /** A validated registration and its first synced record commit together; only a later membership check can treat an omission as revocation. */
  recordTeamRegistration(userId: string, teamId: string, records: ReadonlyMap<RecordKey, RecordSync>): Promise<void> {
    return this.db().then(db => new Promise<void>((resolve, reject) => {
      const tx = db.transaction(['meta', 'records'], 'readwrite'), meta = tx.objectStore('meta');
      const k = key('roster-roles', userId), r = meta.get(k);
      r.onsuccess = () => {
        const state = (r.result as StoredRosterRoles | undefined) ?? emptyRosterRoles();
        const registrations = new Map(state.registrations);
        if (!rosterSnapshot(state).seen.has(teamId) && !registrations.has(teamId)) {
          registrations.set(teamId, state.requested);
          meta.put({ ...state, registrations: [...registrations] }, k);
        }
        tx.objectStore('records').put([...records], key(userId, teamId));
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Team registration not recorded.'));
    }));
  }

  /** v0.9.0 snapshots lived in the device-wide teams store; never treat a known cloud ID as a legacy local team. */
  async knownTeamIds(): Promise<Set<string>> {
    const keys = await this.tx<IDBValidKey[]>('records', 'readonly', (s, done) => { const r = s.getAllKeys(); r.onsuccess = () => done(r.result); });
    const ids = new Set((await this.all<CacheEntry>('cache')).flatMap(e => e.kind === 'team' ? [(e.value as CachedTeam).team.id] : []));
    for (const id of await this.get<string[]>('meta', 'known-legacy-teams') ?? []) ids.add(id);
    for (const k of keys) if (typeof k === 'string') {
      const t = k.split('|')[1]; if (t) ids.add(decodeURIComponent(t));
    }
    return ids;
  }

  // ---- Conflict copies: kept until the user removes them ----
  async addConflict(c: Omit<ConflictCopy, 'id'>): Promise<ConflictCopy> { const copy = { ...c, id: newId() }; await this.put('conflicts', copy.id, copy); return copy; }
  async getConflict(userId: string, id: string): Promise<ConflictCopy | null> {
    const copy = await this.get<ConflictCopy>('conflicts', id);
    return copy?.userId === userId ? copy : null;
  }
  async listConflicts(userId: string): Promise<ConflictCopy[]> { return (await this.all<ConflictCopy>('conflicts')).filter(c => c.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt)); }
  removeConflict(id: string): Promise<void> { return this.del('conflicts', id); }

  // ---- Keep my game retry (#149, D-111): account-scoped meta records, one per original game; IndexedDB schema unchanged ----
  /** An older build stored one retry object at the account key. Read it as a one-item list so a pending retry survives the upgrade. */
  private keepGameRetryList(value: KeepGameRetry | KeepGameRetry[] | undefined): KeepGameRetry[] {
    if (Array.isArray(value)) return value.filter(r => r && typeof r.gameId === 'string');
    return value && typeof value.gameId === 'string' ? [value] : [];
  }
  private updateKeepGameRetries(userId: string, change: (retries: KeepGameRetry[]) => KeepGameRetry[]): Promise<void> {
    return this.tx<void>('meta', 'readwrite', (s, _done, fail) => {
      const k = `keep-game-retry:${userId}`, r = s.get(k);
      r.onsuccess = () => {
        try {
          const next = change(this.keepGameRetryList(r.result as KeepGameRetry | KeepGameRetry[] | undefined));
          if (next.length) s.put(next, k); else s.delete(k);
        } catch (e) { fail(e instanceof Error ? e : new Error(String(e))); }
      };
      r.onerror = () => fail(r.error ?? new Error('Keep my game retry read failed.'));
    });
  }
  /** Read only this account's key. Another account's retry records are never visible here. Without a game id, returns the first
   *  pending record for compatibility with the original single-record API. */
  async getKeepGameRetry(userId: string, gameId?: string): Promise<KeepGameRetry | null> {
    const retries = this.keepGameRetryList(await this.get<KeepGameRetry | KeepGameRetry[]>('meta', `keep-game-retry:${userId}`));
    return (gameId === undefined ? retries[0] : retries.find(r => r.gameId === gameId)) ?? null;
  }
  /** Every pending original-game discard for this account, in the order it was recorded. */
  async listKeepGameRetries(userId: string): Promise<KeepGameRetry[]> {
    return this.keepGameRetryList(await this.get<KeepGameRetry | KeepGameRetry[]>('meta', `keep-game-retry:${userId}`));
  }
  /** Upsert one original game's retry without touching another conflict's pending record. */
  setKeepGameRetry(userId: string, retry: KeepGameRetry): Promise<void> {
    return this.updateKeepGameRetries(userId, retries => {
      const at = retries.findIndex(r => r.gameId === retry.gameId);
      if (at < 0) return [...retries, retry];
      return retries.map((r, i) => i === at ? retry : r);
    });
  }
  /** With a game id, clears only that conflict's retry; without one, clears the account's retry collection. */
  clearKeepGameRetry(userId: string, gameId?: string): Promise<void> {
    if (gameId === undefined) return this.del('meta', `keep-game-retry:${userId}`);
    return this.updateKeepGameRetries(userId, retries => retries.filter(r => r.gameId !== gameId));
  }

  /** Legacy ownership uses only durable per-account acknowledgements and assignments. Cache IDs identify protected, unattributed copies. */
  async legacyGameRefs(): Promise<{ known: Set<string>; owners: Map<string, { userId: string; teamId: string } | null> }> {
    // Clearing cache records its IDs before deleting them. Read cache first so a concurrent sign-out cannot hide both sources.
    const cache = await this.all<CacheEntry>('cache');
    const known = new Set(await this.get<string[]>('meta', 'known-legacy-games') ?? []);
    const owners = new Map<string, { userId: string; teamId: string } | null>();
    const add = (gameId: string, userId: string, teamId: string) => {
      known.add(gameId);
      const old = owners.get(gameId);
      if (old === undefined) owners.set(gameId, { userId, teamId });
      else if (old && (old.userId !== userId || old.teamId !== teamId)) owners.set(gameId, null);
    };
    for (const a of await this.all<GameAck & { userId: string }>('acks')) add(a.gameId, a.userId, a.teamId);
    const keys = await this.tx<IDBValidKey[]>('meta', 'readonly', (s, done) => { const q = s.getAllKeys(); q.onsuccess = () => done(q.result); });
    for (const k of keys) if (typeof k === 'string' && k.startsWith('assign|')) {
      const userId = decodeURIComponent(k.slice('assign|'.length));
      for (const [gameId, teamId] of await this.assignments(userId)) add(gameId, userId, teamId);
    }
    for (const e of cache) {
      if (e.kind === 'game') known.add((e.value as CachedGame).gameId);
      else for (const g of (e.value as CachedTeam).games) known.add(g.id);
    }
    return { known, owners };
  }

  // ---- Cache of the cloud (per user): what teammates see and what Stats replays ----
  putTeamCache(userId: string, teamId: string, value: CachedTeam): Promise<void> { return this.put('cache', key(userId, 'team', teamId), { userId, kind: 'team', value }); }
  getTeamCache(userId: string, teamId: string): Promise<CachedTeam | null> { return this.get<CacheEntry>('cache', key(userId, 'team', teamId)).then(v => (v?.value as CachedTeam | undefined) ?? null); }
  putGameCache(userId: string, value: CachedGame): Promise<void> { return this.put('cache', key(userId, 'game', value.gameId), { userId, kind: 'game', value }); }
  getGameCache(userId: string, gameId: string): Promise<CachedGame | null> { return this.get<CacheEntry>('cache', key(userId, 'game', gameId)).then(v => (v?.value as CachedGame | undefined) ?? null); }
  async listCache(userId: string): Promise<{ teams: CachedTeam[]; games: CachedGame[] }> {
    const mine = (await this.all<CacheEntry>('cache')).filter(e => e.userId === userId);
    return { teams: mine.filter(e => e.kind === 'team').map(e => e.value as CachedTeam), games: mine.filter(e => e.kind === 'game').map(e => e.value as CachedGame) };
  }
  /** Sign-out on a shared device may clear the cached copies of teammates' data. Acknowledgements, conflict copies and local games stay. */
  async clearCache(userId: string): Promise<void> {
    const { teams, games } = await this.listCache(userId);
    const gameIds = [...games.map(g => g.gameId), ...teams.flatMap(t => t.games.map(g => g.id))];
    const teamIds = teams.map(t => t.team.id);
    if (gameIds.length || teamIds.length) await this.tx<void>('meta', 'readwrite', s => {
      const retain = (k: string, ids: string[]) => {
        if (!ids.length) return;
        const q = s.get(k);
        q.onsuccess = () => s.put([...new Set([...(q.result as string[] | undefined ?? []), ...ids])], k);
      };
      retain('known-legacy-games', gameIds);
      retain('known-legacy-teams', teamIds);
    });
    await this.tx<void>('cache', 'readwrite', s => {
      for (const t of teams) s.delete(key(userId, 'team', t.team.id));
      for (const g of games) s.delete(key(userId, 'game', g.gameId));
    });
  }
}
