// v0.9.0 sync store: its own IndexedDB database; acknowledgements only move forward; conflict copies and per-user data are kept apart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';
const dbs = installFakeIndexedDb();
const { AckRegressionError, SyncStore, SYNC_DB_NAME } = await import('../../src/sync/syncStore.ts');

const store = new SyncStore();
const ack = (v: number, h = `h${v}`, epoch = 1) => ({ gameId: 'g1', teamId: 't1', ackVersion: v, ackHash: h, epoch });

test('the sync store is a separate database; the game database (diamond-ledger-v4) is never opened', async () => {
  await store.deviceId();
  assert.deepEqual([...dbs.keys()], [SYNC_DB_NAME]);
  assert.deepEqual([...dbs.get(SYNC_DB_NAME)!.stores.keys()].sort(), ['acks', 'cache', 'conflicts', 'meta', 'records']);
});

test('the device id is created once and then never changes', async () => {
  const a = await store.deviceId(), b = await new SyncStore().deviceId();
  assert.match(a, /^[0-9a-f-]{36}$/); assert.equal(a, b);
});

test('acknowledgements move forward only; a regression needs an explicit recovery decision', async () => {
  await store.advanceAck('u1', ack(3));
  await store.advanceAck('u1', ack(5));
  await store.advanceAck('u1', ack(5, 'h5', 2)); // same version and hash, new epoch (claim or take-over)
  assert.deepEqual(await store.getAck('u1', 'g1'), ack(5, 'h5', 2));
  await assert.rejects(store.advanceAck('u1', ack(4)), AckRegressionError);
  await assert.rejects(store.advanceAck('u1', ack(5, 'other')), AckRegressionError);
  assert.equal((await store.getAck('u1', 'g1'))!.ackVersion, 5, 'a refused write changes nothing');
  await store.advanceAck('u1', ack(2), true);
  assert.equal((await store.getAck('u1', 'g1'))!.ackVersion, 2);
  assert.equal(await store.getAck('u2', 'g1'), null, 'acknowledgements are per user');
  assert.equal((await store.listAcks('u1')).length, 1);
});

test('record sync state, conflict copies and the cloud cache are kept per user; clearing the cache keeps everything else', async () => {
  await store.setRecords('u1', 't1', new Map([['team:t1', { rowVersion: 2, hash: 'x' }]]));
  assert.deepEqual([...(await store.getRecords('u1', 't1'))], [['team:t1', { rowVersion: 2, hash: 'x' }]]);
  assert.equal((await store.getRecords('u2', 't1')).size, 0);
  const c = await store.addConflict({ userId: 'u1', gameId: 'g1', teamId: 't1', case: 'C3', createdAt: '2026-11-28T00:00:00.000Z', detail: 'd', json: '{}' });
  assert.equal((await store.listConflicts('u1'))[0].id, c.id); assert.equal((await store.listConflicts('u2')).length, 0);
  const cached = { gameId: 'g1', teamId: 't1', config: {} as never, events: [], hashes: ['h0'], fetchedAt: 'now' };
  await store.putGameCache('u1', cached); await store.putGameCache('u2', { ...cached, gameId: 'g2' });
  await store.putTeamCache('u1', 't1', { team: { id: 't1' } as never, records: { players: [], presets: [], profiles: [], plans: [] }, games: [], fetchedAt: 'now' });
  assert.equal((await store.listCache('u1')).games.length, 1); assert.equal((await store.listCache('u1')).teams.length, 1);
  await store.clearCache('u1');
  assert.deepEqual(await store.listCache('u1'), { teams: [], games: [] });
  assert.equal((await store.listCache('u2')).games.length, 1, 'another user\'s cache is untouched');
  assert.equal((await store.listConflicts('u1')).length, 1, 'conflict copies survive');
  assert.notEqual(await store.getAck('u1', 'g1'), null, 'acknowledgements survive');
  await store.removeConflict(c.id); assert.equal((await store.listConflicts('u1')).length, 0);
});


