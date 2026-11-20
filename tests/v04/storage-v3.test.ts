import test from 'node:test';
import assert from 'node:assert/strict';
import { backupJson } from '../../src/frozen/v04/domain/export.ts';
import { SEED_PROFILES } from '../../src/frozen/v04/domain/profiles.ts';
import { readLegacySlot } from '../../src/frozen/v04/storage/legacySource.ts';
import { SaveController } from '../../src/frozen/v04/storage/saveController.ts';
import { OperationLock } from '../../src/frozen/v04/storage/operationLock.ts';
import { restoreFile } from '../../src/frozen/v04/storage/restore.ts';
import { game, play } from './helpers.ts';
import type { GameState } from '../../src/frozen/v04/domain/types.ts';

// Deterministic multi-store IndexedDB protocol double (not browser durability evidence; see the real-browser smoke test).
class Req { result: unknown; error: Error | null = null; transaction: Tx | null = null; onsuccess: (() => void) | null = null; onerror: (() => void) | null = null; onupgradeneeded: (() => void) | null = null; onblocked: (() => void) | null = null; }
class Db {
  stores = new Map<string, Map<string, unknown>>(); version = 0; queue: Tx[] = []; running = false; failWrites = false; onversionchange: (() => void) | null = null;
  name: string; constructor(name: string) { this.name = name; }
  get objectStoreNames() { return { contains: (n: string) => this.stores.has(n) }; }
  createObjectStore(n: string) { this.stores.set(n, new Map()); }
  close() {}
  transaction(names: string | string[], mode: string) { const tx = new Tx(this, mode); this.queue.push(tx); queueMicrotask(() => this.next()); return tx; }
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
      put: (value: unknown, key: string) => op((s, r) => { if (this.db.failWrites) { this.error = new Error('Quota exceeded'); this.abort(); return; } s.set(key, structuredClone(value)); r.onsuccess?.(); }),
      add: (value: unknown, key: string) => op((s, r) => { if (s.has(key)) { this.error = new Error('ConstraintError'); this.abort(); return; } s.set(key, structuredClone(value)); r.onsuccess?.(); }),
    };
  }
  step() { if (this.aborted) return; const op = this.ops.shift(); if (op) { op(); queueMicrotask(() => this.step()); } else { if (this.mode === 'readwrite') this.db.stores = this.staged; this.oncomplete?.(); this.db.finish(); } }
  abort() { if (this.aborted) return; this.aborted = true; queueMicrotask(() => { this.onabort?.(); this.db.finish(); }); }
}
const dbs = new Map<string, Db>(); let upgradesAborted = 0;
const factory = {
  databases: async () => [...dbs.values()].map(d => ({ name: d.name, version: d.version })),
  open: (name: string, version: number) => {
    const r = new Req();
    queueMicrotask(() => {
      let db = dbs.get(name); const creating = !db;
      if (!db) db = new Db(name);
      if (db.version < version) {
        const tx = new Tx(db, 'versionchange'); r.transaction = tx; let aborted = false; tx.abort = () => { aborted = true; };
        r.result = db; r.onupgradeneeded?.();
        if (aborted) { upgradesAborted++; r.error = new Error('AbortError'); r.onerror?.(); return; }
        db.version = version; if (creating) dbs.set(name, db);
      } else if (db.version > version) { r.error = new Error('VersionError'); r.onerror?.(); return; }
      r.result = db; r.onsuccess?.();
    });
    return r;
  },
};
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
const persistence = await import('../../src/frozen/v04/storage/persistence.ts');

