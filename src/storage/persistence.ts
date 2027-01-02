// Schema-4 (v0.5) storage in its own database. The v0.4 database `diamond-ledger-v3` and the original v0.1–v0.3 `diamond-ledger` are never opened for writing here.
import { backupJson, importBackup } from '../domain/export.ts';
import { fingerprint } from '../domain/profiles.ts';
import type { GlobalDefaults, LeagueProfile } from '../domain/profiles.ts';
import { planImport, readTeam } from '../domain/teams.ts';
import { sameSavedTeam } from './rosterDrafts.ts';
import { QUICK_PREFS_KEY, readQuickPrefs } from '../domain/quickSetup.ts';
import type { QuickPrefs } from '../domain/quickSetup.ts';
import type { MergePlan, Team } from '../domain/teams.ts';
import type { GameState } from '../domain/types.ts';
import { startPlans } from '../domain/preparedGame.ts';
import type { PreparedStart } from '../domain/preparedGame.ts';
import { importDecision, libraryKey, libraryRecord, readLibraryRecord } from '../domain/library.ts';
import type { LibraryImportResult, LibraryRecord, ParsedLibraryGame } from '../domain/library.ts';

export const DB_NAME = 'diamond-ledger-v4';
// DB version 2 (v0.6) adds the 'teams' store. Upgrading only creates the missing store; existing records are never touched.
const DB_VERSION = 2;
const STORES = ['snapshots', 'profiles', 'archive', 'settings', 'teams'] as const;
/** The active slot. v0.8.1: after Discard it holds `json: null` with a higher revision, so the revision never goes back (the stale-tab checks rely on that). */
interface Stored { revision: number; json: string | null }
export interface GameTeamBinding { userId: string; teamId: string; upload?: boolean; prepared?: PreparedStart }
export interface BoundStart { gameId: string; teamId: string; prepared: PreparedStart }
export interface GameReadScope { userId: string | null; legacyKnown: ReadonlySet<string>; canReadTeam(teamId: string): boolean }
export function canReadGame(scope: GameReadScope, gameId: string, binding?: GameTeamBinding): boolean {
  return binding ? binding.userId === scope.userId && scope.canReadTeam(binding.teamId) : !scope.legacyKnown.has(gameId);
}
const sameGameBinding = (a: GameTeamBinding, b: GameTeamBinding) => a.userId === b.userId && a.teamId === b.teamId;
const storedGameBinding = (gameId: string, binding: GameTeamBinding) => ({ ...binding, kind: 'cloud-team-1', gameId });
const gameTeamKey = (gameId: string) => `cloud-team:${gameId}`;
// Avoid cloning every game and play to read the bindings. Test stores without key ranges filter by kind below.
const gameTeamRange = () => typeof IDBKeyRange === 'undefined' ? undefined : IDBKeyRange.bound('cloud-team:', 'cloud-team;', false, true);
export const gameTeamBinding = (gameId: string): Promise<GameTeamBinding | undefined> => read('snapshots', gameTeamKey(gameId));

/** Only the account's own bindings carry prepared starts. The checked write never recreates a
 * removed game or rolls a later decision back when a response arrives from a different tab. */
