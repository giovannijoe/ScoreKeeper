// Deterministic IndexedDB protocol double for Node tests (same approach as tests/v06 and tests/v08): transactions run one at a time,
// writes are staged and applied only when the transaction completes, and an abort discards them.
const dbKey = (key: string | string[]) => Array.isArray(key) ? '\0' + JSON.stringify(key) : key;
class Req { result: unknown; error: Error | null = null; onsuccess: (() => void) | null = null; onerror: (() => void) | null = null; onupgradeneeded: (() => void) | null = null; onblocked: (() => void) | null = null; }
export class FakeDb {
  stores = new Map<string, Map<string, unknown>>(); version = 0; queue: FakeTx[] = []; running = false; onversionchange: (() => void) | null = null; name: string;
  constructor(name: string) { this.name = name; }
  get objectStoreNames() { return { contains: (n: string) => this.stores.has(n) }; }
  createObjectStore(n: string) { this.stores.set(n, new Map()); }
  close() {}
  transaction(_names: string | string[], mode: string) { const tx = new FakeTx(this, mode); this.queue.push(tx); queueMicrotask(() => this.next()); return tx; }
  next() { if (this.running || !this.queue.length) return; this.running = true; this.queue.shift()!.start(); }
  finish() { this.running = false; queueMicrotask(() => this.next()); }
}
export class FakeTx {
  aborted = false; staged = new Map<string, Map<string, unknown>>(); ops: (() => void)[] = []; error: Error | null = null;
  oncomplete: (() => void) | null = null; onabort: (() => void) | null = null; onerror: (() => void) | null = null;
  db: FakeDb; mode: string; constructor(db: FakeDb, mode: string) { this.db = db; this.mode = mode; }
  start() { this.staged = new Map([...this.db.stores].map(([k, v]) => [k, new Map(v)])); this.step(); }
  objectStore(name: string) {
    const op = (fn: (store: Map<string, unknown>, r: Req) => void) => { const r = new Req(); this.ops.push(() => { fn(this.staged.get(name)!, r); }); return r; };
    const write = (fn: (store: Map<string, unknown>, r: Req) => void) => op((s, r) => { if (this.mode !== 'readwrite') throw new Error('ReadOnlyError'); fn(s, r); });
    return {
      get: (key: string | string[]) => op((s, r) => { r.result = structuredClone(s.get(dbKey(key))); r.onsuccess?.(); }),
      getAll: () => op((s, r) => { r.result = structuredClone([...s.values()]); r.onsuccess?.(); }),
      getAllKeys: () => op((s, r) => { r.result = [...s.keys()]; r.onsuccess?.(); }),
      put: (value: unknown, key: string | string[]) => write((s, r) => { s.set(dbKey(key), structuredClone(value)); r.onsuccess?.(); }),
      // Array keys delete as real IndexedDB does (D-107 deletes an account team copy, whose key is an array).
      delete: (key: string | string[]) => write((s, r) => { s.delete(dbKey(key)); r.onsuccess?.(); }),
    };
  }
  step() { if (this.aborted) return; const op = this.ops.shift(); if (op) { op(); queueMicrotask(() => this.step()); } else { if (this.mode === 'readwrite') this.db.stores = this.staged; this.oncomplete?.(); this.db.finish(); } }
  abort() { if (this.aborted) return; this.aborted = true; queueMicrotask(() => { this.onabort?.(); this.db.finish(); }); }
}
/** Installs a fresh fake `indexedDB` and returns its databases by name (so tests can check which databases were opened). */
export function installFakeIndexedDb(): Map<string, FakeDb> {
  const dbs = new Map<string, FakeDb>();
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: (name: string, version: number) => {
    const r = new Req();
    queueMicrotask(() => {
      let db = dbs.get(name); if (!db) { db = new FakeDb(name); dbs.set(name, db); }
      if (db.version < version) { r.result = db; r.onupgradeneeded?.(); db.version = version; } else if (db.version > version) { r.error = new Error('VersionError'); r.onerror?.(); return; }
      r.result = db; r.onsuccess?.();
    });
    return r;
  } } });
  return dbs;
}
