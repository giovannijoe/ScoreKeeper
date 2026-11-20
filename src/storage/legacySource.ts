// Read-only access to earlier versions' databases. Never upgrades, creates or writes them.
export const LEGACY_DB = 'diamond-ledger';        // v0.1–v0.3 (schema 1/2)
export const V04_DB = 'diamond-ledger-v3';       // v0.4 (schema 3)
export interface LegacySlot { revision: number; json: string }
export async function readLegacySlot(factory: IDBFactory | undefined = globalThis.indexedDB, name: string = LEGACY_DB): Promise<LegacySlot | null> {
  if (!factory) return null;
  if (typeof factory.databases === 'function') {
    try { const list = await factory.databases(); if (!list.some(d => d.name === name)) return null; } catch { /* fall through to guarded open */ }
  }
  return new Promise(resolve => {
    let request: IDBOpenDBRequest;
    try { request = factory.open(name, 1); } catch { resolve(null); return; }
    // If the database does not exist, abort the creating upgrade: nothing is created.
    request.onupgradeneeded = () => { try { request.transaction?.abort(); } catch { /* ignore */ } };
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('snapshots')) { db.close(); resolve(null); return; }
      const tx = db.transaction('snapshots', 'readonly'), get = tx.objectStore('snapshots').get('active');
      let value: LegacySlot | null = null;
      get.onsuccess = () => { const r = get.result as LegacySlot | undefined; if (r && typeof r.json === 'string') value = { revision: r.revision, json: r.json }; };
      tx.oncomplete = () => { db.close(); resolve(value); };
      tx.onabort = tx.onerror = () => { db.close(); resolve(null); };
    };
  });
}