export function preparedStartStore(userId: string, allow: () => boolean) {
  return {
    async list(): Promise<BoundStart[]> {
      const rows = await readAll<GameTeamBinding & { kind?: string; gameId: string }>('snapshots', gameTeamRange());
      if (!allow()) return [];
      return rows.flatMap(r => r.kind === 'cloud-team-1' && r.userId === userId && r.prepared
        ? [{ gameId: r.gameId, teamId: r.teamId, prepared: r.prepared }] : []);
    },
    async get(gameId: string, teamId: string): Promise<PreparedStart | undefined> {
      const binding = await gameTeamBinding(gameId);
      if (!allow() || (binding && (binding.userId !== userId || binding.teamId !== teamId))) throw new Error('Game access changed.');
      return binding?.prepared;
    },
    async change(gameId: string, teamId: string, expected: PreparedStart | undefined, next: PreparedStart): Promise<boolean> {
      const db = await database();
      return new Promise((resolve, reject) => {
        const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots');
        const key = gameTeamKey(gameId), request = store.get(key);
        let changed = false;
        request.onsuccess = () => {
          const old = request.result as GameTeamBinding | undefined;
          if (!allow() || !old || old.userId !== userId || old.teamId !== teamId || old.upload === false) return;
          if (old.prepared?.link !== expected?.link || old.prepared?.planId !== expected?.planId
            || old.prepared?.reason !== expected?.reason || old.prepared?.winnerId !== expected?.winnerId) return;
          store.put({ ...old, prepared: next }, key);
          changed = true;
        };
        tx.oncomplete = () => resolve(changed);
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Scheduled start could not be saved.'));
      });
    },
  };
}
export async function gameTeamAssignments(userId: string): Promise<Map<string, string>> {
  const rows = await readAll<GameTeamBinding & { kind?: string; gameId: string }>('snapshots', gameTeamRange());
  return new Map(rows.filter(r => r.kind === 'cloud-team-1' && r.userId === userId && r.upload !== false).map(r => [r.gameId, r.teamId]));
}
/** Adds provenance to authenticated legacy copies without rewriting the active slot, event log or backup. */
export async function adoptLegacyGameBindings(bindings: ReadonlyMap<string, GameTeamBinding>, allow: (binding: GameTeamBinding) => boolean): Promise<boolean> {
  if (!bindings.size) return false;
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), active = store.get('active');
    let changed = false;
    active.onsuccess = () => {
      const id = snapshotGameId(active.result as Stored | undefined);
      for (const [gameId, binding] of bindings) {
        const record = store.get(libraryKey(gameId));
        record.onsuccess = () => {
          const saved = readLibraryRecord(record.result);
          if (gameId !== id && !saved) return;
          // D-107 (#144): a game kept on this device as that team's device game never takes an old assignment back as provenance.
          if (saved?.deviceTeamId === binding.teamId) return;
          const old = store.get(gameTeamKey(gameId));
          old.onsuccess = () => { if (!old.result && allow(binding)) { store.put(storedGameBinding(gameId, binding), gameTeamKey(gameId)); changed = true; } };
        };
      }
    };
    tx.oncomplete = () => resolve(changed); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Game provenance not saved.'));
  });
}
const snapshotGameId = (stored: Stored | undefined): string | undefined => {
  try { return stored?.json ? JSON.parse(stored.json)?.config?.id : undefined; } catch { return undefined; }
};
export async function canInstallCloudGame(gameId: string, binding: GameTeamBinding): Promise<boolean> {
  const current = await gameTeamBinding(gameId);
  if (current) return sameGameBinding(current, binding);
  return !(await read('snapshots', libraryKey(gameId))) && snapshotGameId(await read<Stored>('snapshots', 'active')) !== gameId;
}
/** v0.9.1: what this browser holds under one game ID, so a blocked take-over can say what an explicit replacement would remove. */
export interface GameCopy { json: string; events: number; open: boolean; teamId?: string }
export async function readGameCopy(gameId: string): Promise<GameCopy | null> {
  const [active, record, binding] = await Promise.all([read<Stored>('snapshots', 'active'), read<unknown>('snapshots', libraryKey(gameId)), gameTeamBinding(gameId)]);
  const open = snapshotGameId(active) === gameId;
  const json = (open ? active?.json : readLibraryRecord(record)?.json) ?? '';
  if (!json && !binding) return null;
  let events = 0;
  try { events = json ? (JSON.parse(json).events?.length ?? 0) : 0; } catch { events = 0; }
  return { json, events, open, ...(binding ? { teamId: binding.teamId } : {}) };
}
/** v0.9.1 explicit replace (never automatic): removes this browser's library copy of one game and its account link, so the cloud's version can be
 *  installed. The caller has archived the copy first. The game open in the active slot is never removed, and a copy that changed since it was read is kept. */
export async function releaseGameCopy(gameId: string, expectedJson: string, allow = () => true, expectedBinding?: GameTeamBinding): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), active = store.get('active');
    let failure: Error | undefined;
    const stop = (message: string) => { failure = new LibraryRemoveError(message); tx.abort(); };
    active.onsuccess = () => {
      if (snapshotGameId(active.result as Stored | undefined) === gameId) { stop('This game is open on this device. Start or open a different game first (this one stays saved on this device), then try again.'); return; }
      const record = store.get(libraryKey(gameId));
      record.onsuccess = () => {
        if ((readLibraryRecord(record.result)?.json ?? '') !== expectedJson) { stop('The copy on this device changed. Nothing was replaced.'); return; }
        const remove = () => {
          if (!allow()) { stop('The account or team access changed. Nothing was replaced.'); return; }
          store.delete(libraryKey(gameId)); store.delete(gameTeamKey(gameId));
        };
        if (!expectedBinding) { remove(); return; }
        const request = store.get(gameTeamKey(gameId));
        request.onsuccess = () => {
          const binding = request.result as GameTeamBinding | undefined;
          if (binding ? !sameGameBinding(binding, expectedBinding) : !!record.result) {
            stop('The account or team for this game changed. Nothing was replaced.');
            return;
          }
          remove();
        };
      };
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('The copy was not replaced.'));
  });
}
/** D-77 (#47, WP-3b): sync removes this account's library copy of a game the team discarded. Only when the copy still equals the one
 *  sync checked (`expectedJson`) and is bound to this account and team; never the game in the active slot. The team binding is kept,
 *  so a Captain's restore later brings the copy back with the same role (scoring here or following). */
export async function removeDiscardedCopy(gameId: string, expectedJson: string, binding: GameTeamBinding, allow = () => true): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), active = store.get('active');
    let failure: Error | undefined;
    const stop = (message: string) => { failure = new LibraryRemoveError(message); tx.abort(); };
    active.onsuccess = () => {
      if (snapshotGameId(active.result as Stored | undefined) === gameId) { stop('This game is open on this device.'); return; }
      const record = store.get(libraryKey(gameId)), bound = store.get(gameTeamKey(gameId));
      bound.onsuccess = () => {
        const current = bound.result as GameTeamBinding | undefined;
        if (!record.result || (readLibraryRecord(record.result)?.json ?? '') !== expectedJson) { stop('The copy on this device changed. Nothing was removed.'); return; }
        if (!current || !sameGameBinding(current, binding)) { stop('The account or team for this game changed. Nothing was removed.'); return; }
        if (!allow()) { stop('The account or team access changed. Nothing was removed.'); return; }
        store.delete(libraryKey(gameId));
      };
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('The copy was not removed.'));
  });
}
/** D-77 (#47, WP-3b): close the open game after the team discarded it. In one transaction: the active slot must still hold this game
 *  at `expectedRevision` with exactly `expectedJson`, bound to this account and team; then the slot is emptied (its revision moves
 *  up, never back) and the library copy is deleted. Anything else (another tab saved a play or opened another game) changes nothing
 *  and throws. Returns the slot's new revision. */
