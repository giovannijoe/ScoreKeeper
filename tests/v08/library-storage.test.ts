// v0.8.0 game library storage: library copies live in the existing 'snapshots' store under 'game:<id>' (no database upgrade), and are
// written in the same transaction as the active slot. Deterministic IndexedDB protocol double (same approach as tests/v06/teams-storage.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { backupJson } from '../../src/domain/export.ts';
import { game, play } from '../v05/helpers.ts';
import { createGame } from '../../src/domain/engine.ts';
import type { GameState } from '../../src/domain/types.ts';
class Req { result: unknown; error: Error | null = null; onsuccess: (() => void) | null = null; onerror: (() => void) | null = null; onupgradeneeded: (() => void) | null = null; onblocked: (() => void) | null = null; }
class Db {
  stores = new Map<string, Map<string, unknown>>(); version = 0; queue: Tx[] = []; running = false; onversionchange: (() => void) | null = null; name: string;
  constructor(name: string) { this.name = name; }
  get objectStoreNames() { return { contains: (n: string) => this.stores.has(n) }; }
  createObjectStore(n: string) { this.stores.set(n, new Map()); }
  close() {}
  transaction(_names: string | string[], mode: string) { const tx = new Tx(this, mode); this.queue.push(tx); queueMicrotask(() => this.next()); return tx; }
  next() { if (this.running || !this.queue.length) return; this.running = true; this.queue.shift()!.start(); }
  finish() { this.running = false; queueMicrotask(() => this.next()); }
}
class Tx {
  aborted = false; staged = new Map<string, Map<string, unknown>>(); ops: (() => void)[] = []; error: Error | null = null;
  oncomplete: (() => void) | null = null; onabort: (() => void) | null = null; onerror: (() => void) | null = null;
  db: Db; mode: string; constructor(db: Db, mode: string) { this.db = db; this.mode = mode; }
  start() { this.staged = new Map([...this.db.stores].map(([k, v]) => [k, new Map(v)])); this.step(); }
  objectStore(name: string) {
    const op = <T>(fn: (store: Map<string, unknown>, r: Req) => T) => { const r = new Req(); this.ops.push(() => { fn(this.staged.get(name)!, r); }); return r; };
    return {
      get: (key: string) => op((s, r) => { r.result = structuredClone(s.get(key)); r.onsuccess?.(); }),
      getAll: () => op((s, r) => { r.result = structuredClone([...s.values()]); r.onsuccess?.(); }),
      put: (value: unknown, key: string) => op((s, r) => { s.set(key, structuredClone(value)); r.onsuccess?.(); }),
      add: (value: unknown, key: string) => op((s, r) => { if (s.has(key)) { this.error = new Error('ConstraintError'); this.abort(); return; } s.set(key, structuredClone(value)); r.onsuccess?.(); }),
      delete: (key: string) => op((s, r) => { s.delete(key); r.onsuccess?.(); }),
    };
  }
  step() { if (this.aborted) return; const op = this.ops.shift(); if (op) { op(); queueMicrotask(() => this.step()); } else { if (this.mode === 'readwrite') this.db.stores = this.staged; this.oncomplete?.(); this.db.finish(); } }
  abort() { if (this.aborted) return; this.aborted = true; queueMicrotask(() => { this.onabort?.(); this.db.finish(); }); }
}
const dbs = new Map<string, Db>();
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: { open: (name: string, version: number) => {
  const r = new Req();
  queueMicrotask(() => {
    let db = dbs.get(name); if (!db) { db = new Db(name); dbs.set(name, db); }
    if (db.version < version) { r.result = db; r.onupgradeneeded?.(); db.version = version; } else if (db.version > version) { r.error = new Error('VersionError'); r.onerror?.(); return; }
    r.result = db; r.onsuccess?.();
  });
  return r;
} } });
// A genuine v0.7.2 database (version 2, five stores) with an active game that was saved before v0.8.0 (no library copy yet).
const s0 = play(game(), '1B');
const v072 = new Db('diamond-ledger-v4'); v072.version = 2;
for (const n of ['snapshots', 'profiles', 'archive', 'settings', 'teams']) v072.createObjectStore(n);
const activeRecord = { revision: 4, json: backupJson(s0) };
v072.stores.get('snapshots')!.set('active', activeRecord);
dbs.set('diamond-ledger-v4', v072);
const p = await import('../../src/storage/persistence.ts');
const other = (id: string): GameState => { const r = createGame({ ...game().config, id, opponent: `Opp ${id}` }); if (!r.ok) throw Error(r.error.message); return r.state; };
const keys = () => [...v072.stores.get('snapshots')!.keys()].sort();

