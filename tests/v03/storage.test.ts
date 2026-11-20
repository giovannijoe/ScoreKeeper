import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, DEFAULT_POLICY, proposePlay, transition } from '../../src/frozen/v03/domain/engine.ts';
import { createGame as createLegacy, DEFAULT_POLICY as LEGACY_POLICY } from '../../src/frozen/v03/domain/legacy-engine.ts';
import { backupJson } from '../../src/frozen/v03/domain/export.ts';
import { CorruptStorageError, loadGame, saveGame, StaleStorageError } from '../../src/frozen/v03/storage/persistence.ts';
import type { GameState } from '../../src/frozen/v03/domain/types.ts';

// A deterministic IndexedDB protocol double, not a substitute for the real-browser field plan.
class RequestDouble {
  result: unknown;
  error: Error | null = null;
  onsuccess: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onupgradeneeded: (() => void) | null = null;
  onblocked: (() => void) | null = null;
}
class DatabaseDouble {
  records = new Map<string, unknown>();
  queue: TransactionDouble[] = [];
  running = false; failWrites = false;
  onversionchange: (() => void) | null = null;
  createObjectStore() {}
  close() {}
  transaction(_store: string, mode: string) {
    const tx = new TransactionDouble(this, mode);
    this.queue.push(tx); queueMicrotask(() => this.next()); return tx;
  }
  next() {
    if (this.running || !this.queue.length) return;
    this.running = true; const tx = this.queue.shift()!; tx.start();
  }
  finish() { this.running = false; queueMicrotask(() => this.next()); }
}
class TransactionDouble {
  db: DatabaseDouble; mode: string; aborted = false; started = false;
  staged = new Map<string, unknown>(); operations: (() => void)[] = [];
  error: Error | null = null;
  oncomplete: (() => void) | null = null;
  onabort: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(db: DatabaseDouble, mode: string) { this.db = db; this.mode = mode; }
  start() { this.started = true; this.staged = new Map(this.db.records); this.step(); }
  objectStore() {
    return {
      get: (key: string) => {
        const request = new RequestDouble();
        this.operations.push(() => { request.result = structuredClone(this.staged.get(key)); request.onsuccess?.(); }); return request;
      },
      put: (value: unknown, key: string) => {
        const request = new RequestDouble();
        this.operations.push(() => {
          if (this.db.failWrites) { this.error = new Error('Quota exceeded'); this.abort(); return; }
          this.staged.set(key, structuredClone(value)); request.onsuccess?.();
        }); return request;
      },
    };
  }
  step() {
    if (this.aborted) return;
    const operation = this.operations.shift();
    if (operation) { operation(); queueMicrotask(() => this.step()); }
    else { if (this.mode === 'readwrite') this.db.records = this.staged; this.oncomplete?.(); this.db.finish(); }
  }
  abort() {
    if (this.aborted) return;
    this.aborted = true;
    queueMicrotask(() => { this.onabort?.(); this.db.finish(); });
  }
}
const db = new DatabaseDouble();
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
  open: () => {
    const request = new RequestDouble(); request.result = db;
    queueMicrotask(() => { request.onupgradeneeded?.(); request.onsuccess?.(); }); return request;
  },
} });
function game(): GameState {
  const result = createGame({ id: 'storage-game', teamName: 'Sluggers', opponent: 'Owls', date: '2026-11-15', side: 'away',
    roster: [{ id: 'm', name: 'Mike', number: '12' }], rules: { innings: 7, runCap: 5, openLastInning: false, outsPerHalf: 3 }, policy: DEFAULT_POLICY });
  if (!result.ok) throw new Error(result.error.message); return result.state;
}
function single(s: GameState, eventId: string): GameState {
  const p = proposePlay(s, '1B', eventId); const result = transition(s, { type: 'play', outcome: '1B', batterId: p.batterId, movements: p.movements, scoringOrder: p.scoringOrder, eventId, expectedVersion: s.version, at: '2026-11-15T15:00:00Z' });
  if (!result.ok) throw new Error(result.error.message); return result.state;
}

test('IndexedDB adapter: full snapshot reload, serialized two-tab CAS, failure and corrupt-record protection', async t => {
  db.records.clear();
  await t.test('empty slot starts revision zero', async () => assert.deepEqual(await loadGame(), { state: null, revision: 0 }));
  const initial = game();
  await t.test('full frozen config and event log save/replay on reload', async () => {
    assert.equal(await saveGame(initial, 0), 1);
    const s = single(initial, 'persisted-play'); assert.equal(await saveGame(s, 1), 2);
    const loaded = await loadGame(); assert.equal(loaded.revision, 2); assert.deepEqual(loaded.state, s); assert.ok(Object.isFrozen(loaded.state!.config.rules));
  });
  await t.test('two concurrent writers from the same revision permit exactly one winner', async () => {
    const first = single(initial, 'tab-a'); const second = single(initial, 'tab-b');
    const attempts = await Promise.allSettled([saveGame(first, 2), saveGame(second, 2)]);
    assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1);
    const rejected = attempts.find(r => r.status === 'rejected'); assert.ok(rejected && rejected.status === 'rejected' && rejected.reason instanceof StaleStorageError);
    const loaded = await loadGame(); assert.equal(loaded.revision, 3); assert.deepEqual(loaded.state, first);
  });
  await t.test('quota failure rejects, does not advance revision, and preserves prior persisted state', async () => {
    db.failWrites = true; const before = await loadGame();
    await assert.rejects(saveGame(initial, 3), /Quota/); db.failWrites = false;
    assert.deepEqual(await loadGame(), before);
  });
  await t.test('legacy schema1 slot loads without promotion and permits deliberate strict replacement at same CAS revision', async () => {
    const legacy = createLegacy({ ...initial.config, policy: LEGACY_POLICY }); if (!legacy.ok) throw Error(legacy.error.message);
    const json = backupJson(legacy.state); db.records.set('active', { revision: 3, json });
    const loaded = await loadGame(); assert.deepEqual(loaded.state, legacy.state); assert.equal(backupJson(loaded.state!), json);
    assert.equal(await saveGame(initial, 3), 4); const replacement = await loadGame(); assert.equal(replacement.revision, 4); assert.equal(replacement.state!.config.policy.sacrifices, 'official-v2');
  });
  await t.test('corrupt stored history is never silently overwritten by a new game', async () => {
    db.records.set('active', { revision: 3, json: '{"schemaVersion":1,"config":{},"events":[]}' });
    await assert.rejects(loadGame(), CorruptStorageError); await assert.rejects(saveGame(initial, 3), CorruptStorageError);
    assert.equal((db.records.get('active') as { revision: number }).revision, 3);
  });
});