export async function closeDiscardedSlot(gameId: string, expectedRevision: number, expectedJson: string, binding: GameTeamBinding, allow = () => true): Promise<number> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots');
    const active = store.get('active'), bound = store.get(gameTeamKey(gameId));
    let failure: Error | undefined;
    const stop = (error: Error) => { failure = error; tx.abort(); };
    bound.onsuccess = () => {
      const slot = active.result as Stored | undefined, current = bound.result as GameTeamBinding | undefined;
      if (snapshotGameId(slot) !== gameId || slot?.json !== expectedJson) { stop(new LibraryRemoveError('The open game changed. Nothing was removed.')); return; }
      if (slot.revision !== expectedRevision) { stop(new StaleStorageError()); return; }
      if (!current || !sameGameBinding(current, binding)) { stop(new LibraryRemoveError('The account or team for this game changed. Nothing was removed.')); return; }
      if (!allow()) { stop(new LibraryRemoveError('The account or team access changed. Nothing was removed.')); return; }
      store.put({ revision: expectedRevision + 1, json: null } satisfies Stored, 'active');
      store.delete(libraryKey(gameId));
    };
    tx.oncomplete = () => resolve(expectedRevision + 1); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('The game was not closed.'));
  });
}
export interface ArchiveEntry { checksum: string; schema: number; capturedAt: string; json: string; source: string }
export class StaleStorageError extends Error {
  constructor() { super('Another tab saved a newer game. This session is read-only: export your unsaved backup, then reload.'); }
}
export class CorruptStorageError extends Error {}
function validateStored(stored: Stored): GameState {
  if (!stored || typeof stored !== 'object' || !Number.isSafeInteger(stored.revision) || stored.revision < 1 || typeof stored.json !== 'string') throw new CorruptStorageError('Invalid stored record. Local data has not been overwritten.');
  const restored = importBackup(stored.json);
  if (!restored.ok) throw new CorruptStorageError(`Saved history failed replay: ${restored.error.message}. Local data has not been overwritten.`);
  return restored.state;
}
let dbPromise: Promise<IDBDatabase> | undefined;
export function resetDatabaseHandle() { dbPromise = undefined; }
function database(): Promise<IDBDatabase> {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('IndexedDB is unavailable. Your game is NOT saved.')); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => { for (const store of STORES) if (!request.result.objectStoreNames?.contains?.(store)) request.result.createObjectStore(store); };
    request.onsuccess = () => { const db = request.result; db.onversionchange = () => { db.close(); dbPromise = undefined; }; resolve(db); };
    request.onerror = () => { dbPromise = undefined; reject(request.error ?? new Error('Cannot open local game storage.')); };
    request.onblocked = () => { dbPromise = undefined; reject(new Error('Local storage is blocked by another tab. Close other scorekeeper tabs.')); };
  });
  return dbPromise;
}
function read<T>(store: string, key: string): Promise<T | undefined> {
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly'), request = tx.objectStore(store).get(key);
    let value: T | undefined; request.onsuccess = () => { value = request.result as T | undefined; };
    tx.oncomplete = () => resolve(value); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Unable to read local storage.'));
  }));
}
function readAll<T>(store: string, range?: IDBKeyRange): Promise<T[]> {
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly'), request = tx.objectStore(store).getAll(range);
    let value: T[] = []; request.onsuccess = () => { value = (request.result ?? []) as T[]; };
    tx.oncomplete = () => resolve(value); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Unable to read local storage.'));
  }));
}
export async function loadGame(): Promise<{ state: GameState | null; revision: number }> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readonly'); const request = tx.objectStore('snapshots').get('active');
    let result: { state: GameState | null; revision: number } = { state: null, revision: 0 };
    request.onsuccess = () => {
      const stored = request.result as Stored | undefined;
      if (stored === undefined) return;
      if (stored && stored.json === null && Number.isSafeInteger(stored.revision) && stored.revision >= 1) { result = { state: null, revision: stored.revision }; return; } // discarded
      try { result = { state: validateStored(stored), revision: stored.revision }; } catch (error) { tx.abort(); reject(error); }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Unable to read local game.'));
  });
}
function savedDeviceTeamId(raw: unknown, state: GameState): string | undefined {
  const row = readLibraryRecord(raw);
  if (!row?.deviceTeamId) return;
  // A restore or import may reuse a game ID. Retain the link only for the same frozen setup.
  try {
    if (JSON.stringify(JSON.parse(row.json).config) === JSON.stringify(state.config)) return row.deviceTeamId;
  } catch { /* An unreadable copy supplies no team association. */ }
}

/** One durable transaction with revision compare-and-set.
 *  v0.8.0: the same transaction also keeps the game library current. The saved game gets (or refreshes) its library copy, and a
 *  different game being replaced in the active slot keeps its latest copy there, so starting a new game or restoring a backup never
 *  loses the previous one. Library records sit in the same store under 'game:<id>' keys: no database upgrade, and older versions ignore them. */