test('#149: Keep my game retry records are account-scoped and cleared only for their account', async () => {
  const retryStore = new SyncStore('keep-game-retry-account-scope');
  const retry = { conflictId: 'c1', gameId: 'g1', teamId: 't1', createdAt: '2027-01-02T00:00:00.000Z' };
  assert.equal(await retryStore.getKeepGameRetry('account-a'), null);
  await retryStore.setKeepGameRetry('account-a', retry);
  assert.deepEqual(await retryStore.getKeepGameRetry('account-a'), retry);
  assert.equal(await retryStore.getKeepGameRetry('account-b'), null, 'another account never reads the record');
  await retryStore.clearKeepGameRetry('account-b');
  assert.deepEqual(await retryStore.getKeepGameRetry('account-a'), retry, 'another account cannot clear it');
  await retryStore.clearKeepGameRetry('account-a');
  assert.equal(await retryStore.getKeepGameRetry('account-a'), null);
  assert.equal(await retryStore.getKeepGameRetry('account-b'), null);
});

test('#149: Keep my game retries stay separate per original game within one account', async () => {
  const retryStore = new SyncStore('keep-game-retry-per-game');
  const first = { conflictId: 'c1', gameId: 'g1', teamId: 't1', createdAt: '2027-01-02T00:00:00.000Z' };
  const second = { conflictId: 'c2', gameId: 'g2', teamId: 't1', createdAt: '2027-01-02T00:00:01.000Z' };
  await retryStore.setKeepGameRetry('account-a', first);
  await retryStore.setKeepGameRetry('account-a', second);
  assert.deepEqual(await retryStore.getKeepGameRetry('account-a', 'g1'), first);
  assert.deepEqual(await retryStore.getKeepGameRetry('account-a', 'g2'), second);
  assert.deepEqual(await retryStore.listKeepGameRetries('account-a'), [first, second]);
  await retryStore.clearKeepGameRetry('account-a', 'g1');
  assert.equal(await retryStore.getKeepGameRetry('account-a', 'g1'), null, 'only the resolved conflict is cleared');
  assert.deepEqual(await retryStore.getKeepGameRetry('account-a', 'g2'), second, 'the other pending discard survives');
  await retryStore.clearKeepGameRetry('account-b', 'g2');
  assert.deepEqual(await retryStore.getKeepGameRetry('account-a', 'g2'), second, 'another account cannot clear it');
  await retryStore.clearKeepGameRetry('account-a', 'g2');
  assert.deepEqual(await retryStore.listKeepGameRetries('account-a'), []);
});

test('a slower older membership response cannot undo a known downgrade or omission', async () => {
  const store = new SyncStore('offline-roster-role-order');
  const old = await store.beginRosterRoleCheck('a'), latest = await store.beginRosterRoleCheck('a');
  await store.confirmRosterRoles('a', latest, [['t', 'viewer']]);
  await store.confirmRosterRoles('a', old, [['t', 'owner'], ['s', 'scorer']]);
  const reopened = new SyncStore('offline-roster-role-order');
  assert.deepEqual([...(await reopened.rosterRoles('a')).roles], [['t', 'viewer']]);
  assert.deepEqual([...(await reopened.rosterRoles('b')).roles], []);
});

test('same-origin membership notification reloads the confirmed account only', { timeout: 4_000 }, async t => {
  const publishing = new SyncStore('membership-tabs'), watching = new SyncStore('membership-tabs');
  const key = 'account-a', unrelated = 'account-b';
  const check = await publishing.beginRosterRoleCheck(key);
  await publishing.confirmRosterRoles(key, check, [['team-a', 'scorer']]);
  let unrelatedReads = 0;
  let onRemoval = () => {};
  const removed = new Promise<void>(resolve => { onRemoval = resolve; });
  const tab = watching.watchRosterRoles(key, snapshot => { if (snapshot?.version && !snapshot.roles.has('team-a')) onRemoval(); });
  const otherTab = watching.watchRosterRoles(unrelated, () => { unrelatedReads++; });
  t.after(() => { tab.close(); otherTab.close(); });
  await Promise.all([tab.reload(), otherTab.reload()]);
  const otherBefore = unrelatedReads;
  const remove = await publishing.beginRosterRoleCheck(key);
  await publishing.confirmRosterRoles(key, remove, []);
  await removed;
  assert.equal((await watching.rosterRoles(key)).version, remove, 'the notification follows the durable commit');
  assert.equal(unrelatedReads, otherBefore, 'the other account does not reload');
});