test('A01/A26/A27 v3 storage: separate database, CAS, quota failure, profiles never overwritten, idempotent archive, original DB untouched', async t => {
  await t.test('legacy reader never creates the original database when it does not exist', async () => {
    const before = upgradesAborted;
    const noDatabases = { ...factory, databases: undefined } as unknown as IDBFactory;
    assert.equal(await readLegacySlot(noDatabases), null); assert.equal(dbs.has('diamond-ledger'), false); assert.equal(upgradesAborted, before + 1, 'creating upgrade aborted');
    assert.equal(await readLegacySlot(factory as unknown as IDBFactory), null);
  });
  const s0 = game();
  await t.test('empty v3 slot starts at revision 0; save/load round-trips; stale writer loses', async () => {
    assert.deepEqual(await persistence.loadGame(), { state: null, revision: 0 });
    assert.equal(await persistence.saveGame(s0, 0), 1);
    const a = play(s0, '1B'), b = play(s0, 'K');
    const results = await Promise.allSettled([persistence.saveGame(a, 1), persistence.saveGame(b, 1)]);
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
    assert.ok(results.some(r => r.status === 'rejected' && r.reason instanceof persistence.StaleStorageError));
    const loaded = await persistence.loadGame(); assert.equal(loaded.revision, 2); assert.deepEqual(loaded.state!.view, a.view);
    assert.equal(dbs.has('diamond-ledger-v3'), true); assert.equal(dbs.has('diamond-ledger'), false);
  });
  await t.test('quota failure keeps the prior durable state', async () => {
    const db = dbs.get('diamond-ledger-v3')!; db.failWrites = true; const before = await persistence.loadGame();
    await assert.rejects(persistence.saveGame(play(s0, 'BB'), 2), /Quota/); db.failWrites = false;
    assert.deepEqual((await persistence.loadGame()).revision, before.revision);
  });
  await t.test('profile edits create new versions; existing versions are never overwritten', async () => {
    const seed = SEED_PROFILES[1];
    const v2 = await persistence.saveProfileVersion({ ...seed, version: seed.version + 1, name: seed.name });
    const v3 = await persistence.saveProfileVersion({ ...seed, version: seed.version + 1, gameplay: { ...seed.gameplay, roeEnabled: true } });
    assert.equal(v2.version, 2); assert.equal(v3.version, 3, 'a stale version number still produces a NEW version');
    const all = await persistence.listProfiles(); assert.equal(all.filter(p => p.profileId === seed.profileId).length, 2);
    assert.equal(all.find(p => p.version === 2)!.gameplay.roeEnabled, false);
  });
  await t.test('archive capture is idempotent by checksum and lives only in the new database', async () => {
    const json = '{"schemaVersion":2,"config":{},"events":[]}';
    const a = await persistence.captureArchive(json, 2, 'test'), b = await persistence.captureArchive(json, 2, 'again');
    assert.equal(a.checksum, b.checksum); assert.equal(b.source, 'test'); assert.equal((await persistence.listArchive()).length, 1);
  });
  await t.test('existing original v1 slot is read without upgrade or write', async () => {
    const legacy = new Db('diamond-ledger'); legacy.version = 1; legacy.createObjectStore('snapshots'); legacy.stores.get('snapshots')!.set('active', { revision: 7, json: '{"schemaVersion":2}' }); dbs.set('diamond-ledger', legacy);
    const slot = await readLegacySlot(factory as unknown as IDBFactory); assert.deepEqual(slot, { revision: 7, json: '{"schemaVersion":2}' });
    assert.equal(legacy.version, 1); assert.deepEqual(legacy.stores.get('snapshots')!.get('active'), { revision: 7, json: '{"schemaVersion":2}' });
  });
});
test('A26 atomic coed group: one transition, accepted-unsaved locks commands, exact retry keeps the same group and child IDs', async () => {
  const base = game({ categories: ['M', 'F', 'M', 'F'], gameplay: g => ({ ...g, coed: { enabled: true, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] } }) });
  const { proposePlay, transition } = await import('../../src/frozen/v04/domain/engine.ts'); const { confirmationAction } = await import('../../src/frozen/v04/domain/controller.ts');
  const male = confirmationAction(proposePlay(base, 'BB', 'm1')); const after = transition(base, { ...male, eventId: 'm1', expectedVersion: 0, at: '2026-11-18T23:00:00Z' });
  assert.ok(after.ok); if (!after.ok) return;
  const female = confirmationAction(proposePlay(after.state, 'BB', 'f1', { elected: true }));
  const group = { type: 'group' as const, label: 'Coed pair', children: [{ id: 'm1', action: male }, { id: 'f1', action: female }] };
  let current: GameState | null = base; let fail = true; const written: GameState[] = [];
  const lock = new OperationLock(), saves = new SaveController();
  const ctx = { lock, getCurrent: () => current, isStale: () => false, accept: (s: GameState) => { current = s; }, persist: async (s: GameState) => { if (fail) return false; written.push(s); return true; }, error: () => {}, busy: () => {} };
  assert.equal(await saves.submit(ctx, group, 'grp', 0, '2026-11-18T23:00:00Z'), false); assert.equal(saves.pending?.eventId, 'grp');
  const accepted = current!; assert.equal(accepted.events.length, 1); assert.equal(accepted.view.cursor, 2);
  assert.equal(await saves.submit(ctx, { type: 'coedChoice', choice: 'bat' }, 'x', accepted.version, '2026-11-18T23:00:00Z'), false, 'no new command while accepted-unsaved');
  fail = false; assert.equal(await saves.retry(ctx), true);
  assert.equal(written.length, 1); assert.equal(written[0], accepted, 'retry persists the identical accepted state');
  const ev = written[0].events[0]; assert.ok(ev.action.type === 'group' && ev.action.children.map(c => c.id).join() === 'm1,f1', 'children not regenerated');
  assert.equal(await saves.submit(ctx, group, 'grp', 1, '2026-11-18T23:00:00Z'), false, 'completed unit cannot be submitted twice');
});
test('Restore: schema 3 replaces after confirmation; schema 1/2 open read-only; unknown rejected without change', async () => {
  const lock = new OperationLock(); let accepted: GameState | null = null, legacyOpened = 0; const errors: string[] = [];
  const context = { lock, isStale: () => false, getCurrent: () => accepted, confirmReplace: () => true, accept: (s: GameState) => { accepted = s; }, persist: async () => {}, openLegacy: () => { legacyOpened++; }, error: (m: string) => { if (m) errors.push(m); }, busy: () => {} };
  const s = play(game(), '1B'), file = (text: string) => ({ size: text.length, text: async () => text });
  await restoreFile(file(backupJson(s)), context); assert.deepEqual(accepted!.view, s.view);
  await restoreFile(file('{"schemaVersion":7,"events":[]}'), context); assert.match(errors.at(-1)!, /Unknown or missing schema/); assert.deepEqual(accepted!.view, s.view);
  const { createGame, DEFAULT_POLICY } = await import('../../src/frozen/v03/domain/engine.ts'); const { backupJson: frozenBackup } = await import('../../src/frozen/v03/domain/export.ts');
  const old = createGame({ id: 'o', teamName: 'A', opponent: 'B', date: '2026-11-01', side: 'away', roster: [{ id: 'x', name: 'X', number: '1' }], rules: { innings: 7, runCap: 5, openLastInning: false, outsPerHalf: 3 }, policy: DEFAULT_POLICY });
  if (!old.ok) throw Error(old.error.message);
  await restoreFile(file(frozenBackup(old.state)), context); assert.equal(legacyOpened, 1); assert.deepEqual(accepted!.view, s.view, 'legacy never replaces the active v3 slot');
});