export async function saveGame(state: GameState, expectedRevision: number, binding?: GameTeamBinding, allow = () => true, deviceTeamId?: string): Promise<number> {
  const db = await database(); const json = backupJson(state);
  return new Promise((resolve, reject) => {
    // D-107 (#144): a bound save also reads the teams, so a team kept on this device after the caller read the binding is seen here.
    const tx = db.transaction(binding ? ['snapshots', 'teams'] : 'snapshots', 'readwrite'); const store = tx.objectStore('snapshots'); const request = store.get('active');
    let failure: Error | undefined;
    request.onsuccess = () => {
      try {
        const previous = request.result as Stored | undefined;
        const before = previous !== undefined && previous.json !== null ? validateStored(previous) : undefined;
        if ((previous?.revision ?? 0) !== expectedRevision) throw new StaleStorageError();
        const savedAt = new Date().toISOString();
        const write = (selectedTeamId = binding ? undefined : deviceTeamId) => {
          const putGame = (game: GameState, snapshot: string, selectedTeamId?: string) => {
            const key = libraryKey(game.config.id), prior = store.get(key);
            prior.onsuccess = () => {
              if (!allow()) { failure = new Error('The account or team access changed. Game not saved.'); tx.abort(); return; }
              const teamId = prior.result ? savedDeviceTeamId(prior.result, game) : selectedTeamId;
              store.put(libraryRecord(game, snapshot, savedAt, teamId), key);
            };
          };
          if (before && previous?.json && before.config.id !== state.config.id) putGame(before, previous.json);
          putGame(state, json, selectedTeamId);
          store.put({ revision: expectedRevision + 1, json } satisfies Stored, 'active');
        };
        if (binding) {
          const key = gameTeamKey(state.config.id), existing = store.get(key);
          existing.onsuccess = () => {
            const old = existing.result as GameTeamBinding | undefined;
            if (old) {
              if (!sameGameBinding(old, binding)) { failure = new Error('This game is already linked to another account or team.'); tx.abort(); }
              else { if (binding.upload === true && old.upload === false) store.put({ ...old, upload: true }, key); write(); }
              return;
            }
            const prior = store.get(libraryKey(state.config.id)), teams = tx.objectStore('teams'), teamRows = teams.getAll();
            teamRows.onsuccess = () => {
              // D-107 (#144): the team was kept on this device after the caller read the binding. The game is that team's device game:
              // the play is saved, the cloud binding is not written again, and a first save from a scheduled game marks it Started.
              const kept = keptDeviceTeam(teamRows.result as unknown[], binding.teamId);
              if (kept && (!prior.result || readLibraryRecord(prior.result)?.deviceTeamId === binding.teamId)) {
                const prepared = binding.prepared;
                if (!prior.result && before?.config.id !== state.config.id && prepared && prepared.link !== 'detached') {
                  const started = readTeam(startPlans(kept, [{ planId: prepared.planId, gameId: state.config.id }]));
                  if (started) teams.put(started, binding.teamId);
                }
                write(binding.teamId);
                return;
              }
              if (before?.config.id === state.config.id || prior.result) { failure = new Error('An unattributed game with this ID is already on this device.'); tx.abort(); }
              else {
                const commit = () => { store.put(storedGameBinding(state.config.id, binding), key); write(); };
                if (!binding.prepared) { commit(); return; }
                // A second tab may still show Start while the first game's team card is being refreshed.
                const all = store.getAll(gameTeamRange());
                all.onsuccess = () => {
                  const taken = all.result.some((r: GameTeamBinding & { kind?: string }) => r.kind === 'cloud-team-1'
                    && sameGameBinding(r, binding) && r.prepared?.planId === binding.prepared!.planId && r.prepared.link !== 'detached');
                  if (taken) { failure = new Error('A game already exists for this scheduled game. Open it from the schedule.'); tx.abort(); return; }
                  commit();
                };
              }
            };
          };
        } else write();

      } catch (error) { failure = error instanceof Error ? error : new Error('Save failed.'); tx.abort(); }
    };
    tx.oncomplete = () => resolve(expectedRevision + 1);
    tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Save failed. Your latest game is NOT saved.'));
  });
}
/** v0.8.0 game library: every game saved on this device since v0.8.0 (unreadable records are skipped, never repaired). */
export async function listLibrary(access?: string | null | GameReadScope): Promise<LibraryRecord[]> {
  return (await readLibraryShelf(access)).rows;
}
/** Read the bindings alongside the visible records in the same local snapshot. */
export async function readLibraryShelf(access?: string | null | GameReadScope) {
  const all = await readAll<unknown>('snapshots');
  const scoped = new Map(all.flatMap(raw => {
    const row = raw as GameTeamBinding & { kind?: string; gameId: string };
    return row?.kind === 'cloud-team-1' ? [[row.gameId, row] as const] : [];
  }));
  const rows = all.map(readLibraryRecord).filter((r): r is LibraryRecord => r !== null && (typeof access === 'object' && access !== null ? canReadGame(access, r.gameId, scoped.get(r.gameId)) : access === undefined || !scoped.has(r.gameId) || scoped.get(r.gameId)?.userId === access));
  const bindings = new Map<string, string>();
  for (const row of rows) {
    const binding = scoped.get(row.gameId);
    if (binding) bindings.set(row.gameId, binding.teamId);
  }
  return { rows, bindings };
}
export class LibraryRemoveError extends Error {}
/** Removes one game's library copy. The game in the active slot cannot be removed (start or restore another game first). */
export async function removeFromLibrary(gameId: string): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), request = store.get('active');
    let failure: Error | undefined;
    request.onsuccess = () => {
      const active = request.result as Stored | undefined;
      let activeId: unknown;
      try { activeId = active?.json ? JSON.parse(active.json)?.config?.id : undefined; } catch { activeId = undefined; }
      if (activeId === gameId) { failure = new LibraryRemoveError('This is the game open on this device. Discard it from the Game menu instead.'); tx.abort(); return; }
      store.delete(libraryKey(gameId));
      store.delete(gameTeamKey(gameId));
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Game not removed.'));
  });
}
/** v0.8.1 Discard: deletes a game from this device. Its library copy goes, and when it is the game in the active slot the slot is emptied
 *  too (compare-and-set on the slot's revision, so a game another tab saved since is never deleted). The emptied slot keeps a higher
 *  revision, never a lower one. Returns the slot's new revision when it was emptied, else null. */
