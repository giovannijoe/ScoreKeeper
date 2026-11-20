import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, DEFAULT_POLICY } from '../../src/frozen/v03/domain/engine.ts';
import { backupJson } from '../../src/frozen/v03/domain/export.ts';
import { OperationLock } from '../../src/frozen/v03/storage/operationLock.ts';
import { restoreFile } from '../../src/frozen/v03/storage/restore.ts';
import type { GameState } from '../../src/frozen/v03/domain/types.ts';

function deferred() {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>(r => { resolve = r; }); return { promise, resolve };
}
function fixture() {
  const result = createGame({ id: 'restore-game', teamName: 'Sluggers', opponent: 'Owls', date: '2026-11-15', side: 'away',
    roster: [{ id: 'm', name: 'Mike', number: '12' }], rules: { innings: 7, runCap: 5, outsPerHalf: 3, openLastInning: false }, policy: DEFAULT_POLICY });
  if (!result.ok) throw new Error(result.error.message);
  const lock = new OperationLock(); const accepted: GameState[] = [], persisted: GameState[] = [], errors: string[] = [], busy: boolean[] = [];
  let stale = false;
  const context = { lock, isStale: () => stale, getCurrent: () => result.state, confirmReplace: () => true,
    accept: (state: GameState) => { accepted.push(state); }, persist: async (state: GameState) => { persisted.push(state); },
    error: (message: string) => { errors.push(message); }, busy: (value: boolean) => { busy.push(value); } };
  return { ...context, context, accepted, persisted, errors, busyChanges: busy, json: backupJson(result.state), setStale: () => { stale = true; } };
}

test('import owns lock before deferred file text; rapid scoring cannot enter; invalid import changes nothing', async () => {
  const f = fixture(), read = deferred(); const restoring = restoreFile({ size: 2, text: () => read.promise }, f.context);
  assert.equal(f.lock.locked, true); assert.equal(f.lock.acquire(), null); assert.deepEqual(f.busyChanges, [true]);
  assert.equal(f.lock.release(Symbol('foreign-operation')), false); assert.equal(f.lock.locked, true);
  read.resolve('{}'); await restoring;
  assert.equal(f.accepted.length, 0); assert.equal(f.persisted.length, 0); assert.match(f.errors.at(-1)!, /Backup rejected/);
  assert.equal(f.lock.locked, false); assert.deepEqual(f.busyChanges, [true, false]);
});

test('valid import rechecks stale authority after asynchronous read and refuses replacement', async () => {
  const f = fixture(), read = deferred(); const restoring = restoreFile({ size: f.json.length, text: () => read.promise }, f.context);
  f.setStale(); read.resolve(f.json); await restoring;
  assert.equal(f.accepted.length, 0); assert.equal(f.persisted.length, 0); assert.match(f.errors.at(-1)!, /Another tab/); assert.equal(f.lock.locked, false);
});

test('import cannot release a pre-existing scoring operation owner or change its busy indication', async () => {
  const f = fixture(), owner = f.lock.acquire()!; let read = false;
  await restoreFile({ size: 2, text: async () => { read = true; return '{}'; } }, f.context);
  assert.equal(read, false); assert.equal(f.lock.owns(owner), true); assert.deepEqual(f.busyChanges, []);
  assert.equal(f.lock.release(Symbol('wrong-token')), false); assert.equal(f.lock.owns(owner), true); assert.equal(f.lock.release(owner), true);
});

test('valid import owns acceptance and persistence until its async transaction completes', async () => {
  const f = fixture(), save = deferred();
  const context = { ...f.context, persist: async (state: GameState) => { f.persisted.push(state); await save.promise; } };
  const restoring = restoreFile({ size: f.json.length, text: async () => f.json }, context);
  await Promise.resolve(); await Promise.resolve();
  assert.equal(f.lock.locked, true); assert.equal(f.accepted.length, 1); assert.equal(f.persisted.length, 1);
  save.resolve('done'); await restoring; assert.equal(f.lock.locked, false); assert.deepEqual(f.busyChanges, [true, false]);
});

test('cancelled replace and read failures retain current game and release only owned lock', async () => {
  const f = fixture();
  await restoreFile({ size: f.json.length, text: async () => f.json }, { ...f.context, confirmReplace: () => false });
  assert.equal(f.accepted.length, 0); assert.equal(f.lock.locked, false);
  await restoreFile({ size: 1, text: async () => { throw new Error('read failed'); } }, f.context);
  assert.equal(f.accepted.length, 0); assert.equal(f.lock.locked, false); assert.match(f.errors.at(-1)!, /read failed/);
});
