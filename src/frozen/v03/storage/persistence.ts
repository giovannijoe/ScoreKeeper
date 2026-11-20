import { backupJson, importBackup } from '../domain/export.ts';
import type { GameState } from '../domain/types.ts';

const DB_NAME = 'diamond-ledger';
const STORE = 'snapshots';
interface Stored { revision: number; json: string }
export class StaleStorageError extends Error {
  constructor() { super('Another tab saved a newer game. This session is read-only: export your unsaved backup, then reload.'); }
}
export class CorruptStorageError extends Error {}
function validateStored(stored: Stored): GameState {
  if (!stored || typeof stored !== 'object') throw new CorruptStorageError('Invalid stored record. Local data has not been overwritten.');
  if (!Number.isSafeInteger(stored.revision) || stored.revision < 1 || typeof stored.json !== 'string') throw new CorruptStorageError('Invalid stored record. Local data has not been overwritten.');
  const restored = importBackup(stored.json);
  if (!restored.ok) throw new CorruptStorageError(`Saved history failed replay: ${restored.error.message}. Local data has not been overwritten.`);
  return restored.state;
}
let dbPromise: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('IndexedDB is unavailable. Your game is NOT saved.')); return; }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); dbPromise = undefined; };
      resolve(db);
    };
    request.onerror = () => { dbPromise = undefined; reject(request.error ?? new Error('Cannot open local game storage.')); };
    request.onblocked = () => { dbPromise = undefined; reject(new Error('Local storage is blocked by another tab. Close other scorekeeper tabs.')); };
  });
  return dbPromise;
}
export async function loadGame(): Promise<{ state: GameState | null; revision: number }> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly'); const request = tx.objectStore(STORE).get('active');
    let result: { state: GameState | null; revision: number } = { state: null, revision: 0 };
    request.onsuccess = () => {
      const stored = request.result as Stored | undefined;
      if (stored === undefined) return;
      try { result = { state: validateStored(stored), revision: stored.revision }; }
      catch (error) { tx.abort(); reject(error); }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('Unable to read local game.'));
  });
}
export async function saveGame(state: GameState, expectedRevision: number): Promise<number> {
  const db = await database(); const json = backupJson(state);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite'); const store = tx.objectStore(STORE); const request = store.get('active');
    let failure: Error | undefined;
    request.onsuccess = () => {
      try {
        const previous = request.result as Stored | undefined;
        if (previous !== undefined) validateStored(previous);
        if ((previous?.revision ?? 0) !== expectedRevision) throw new StaleStorageError();
        store.put({ revision: expectedRevision + 1, json } satisfies Stored, 'active');
      } catch (error) { failure = error instanceof Error ? error : new Error('Save failed.'); tx.abort(); }
    };
    tx.oncomplete = () => resolve(expectedRevision + 1);
    tx.onabort = tx.onerror = () => reject(failure ?? tx.error ?? new Error('Save failed. Your latest game is NOT saved.'));
  });
}