export async function discardGame(gameId: string, expectedRevision: number, allow = () => true): Promise<number | null> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), request = store.get('active');
    let failure: Error | undefined, cleared: number | null = null;
    request.onsuccess = () => {
      if (!allow()) { failure = new Error('The account or game changed. The copy was kept.'); tx.abort(); return; }
      const active = request.result as Stored | undefined;
      let activeId: unknown;
      try { activeId = active?.json ? JSON.parse(active.json)?.config?.id : undefined; } catch { activeId = undefined; }
      if (activeId === gameId) {
        if (active!.revision !== expectedRevision) { failure = new StaleStorageError(); tx.abort(); return; }
        cleared = expectedRevision + 1; store.put({ revision: cleared, json: null } satisfies Stored, 'active');
      }
      store.delete(libraryKey(gameId));
    };
    tx.oncomplete = () => resolve(cleared); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Game not discarded.'));
  });
}
/** v0.8.1: adds the games of an all-games backup to the library in one transaction. A game this device does not have is added; a newer
 *  copy of one it has replaces it; a copy that would drop plays the device has is kept as it is. The active slot is never written:
 *  the game in it is restored through Restore, which asks first. */
/** `linkReadable` (D-67, a signed-in user's own import into a team): a copy already on this device with no team link, which this
 *  account can read, is linked to the game's binding too, so games imported earlier without a team can still be added to it. A copy
 *  linked to another team, or one this account cannot read, is never relinked. Off by default (cloud downloads keep the stricter rule). */
export async function importLibrary(games: readonly (ParsedLibraryGame & { binding?: GameTeamBinding })[], access?: string | null | GameReadScope, allow = () => true, options: { linkReadable?: boolean } = {}): Promise<LibraryImportResult> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), result: LibraryImportResult = { added: 0, updated: 0, unchanged: 0, kept: 0, skippedActive: 0 };
    const activeRequest = store.get('active');
    activeRequest.onsuccess = () => {
      const activeId = snapshotGameId(activeRequest.result as Stored | undefined);
      for (const g of games) {
        const id = g.state.config.id, key = libraryKey(id);
        if (id === activeId) { result.skippedActive += 1; continue; }
        const existingBinding = store.get(gameTeamKey(id));
        existingBinding.onsuccess = () => {
          const old = existingBinding.result as GameTeamBinding | undefined;
          const verified = g.binding;
          if (verified && old && !sameGameBinding(old, verified)) { result.kept += 1; return; }
          if (!verified && (typeof access === 'object' && access !== null ? !canReadGame(access, id, old) : old && access !== undefined && old.userId !== access)) { result.kept += 1; return; }
          const get = store.get(key);
          get.onsuccess = () => {
            const existing = readLibraryRecord(get.result);
            const relink = !!verified && !old && !!get.result && options.linkReadable === true && typeof access === 'object' && access !== null && canReadGame(access, id, undefined);
            if (verified && !old && get.result && !relink) { result.kept += 1; return; } // unproven legacy bytes never acquire another account’s provenance
            let events: { id: string }[] | null = null;
            if (existing) { try { events = JSON.parse(existing.json).events ?? []; } catch { events = []; } }
            const decision = importDecision(events, g.state.events);
            const writes = decision === 'add' || decision === 'update';
            if (writes || relink) {
              if (!allow()) { tx.abort(); return; }
              if (verified && !old) store.put(storedGameBinding(id, verified), gameTeamKey(id));
              if (writes) store.put(libraryRecord(g.state, g.json, g.savedAt, old || verified ? undefined : savedDeviceTeamId(existing, g.state)), key);
            }
            if (options.linkReadable && verified && (old ? sameGameBinding(old, verified) : writes || relink)) result.linked = (result.linked ?? 0) + 1;
            result[decision === 'add' ? 'added' : decision === 'update' ? 'updated' : decision === 'unchanged' ? 'unchanged' : 'kept'] += 1;
          };
        };
      }
    };
    tx.oncomplete = () => resolve(result); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Games not imported.'));
  });
}
/** D-100 (#69): "Add this game to <team>", after the person confirmed it. Links one game this device holds (a library copy or the open
 *  game) that has no team link and that this account can read to the team, with the same rule as `importLibrary`'s relink. Nothing
 *  else is written: the plays, the library record and the slot stay as they are, and the game uploads at the next sync. A game linked
 *  to another account or team, one this account cannot read, or one that is not on this device is refused. Resolves true when the game
 *  was linked now, false when it already had this exact link. */