test('opening a v0.7.2 database: no upgrade, the active game loads, and the library lists nothing yet', async () => {
  const loaded = await p.loadGame();
  assert.equal(v072.version, 2, 'v0.8.0 needs no database upgrade');
  assert.equal(loaded.revision, 4); assert.equal(loaded.state!.config.id, s0.config.id);
  assert.deepEqual(await p.listLibrary(), []);
  assert.deepEqual(v072.stores.get('snapshots')!.get('active'), activeRecord, 'reading changes nothing');
});

test('saving the active game also writes its library copy in the same transaction', async () => {
  const s1 = play(s0, 'K');
  assert.equal(await p.saveGame(s1, 4), 5);
  assert.deepEqual(keys(), ['active', `game:${s0.config.id}`]);
  const [record] = await p.listLibrary();
  assert.equal(record.gameId, s0.config.id); assert.equal(record.json, backupJson(s1)); assert.equal(record.status, 'active'); assert.equal(record.result, 'live');
  assert.equal((v072.stores.get('snapshots')!.get('active') as { json: string }).json, record.json, 'the copy matches the active slot exactly');
});

test('a stale save writes nothing: neither the active slot nor the library', async () => {
  const before = structuredClone([...v072.stores.get('snapshots')!]);
  await assert.rejects(p.saveGame(play(s0, 'BB'), 4), p.StaleStorageError);
  assert.deepEqual([...v072.stores.get('snapshots')!], before);
});

test('starting another game keeps the replaced game in the library (its latest saved state)', async () => {
  const replaced = (v072.stores.get('snapshots')!.get('active') as { json: string }).json;
  const next = other('second-game');
  assert.equal(await p.saveGame(next, 5), 6);
  assert.deepEqual(keys(), ['active', 'game:second-game', `game:${s0.config.id}`].sort());
  const list = await p.listLibrary();
  assert.equal(list.find(r => r.gameId === s0.config.id)!.json, replaced);
  assert.equal(list.find(r => r.gameId === 'second-game')!.opponent, 'Opp second-game');
});

test('removing: a past game is deleted; the game in the active slot is refused; other records are untouched', async () => {
  const profilesBefore = structuredClone([...v072.stores.get('profiles')!]);
  await assert.rejects(p.removeFromLibrary('second-game'), p.LibraryRemoveError);
  assert.ok(keys().includes('game:second-game'));
  await p.removeFromLibrary(s0.config.id);
  assert.deepEqual(keys(), ['active', 'game:second-game']);
  assert.deepEqual([...v072.stores.get('profiles')!], profilesBefore);
  await p.removeFromLibrary('never-saved'); // removing an unknown id is a no-op
  assert.deepEqual(keys(), ['active', 'game:second-game']);
});

test('unreadable library records are skipped, never repaired or deleted', async () => {
  v072.stores.get('snapshots')!.set('game:broken', { kind: 'diamond-ledger-library-1', gameId: 'broken' });
  const list = await p.listLibrary();
  assert.deepEqual(list.map(r => r.gameId), ['second-game']);
  assert.ok(v072.stores.get('snapshots')!.has('game:broken'));
  assert.equal((await p.loadGame()).state!.config.id, 'second-game', 'the active slot still loads');
});


test('a device team association survives scoring and switching games, and is dropped for a different setup', async () => {
  const { revision } = await p.loadGame();
  const first = other('bound-device-game');
  const scored = play(first, '1B');
  const stored = async () => (await p.listLibrary()).find(row => row.gameId === first.config.id);
  await p.saveGame(first, revision, undefined, undefined, 'device-team');
  await p.saveGame(scored, revision + 1);
  assert.equal((await stored())?.deviceTeamId, 'device-team');
  await p.saveGame(other('new-quick-game'), revision + 2);
  assert.equal((await stored())?.deviceTeamId, 'device-team');
  const extended = play(scored, 'K');
  await p.importLibrary([{ state: extended, json: backupJson(extended), savedAt: '2026-12-20' }]);
  assert.equal((await stored())?.deviceTeamId, 'device-team');
  const replacement = createGame({ ...first.config, opponent: 'Different setup' });
  assert.ok(replacement.ok);
  await p.saveGame(replacement.state, revision + 3);
  assert.equal((await stored())?.deviceTeamId, undefined);
});
