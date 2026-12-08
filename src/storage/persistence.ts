// Schema-4 (v0.5) storage in its own database. The v0.4 database `diamond-ledger-v3` and the original v0.1–v0.3 `diamond-ledger` are never opened for writing here.
import { backupJson, importBackup } from '../domain/export.ts';
import { fingerprint } from '../domain/profiles.ts';
import type { GlobalDefaults, LeagueProfile } from '../domain/profiles.ts';
import { planImport, readTeam } from '../domain/teams.ts';
import { QUICK_PREFS_KEY, readQuickPrefs } from '../domain/quickSetup.ts';
import type { QuickPrefs } from '../domain/quickSetup.ts';
import type { MergePlan, Team } from '../domain/teams.ts';
import type { GameState } from '../domain/types.ts';
import { importDecision, libraryKey, libraryRecord, readLibraryRecord } from '../domain/library.ts';
import type { LibraryImportResult, LibraryRecord, ParsedLibraryGame } from '../domain/library.ts';

export const DB_NAME = 'diamond-ledger-v4';
// DB version 2 (v0.6) adds the 'teams' store. Upgrading only creates the missing store; existing records are never touched.
const DB_VERSION = 2;
const STORES = ['snapshots', 'profiles', 'archive', 'settings', 'teams'] as const;
/** The active slot. v0.8.1: after Discard it holds `json: null` with a higher revision, so the revision never goes back (the stale-tab checks rely on that). */
interface Stored { revision: number; json: string | null }
export interface GameTeamBinding { userId: string; teamId: string }
const gameTeamKey = (gameId: string) => `cloud-team:${gameId}`;
export const gameTeamBinding = (gameId: string): Promise<GameTeamBinding | undefined> => read('snapshots', gameTeamKey(gameId));
export async function gameTeamAssignments(userId: string): Promise<Map<string, string>> {
  const rows = await readAll<GameTeamBinding & { kind?: string; gameId: string }>('snapshots');
  return new Map(rows.filter(r => r.kind === 'cloud-team-1' && r.userId === userId).map(r => [r.gameId, r.teamId]));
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
function readAll<T>(store: string): Promise<T[]> {
  return database().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readonly'), request = tx.objectStore(store).getAll();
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
/** One durable transaction with revision compare-and-set.
 *  v0.8.0: the same transaction also keeps the game library current. The saved game gets (or refreshes) its library copy, and a
 *  different game being replaced in the active slot keeps its latest copy there, so starting a new game or restoring a backup never
 *  loses the previous one. Library records sit in the same store under 'game:<id>' keys: no database upgrade, and older versions ignore them. */
export async function saveGame(state: GameState, expectedRevision: number, binding?: GameTeamBinding): Promise<number> {
  const db = await database(); const json = backupJson(state);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'); const store = tx.objectStore('snapshots'); const request = store.get('active');
    let failure: Error | undefined;
    request.onsuccess = () => {
      try {
        const previous = request.result as Stored | undefined;
        const before = previous !== undefined && previous.json !== null ? validateStored(previous) : undefined;
        if ((previous?.revision ?? 0) !== expectedRevision) throw new StaleStorageError();
        const savedAt = new Date().toISOString();
        if (binding) {
          const key = gameTeamKey(state.config.id), existing = store.get(key);
          existing.onsuccess = () => {
            const old = existing.result as GameTeamBinding | undefined;
            if (old && (old.userId !== binding.userId || old.teamId !== binding.teamId)) { failure = new Error('This game is already linked to another account or team.'); tx.abort(); }
            else if (!old) store.put({ ...binding, kind: 'cloud-team-1', gameId: state.config.id }, key);
          };
        }
        if (before && previous?.json && before.config.id !== state.config.id) store.put(libraryRecord(before, previous.json, savedAt), libraryKey(before.config.id));
        store.put(libraryRecord(state, json, savedAt), libraryKey(state.config.id));
        store.put({ revision: expectedRevision + 1, json } satisfies Stored, 'active');
      } catch (error) { failure = error instanceof Error ? error : new Error('Save failed.'); tx.abort(); }
    };
    tx.oncomplete = () => resolve(expectedRevision + 1);
    tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Save failed. Your latest game is NOT saved.'));
  });
}
/** v0.8.0 game library: every game saved on this device since v0.8.0 (unreadable records are skipped, never repaired). */
export async function listLibrary(userId?: string | null): Promise<LibraryRecord[]> {
  const all = await readAll<unknown>('snapshots');
  const scoped = new Map(all.flatMap(raw => {
    const row = raw as { kind?: string; gameId: string; userId: string };
    return row?.kind === 'cloud-team-1' ? [[row.gameId, row.userId] as const] : [];
  }));
  return all.map(readLibraryRecord).filter((r): r is LibraryRecord => r !== null && (userId === undefined || !scoped.has(r.gameId) || scoped.get(r.gameId) === userId));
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
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Game not removed.'));
  });
}
/** v0.8.1 Discard: deletes a game from this device. Its library copy goes, and when it is the game in the active slot the slot is emptied
 *  too (compare-and-set on the slot's revision, so a game another tab saved since is never deleted). The emptied slot keeps a higher
 *  revision, never a lower one. Returns the slot's new revision when it was emptied, else null. */