export async function linkGameToTeam(gameId: string, binding: GameTeamBinding, access: GameReadScope, allow = () => true): Promise<boolean> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots');
    let failure: Error | undefined, linked = false;
    const stop = (message: string) => { failure = new Error(message); tx.abort(); };
    const existing = store.get(gameTeamKey(gameId));
    existing.onsuccess = () => {
      const old = existing.result as GameTeamBinding | undefined;
      if (old) { if (!sameGameBinding(old, binding)) stop('This game is already linked to another account or team.'); return; }
      if (!canReadGame(access, gameId, undefined)) { stop('This account cannot add this game to a team.'); return; }
      const copy = store.get(libraryKey(gameId));
      copy.onsuccess = () => {
        const active = store.get('active');
        active.onsuccess = () => {
          if (!copy.result && snapshotGameId(active.result as Stored | undefined) !== gameId) { stop('This game is not on this device.'); return; }
          if (!allow()) { stop('The account or team access changed. Nothing was added.'); return; }
          store.put(storedGameBinding(gameId, binding), gameTeamKey(gameId));
          linked = true;
        };
      };
    };
    tx.oncomplete = () => resolve(linked); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Game not added to the team.'));
  });
}
/** v0.9.0 "Use the cloud game": replaces one library copy with the cloud's version the user chose (their own version was downloaded
 *  first). The game in the active slot is never written here: the app replaces it through its normal save, after asking. */
export async function replaceLibraryGame(state: GameState, binding?: GameTeamBinding, allow = () => true, expectedJson?: string): Promise<void> {
  const db = await database(), json = backupJson(state);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), request = store.get('active');
    let failure: Error | undefined;
    request.onsuccess = () => {
      const active = request.result as Stored | undefined;
      let activeId: unknown;
      try { activeId = active?.json ? JSON.parse(active.json)?.config?.id : undefined; } catch { activeId = undefined; }
      if (activeId === state.config.id) { failure = new LibraryRemoveError('This is the game open on this device.'); tx.abort(); return; }
      const id = state.config.id, put = () => {
        if (!allow()) { failure = new Error('The account or team access changed. Game not replaced.'); tx.abort(); return; }
        store.put(libraryRecord(state, json, new Date().toISOString()), libraryKey(id));
      };
      const write = () => {
        if (expectedJson === undefined) { put(); return; }
        const record = store.get(libraryKey(id));
        record.onsuccess = () => {
          if ((readLibraryRecord(record.result)?.json ?? '') !== expectedJson) {
            failure = new LibraryRemoveError('The copy on this device changed. Nothing was replaced.'); tx.abort(); return;
          }
          put();
        };
      };
      if (!binding) { write(); return; }
      const bound = store.get(gameTeamKey(id));
      const refuse = () => { failure = new LibraryRemoveError('An unrelated or unattributed game with this ID is already on this device.'); tx.abort(); };
      bound.onsuccess = () => {
        const prior = bound.result as GameTeamBinding | undefined;
        if (prior) { if (sameGameBinding(prior, binding)) write(); else refuse(); return; }
        const record = store.get(libraryKey(id));
        record.onsuccess = () => { if (record.result) refuse(); else { store.put(storedGameBinding(id, binding), gameTeamKey(id)); write(); } };
      };
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Game not replaced.'));
  });
}
export const cachedRuleTemplates = (projectUrl: string) =>
  read<LeagueProfile[]>('settings', `rule-templates:${projectUrl}`);
export async function cacheRuleTemplates(projectUrl: string, profiles: LeagueProfile[]): Promise<void> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put(profiles, `rule-templates:${projectUrl}`);
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}
export async function listProfiles(): Promise<LeagueProfile[]> { return readAll<LeagueProfile>('profiles'); }
/** Editing creates a new version; existing versions are never overwritten (games keep their own frozen snapshot anyway). */
export async function saveProfileVersion(profile: LeagueProfile): Promise<LeagueProfile> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('profiles', 'readwrite'), store = tx.objectStore('profiles'), request = store.getAll();
    let saved: LeagueProfile | undefined, failure: Error | undefined;
    request.onsuccess = () => {
      const existing = (request.result as LeagueProfile[]).filter(p => p.profileId === profile.profileId);
      const version = Math.max(profile.version - 1, 0, ...existing.map(p => p.version)) + 1;
      saved = { ...structuredClone(profile), version, savedAt: new Date().toISOString() };
      try { store.add(saved, `${saved.profileId}@${version}`); } catch (error) { failure = error as Error; tx.abort(); }
    };
    tx.oncomplete = () => resolve(saved!); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Profile not saved.'));
  });
}
export async function loadGlobals(defaults: GlobalDefaults): Promise<GlobalDefaults> { return { ...defaults, ...(await read<GlobalDefaults>('settings', 'globals')) }; }
export async function saveGlobals(globals: GlobalDefaults): Promise<void> {
  const db = await database();
  await new Promise<void>((resolve, reject) => { const tx = db.transaction('settings', 'readwrite'); tx.objectStore('settings').put(globals, 'globals'); tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error); });
}
/** Frozen capture of a prior-version slot, inside the NEW database only. Idempotent by content checksum (stable token). */
export async function captureArchive(json: string, schema: number, source: string): Promise<ArchiveEntry> {
  const db = await database(), checksum = fingerprint(json) + '-' + json.length;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('archive', 'readwrite'), store = tx.objectStore('archive'), request = store.get(checksum);
    let entry: ArchiveEntry | undefined;
    request.onsuccess = () => {
      entry = request.result as ArchiveEntry | undefined;
      if (!entry) { entry = { checksum, schema, capturedAt: new Date().toISOString(), json, source }; store.put(entry, checksum); }
    };
    tx.oncomplete = () => resolve(entry!); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Archive capture failed; the original database is untouched.'));
  });
}
export async function listArchive(): Promise<ArchiveEntry[]> { return readAll<ArchiveEntry>('archive'); }
/** Saved teams (v0.6). Keyed by teamId; unreadable records are skipped rather than failing the whole list. */
export async function listTeams(): Promise<Team[]> {
  const raw = await readAll<unknown>('teams');
  return raw.map(readTeam).filter((t): t is Team => t !== null).sort((a, b) => a.name.localeCompare(b.name) || a.createdAt.localeCompare(b.createdAt));
}