export async function discardGame(gameId: string, expectedRevision: number): Promise<number | null> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), request = store.get('active');
    let failure: Error | undefined, cleared: number | null = null;
    request.onsuccess = () => {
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
export async function importLibrary(games: readonly ParsedLibraryGame[], userId?: string | null): Promise<LibraryImportResult> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), result: LibraryImportResult = { added: 0, updated: 0, unchanged: 0, kept: 0, skippedActive: 0 };
    const activeRequest = store.get('active');
    activeRequest.onsuccess = () => {
      const active = activeRequest.result as Stored | undefined;
      let activeId: unknown;
      try { activeId = active?.json ? JSON.parse(active.json)?.config?.id : undefined; } catch { activeId = undefined; }
      for (const g of games) {
        const key = libraryKey(g.state.config.id);
        if (g.state.config.id === activeId) { result.skippedActive += 1; continue; }
        const getRecord = () => {
          const get = store.get(key);
          get.onsuccess = () => {
          const existing = readLibraryRecord(get.result);
          let events: { id: string }[] | null = null;
          if (existing) { try { events = JSON.parse(existing.json).events ?? []; } catch { events = []; } }
          const decision = importDecision(events, g.state.events);
          if (decision === 'add' || decision === 'update') store.put(libraryRecord(g.state, g.json, g.savedAt), key);
            result[decision === 'add' ? 'added' : decision === 'update' ? 'updated' : decision === 'unchanged' ? 'unchanged' : 'kept'] += 1;
          };
        };
        if (userId === undefined) getRecord();
        else {
          const binding = store.get(gameTeamKey(g.state.config.id));
          binding.onsuccess = () => { if (binding.result && binding.result.userId !== userId) result.kept += 1; else getRecord(); };
        }
      }
    };
    tx.oncomplete = () => resolve(result); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Games not imported.'));
  });
}
/** v0.9.0 "Use the cloud game": replaces one library copy with the cloud's version the user chose (their own version was downloaded
 *  first). The game in the active slot is never written here: the app replaces it through its normal save, after asking. */
export async function replaceLibraryGame(state: GameState): Promise<void> {
  const db = await database(), json = backupJson(state);
  return new Promise((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots'), request = store.get('active');
    let failure: Error | undefined;
    request.onsuccess = () => {
      const active = request.result as Stored | undefined;
      let activeId: unknown;
      try { activeId = active?.json ? JSON.parse(active.json)?.config?.id : undefined; } catch { activeId = undefined; }
      if (activeId === state.config.id) { failure = new LibraryRemoveError('This is the game open on this device.'); tx.abort(); return; }
      store.put(libraryRecord(state, json, new Date().toISOString()), libraryKey(state.config.id));
    };
    tx.oncomplete = () => resolve(); tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Game not replaced.'));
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
      const same = (a: Team | undefined | null, b: Team | undefined | null) => JSON.stringify(readTeam(a)) === JSON.stringify(readTeam(b));
      if (mutation.kind === 'create' && (knownCloud || device)) return;
      if (mutation.kind === 'share' && (knownCloud || !same(device, team))) return;
      if (mutation.kind === 'edit' && !same(own?.team ?? (!knownCloud ? device : null), mutation.expected)) return;
      if (mutation.kind === 'cloud' && mutation.expected !== undefined && !same(own?.team, mutation.expected)) return;
      const createName = mutation.kind === 'create' || mutation.kind === 'share' ? team.name.trim() : own?.createName;
      if (mutation.userId && (mutation.kind !== 'edit' || own)) {
        store.put({ kind: 'account-team-1', userId: mutation.userId, team, ...(createName ? { createName } : {}) } satisfies AccountTeamCopy, accountTeamKey(mutation.userId, team.teamId));
      } else store.put(team, team.teamId);
      changed = true;
    };
    tx.oncomplete = () => resolve(changed); tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Team not saved.'));
  }));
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