/** Account-scoped rows use array keys, never a team ID. They are not backup records. The create intent and team are one write. */
export interface AccountTeamCopy { kind: 'account-team-1'; userId: string; team: Team; createName?: string }
const accountTeamKey = (userId: string, teamId: string) => ['account-team-1', userId, teamId];
function parseAccountTeam(raw: unknown): AccountTeamCopy | null {
  const row = raw as Partial<AccountTeamCopy> | null;
  if (!row || row.kind !== 'account-team-1' || typeof row.userId !== 'string' || !row.userId) return null;
  const team = readTeam(row.team);
  return team ? { kind: row.kind, userId: row.userId, team, ...(typeof row.createName === 'string' && row.createName ? { createName: row.createName } : {}) } : null;
}
const teamSort = (a: Team, b: Team) => a.name.localeCompare(b.name) || a.createdAt.localeCompare(b.createdAt);
export async function accountTeamCopies(userId: string): Promise<AccountTeamCopy[]> {
  return (await readAll<unknown>('teams')).map(parseAccountTeam).filter((r): r is AccountTeamCopy => r?.userId === userId);
}
export async function visibleTeams(userId: string | null, historicalCloudIds: ReadonlySet<string>): Promise<Team[]> {
  const rows = await readAll<unknown>('teams');
  const copies = rows.map(parseAccountTeam).filter((r): r is AccountTeamCopy => r !== null);
  const protectedIds = new Set([...historicalCloudIds, ...copies.map(c => c.team.teamId)]);
  return [...rows.map(readTeam).filter((t): t is Team => !!t && !protectedIds.has(t.teamId)), ...copies.filter(c => c.userId === userId).map(c => c.team)].sort(teamSort);
}

type TeamMutation =
  | { kind: 'create'; userId: string | null; allow: () => boolean }
  | { kind: 'share'; userId: string; allow: () => boolean }
  | { kind: 'edit'; userId: string | null; expected: Team; allow: () => boolean }
  | { kind: 'cloud'; userId: string; expected?: Team | null; allow: () => boolean };

/** Recheck the saved target in the same transaction. A pull cannot replace a roster edited since it was read. */
export function writeScopedTeam(team: Team, mutation: TeamMutation, historicalCloudIds: ReadonlySet<string> = new Set()): Promise<boolean> {
  if (!readTeam(team)) return Promise.reject(new Error('This roster exceeds a limit or contains invalid data. The saved team was not changed.'));
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('teams', 'readwrite'), store = tx.objectStore('teams'), r = store.getAll();
    let changed = false;
    r.onsuccess = () => {
      if (!mutation.allow()) return;
      const rows = r.result as unknown[], copies = rows.map(parseAccountTeam).filter((x): x is AccountTeamCopy => x?.team.teamId === team.teamId);
      const own = copies.find(c => c.userId === mutation.userId), device = rows.map(readTeam).find(t => t?.teamId === team.teamId);
      const knownCloud = copies.length > 0 || historicalCloudIds.has(team.teamId);
      if (mutation.kind === 'create' && (knownCloud || device)) return;
      if (mutation.kind === 'share' && (knownCloud || !sameSavedTeam(device, team))) return;
      if (mutation.kind === 'edit' && !sameSavedTeam(own?.team ?? (!knownCloud ? device : null), mutation.expected)) return;
      if (mutation.kind === 'cloud' && mutation.expected !== undefined && !sameSavedTeam(own?.team, mutation.expected)) return;
      const createName = mutation.kind === 'create' || mutation.kind === 'share' ? team.name.trim() : own?.createName;
      if (mutation.userId && (mutation.kind !== 'edit' || own)) {
        store.put({ kind: 'account-team-1', userId: mutation.userId, team, ...(createName ? { createName } : {}) } satisfies AccountTeamCopy, accountTeamKey(mutation.userId, team.teamId));
      } else store.put(team, team.teamId);
      changed = true;
    };
    tx.oncomplete = () => resolve(changed); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Team not saved.'));
  }));
}

/**
 * D-107 (#144): the Server refused to create this account's new team because the account may not create cloud teams. Keep it on this
 * device, in one transaction: the account copy (still marked for creation, never in the cloud) becomes the Device_Team with the same ID
 * and content, and each game bound to it for this account loses that binding and becomes the team's device game (its library copy
 * names the team), with every play kept; a scheduled game one of them began from is Started with it (`planIds`, so the caller can
 * forget its Setup receipts). Nothing changes, and `kept` is false, when the copy is not a pending creation, a device team
 * already uses the ID, `historicalCloudIds` knows the ID from the Server, or `allow` fails.
 */
export function keepTeamOnDevice(userId: string, teamId: string, historicalCloudIds: ReadonlySet<string>, allow: () => boolean): Promise<{ kept: boolean; name: string; gameIds: string[]; planIds: string[] }> {
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(['teams', 'snapshots'], 'readwrite'), teams = tx.objectStore('teams'), snapshots = tx.objectStore('snapshots');
    const result = { kept: false, name: '', gameIds: [] as string[], planIds: [] as string[] };
    const copyKey = accountTeamKey(userId, teamId), copy = teams.get(copyKey), device = teams.get(teamId), bound = snapshots.getAll(gameTeamRange());
    bound.onsuccess = () => {
      const row = parseAccountTeam(copy.result);
      if (!row || row.userId !== userId || !row.createName || readTeam(device.result) || historicalCloudIds.has(teamId) || !allow()) return;
      const games = (bound.result as (GameTeamBinding & { kind?: string; gameId: string })[])
        .filter(b => b.kind === 'cloud-team-1' && b.userId === userId && b.teamId === teamId);
      // A scheduled game a kept game began from is Started with it in this same write, as a device start records it (v1.3.3 review).
      const starts = games.flatMap(b => b.prepared && b.prepared.link !== 'detached' ? [{ planId: b.prepared.planId, gameId: b.gameId }] : []);
      teams.put(readTeam(startPlans(row.team, starts)) ?? row.team, teamId);
      teams.delete(copyKey);
      result.kept = true; result.name = row.team.name; result.planIds = starts.map(s => s.planId);
      for (const b of games) {
        snapshots.delete(gameTeamKey(b.gameId));
        result.gameIds.push(b.gameId);
        const record = snapshots.get(libraryKey(b.gameId));
        record.onsuccess = () => {
          const rec = readLibraryRecord(record.result);
          if (rec) snapshots.put({ ...(record.result as object), deviceTeamId: teamId }, libraryKey(b.gameId));
        };
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('The team was not kept on this device.'));
  }));
}

/** D-107 (#144): the Device_Team a team became when it was kept on this device: a device team with the ID and no account copy of
 *  it for any account (sharing a device team keeps the device row next to the sharer's account copy, so that is never matched). */
function keptDeviceTeam(rows: readonly unknown[], teamId: string): Team | null {
  if (rows.some(r => parseAccountTeam(r)?.team.teamId === teamId)) return null;
  return rows.map(readTeam).find(t => t?.teamId === teamId) ?? null;
}

export function completeTeamCreate(userId: string, teamId: string): Promise<void> {
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('teams', 'readwrite'), store = tx.objectStore('teams'), k = accountTeamKey(userId, teamId), r = store.get(k);
    r.onsuccess = () => { const row = parseAccountTeam(r.result); if (row?.createName) store.put({ kind: row.kind, userId, team: row.team } satisfies AccountTeamCopy, k); };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Team sync status not saved.'));
  }));
}

/** Files are not a cloud write path: reject an entire import containing a shared/pending ID. */
export function deleteDeviceTeam(team: Team, historicalCloudIds: ReadonlySet<string>, allow: () => boolean): Promise<boolean> {
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('teams', 'readwrite'), store = tx.objectStore('teams'), r = store.getAll();
    let deleted = false;
    r.onsuccess = () => {
      const rows = r.result as unknown[];
      if (!allow() || historicalCloudIds.has(team.teamId) || rows.some(x => parseAccountTeam(x)?.team.teamId === team.teamId)) return;
      const current = rows.map(readTeam).find(t => t?.teamId === team.teamId);
      if (JSON.stringify(current) !== JSON.stringify(readTeam(team))) return;
      store.delete(team.teamId); deleted = true;
    };
    tx.oncomplete = () => resolve(deleted); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Team not deleted.'));
  }));
}

export function importDeviceTeams(incoming: readonly Team[], historicalCloudIds: ReadonlySet<string>, allow: () => boolean): Promise<MergePlan> {
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction('teams', 'readwrite'), store = tx.objectStore('teams'), r = store.getAll();
    let plan: MergePlan | undefined, failure: Error | undefined;
    r.onsuccess = () => {
      const rows = r.result as unknown[], known = new Set([...historicalCloudIds, ...rows.flatMap(x => { const c = parseAccountTeam(x); return c ? [c.team.teamId] : []; })]);
      if (!allow() || incoming.some(t => known.has(t.teamId))) {
        failure = new Error('Nothing imported. This file contains a shared team, or the account changed. Edit shared rosters in Teams.'); tx.abort(); return;
      }
      plan = planImport(rows.map(readTeam).filter((t): t is Team => t !== null), incoming);
      for (const team of plan.write) store.put(team, team.teamId);
    };
    tx.oncomplete = () => resolve(plan!); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Teams not imported.'));
  }));
}
function writeTeams(teams: readonly Team[], removeId?: string): Promise<void> {
  return database().then(db => new Promise<void>((resolve, reject) => {
    const tx = db.transaction('teams', 'readwrite'), store = tx.objectStore('teams');
    if (removeId !== undefined) store.delete(removeId);
    for (const team of teams) store.put(structuredClone(team), team.teamId);
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Team not saved.'));
  }));
}
export const saveTeam = (team: Team): Promise<void> => writeTeams([team]);
export const deleteTeam = (teamId: string): Promise<void> => writeTeams([], teamId);
/** Plans from the list read just before one write transaction; a concurrent edit in another tab between the two is last-writer-wins. */
export async function importTeams(incoming: readonly Team[]): Promise<MergePlan> {
  const plan = planImport(await listTeams(), incoming);
  if (plan.write.length) await writeTeams(plan.write);
  return plan;
}
/** v0.6 quick setup: last-used selections in the existing 'settings' store. Unreadable records read as null (normal setup). */
export async function loadQuickPrefs(): Promise<QuickPrefs | null> { return readQuickPrefs(await read<unknown>('settings', QUICK_PREFS_KEY)); }
export async function saveQuickPrefs(prefs: QuickPrefs): Promise<void> {
  const db = await database();
  await new Promise<void>((resolve, reject) => { const tx = db.transaction('settings', 'readwrite'); tx.objectStore('settings').put(structuredClone(prefs), QUICK_PREFS_KEY); tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Selections not remembered.')); });
}
