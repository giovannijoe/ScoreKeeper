// v0.9.0 cloud-backed persistence against the in-memory server: outages, lost responses, retries, take-over during an outage,
// restored backups and rolled-back clouds. Invariants: no local play is ever lost, none is applied twice, nothing is overwritten silently.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';
installFakeIndexedDb();
const { FakeCloud } = await import('../../src/sync/fakeGateway.ts');
const { SyncStore } = await import('../../src/sync/syncStore.ts');
const { adoptCloudTeam, becomeScorer, downloadGame, hasUnsentTeamEdits, mutationId, pullTeams, pushTeam, uploadGame } = await import('../../src/sync/operations.ts');
import { createGame, replay } from '../../src/domain/engine.ts';
import { importBackup } from '../../src/domain/export.ts';
import type { GameState } from '../../src/domain/types.ts';
import type { Team } from '../../src/domain/teams.ts';
import { chainHashes } from '../../src/sync/canonical.ts';
import { endHalf, exec, makeConfig, play } from '../v05/helpers.ts';

let n = 0;
function world() {
  const cloud = new FakeCloud(); const owner = cloud.addUser(`owner${++n}@example.com`), mate = cloud.addUser(`mate${n}@example.com`);
  const device = (u: { id: string }, d: string) => ({ gateway: cloud.gateway(u.id, d), store: new SyncStore(`sync-${d}-${n}`), userId: u.id, now: () => '2026-11-28T12:00:00.000Z' });
  return { cloud, owner, mate, device };
}
const outcomes = ['1B', 'K', '2B', 'BB', 'K', '1B', 'HR', 'K'] as const;
/** Adds `count` scoring steps: a play in our half, otherwise the end of the half or an opponent out (real engine rules throughout). */
function scoreMore(s: GameState, count: number): GameState {
  for (let i = 0; i < count; i++) {
    try { s = play(s, outcomes[s.events.length % outcomes.length]); continue; } catch { /* not our half, or the half is over */ }
    try { s = endHalf(s); continue; } catch { /* the half is still open */ }
    s = exec(s, { type: 'opponentOut' });
  }
  return s;
}
function newGame(id: string): GameState { const r = createGame({ ...makeConfig(), id }); if (!r.ok) throw Error(r.error.message); return r.state; }
async function setup() {
  const w = world(); const a = w.device(w.owner, 'phone-a');
  assert.ok((await a.gateway.createTeam('team-1', 'Mavs')).ok);
  return { ...w, a };
}
const cloudIds = (w: { cloud: InstanceType<typeof FakeCloud> }, id: string) => w.cloud.games.get(id)!.events.map(e => e.event_id);

test('definition of done 7: plays scored during an outage stay Local Saved, then upload once when the network returns', async () => {
  const w = await setup(); let s = scoreMore(newGame('g-out'), 3);
  assert.equal((await uploadGame(w.a, 'team-1', s)).kind, 'cloud-saved');
  w.cloud.offline = true;
  s = scoreMore(s, 6);
  assert.deepEqual(await uploadGame(w.a, 'team-1', s), { kind: 'offline', reason: 'unreachable' });
  assert.equal((await w.a.store.getAck(w.owner.id, 'g-out'))!.ackVersion, 3, 'nothing is acknowledged while offline');
  w.cloud.offline = false;
  const up = await uploadGame(w.a, 'team-1', s);
  assert.equal(up.kind, 'cloud-saved'); assert.equal(up.kind === 'cloud-saved' && up.version, 9);
  assert.deepEqual(cloudIds(w, 'g-out'), s.events.map(e => e.id));
});

test('a lost response after the server committed is retried safely: no play is duplicated (C1)', async () => {
  const w = await setup(); const s = scoreMore(newGame('g-lost'), 5);
  w.cloud.loseNextResponse = true;
  assert.equal((await uploadGame(w.a, 'team-1', s)).kind, 'offline', 'createGame committed, the answer was lost');
  const lossy = Object.create(w.a.gateway); // this time the append commits and its answer is lost
  lossy.appendEvents = (...args: Parameters<typeof w.a.gateway.appendEvents>) => { w.cloud.loseNextResponse = true; return w.a.gateway.appendEvents(...args); };
  assert.equal((await uploadGame({ ...w.a, gateway: lossy }, 'team-1', s)).kind, 'offline');
  assert.equal(w.cloud.games.get('g-lost')!.version, 5, 'the server has the plays');
  assert.equal(await w.a.store.getAck(w.owner.id, 'g-lost').then(x => x?.ackVersion ?? 0), 0, 'but this device has not been told');
  const up = await uploadGame(w.a, 'team-1', s);
  assert.equal(up.kind, 'cloud-saved');
  assert.deepEqual(cloudIds(w, 'g-lost'), s.events.map(e => e.id), 'exactly once each');
  assert.equal((await w.a.store.getAck(w.owner.id, 'g-lost'))!.ackHash, chainHashes(s.config, s.events)[5]);
});

test('take-over during an outage: the old device gets a Conflict (C4) with a copy of its plays; the cloud keeps the new scorer\'s plays', async () => {
  const w = await setup(); let s = scoreMore(newGame('g-take'), 4);
  await uploadGame(w.a, 'team-1', s);
  w.cloud.offline = true; s = scoreMore(s, 3); // phone A keeps scoring without a network
  w.cloud.offline = false;
  const b = w.device(w.owner, 'tablet-b');
  const got = await downloadGame(b, 'team-1', 'g-take'); assert.equal(got.state.events.length, 4);
  const took = await becomeScorer(b, 'team-1', 'g-take', 'take-over', 1); assert.ok(took.ok);
  const bState = scoreMore(got.state, 2);
  assert.equal((await uploadGame(b, 'team-1', bState)).kind, 'cloud-saved');
  const late = await uploadGame(w.a, 'team-1', s);
  assert.equal(late.kind, 'conflict'); assert.equal(late.kind === 'conflict' && late.case, 'C4');
  assert.deepEqual(cloudIds(w, 'g-take'), bState.events.map(e => e.id), 'nothing from the old device was written');
  const copies = await w.a.store.listConflicts(w.owner.id);
  assert.equal(copies.length, 1); const kept = importBackup(copies[0].json);
  assert.ok(kept.ok); assert.deepEqual(kept.state.events.map(e => e.id), s.events.map(e => e.id), 'the copy restores every local play');
  assert.equal((await uploadGame(w.a, 'team-1', s)).kind, 'conflict'); assert.equal((await w.a.store.listConflicts(w.owner.id)).length, 1, 'retrying does not pile up copies');
});

test('restoring an older backup is a fast-forward (C5) and a different history is a Conflict (C6); the cloud is never overwritten', async () => {
  const w = await setup(); const s = scoreMore(newGame('g-restore'), 8);
  await uploadGame(w.a, 'team-1', s);
  const older = replay(s.config, s.events.slice(0, 5)); assert.ok(older.ok);
  assert.deepEqual(await uploadGame(w.a, 'team-1', older.state), { kind: 'behind', cloudVersion: 8 });
  const fork = scoreMore(older.state, 2);
  const r = await uploadGame(w.a, 'team-1', fork);
  assert.equal(r.kind, 'conflict'); assert.equal(r.kind === 'conflict' && r.case, 'C6');
  assert.deepEqual(cloudIds(w, 'g-restore'), s.events.map(e => e.id));
});

test('a cloud rolled back by a restore is never re-filled automatically (C10)', async () => {
  const w = await setup(); let s = scoreMore(newGame('g-c10'), 6);
  await uploadGame(w.a, 'team-1', s);
  const g = w.cloud.games.get('g-c10')!; // simulate recovery runbook B2/B3: the database comes back from an older backup
  g.events = g.events.slice(0, 3); g.version = 3; g.head_hash = g.events[2].chain_hash; g.active_stack = g.active_stack.slice(0, 3); g.ids = new Set(g.events.map(e => e.event_id));
  s = scoreMore(s, 2);
  const r = await uploadGame(w.a, 'team-1', s);
  assert.equal(r.kind, 'conflict'); assert.equal(r.kind === 'conflict' && r.case, 'C10');
  assert.equal(w.cloud.games.get('g-c10')!.version, 3, 'the owner decides; nothing is re-sent on its own');
});

test('seeded random outages and lost responses: the cloud always equals a prefix of the local game and finally all of it', async () => {
  for (const seed of [1, 7, 42]) {
    const w = await setup(); let s = newGame(`g-rand-${seed}`); let x = seed;
    const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let step = 0; step < 40; step++) {
      s = scoreMore(s, 1);
      w.cloud.offline = rnd() < 0.3; w.cloud.loseNextResponse = !w.cloud.offline && rnd() < 0.3;
      await uploadGame(w.a, 'team-1', s);
      const ids = cloudIds(w, s.config.id) ?? [];
      assert.deepEqual(ids, s.events.slice(0, ids.length).map(e => e.id), `seed ${seed} step ${step}: the cloud is a prefix of the local game`);
    }
    w.cloud.offline = false; w.cloud.loseNextResponse = false;
    assert.equal((await uploadGame(w.a, 'team-1', s)).kind, 'cloud-saved');
    assert.deepEqual(cloudIds(w, s.config.id), s.events.map(e => e.id));
    const viewer = w.device(w.owner, `viewer-${seed}`);
    assert.deepEqual((await downloadGame(viewer, 'team-1', s.config.id)).state.view.stats, s.view.stats);
  }
});

test('a cloud log that fails hash verification is never shown or cached', async () => {
  const w = await setup(); const s = scoreMore(newGame('g-tamper'), 3);
  await uploadGame(w.a, 'team-1', s);
  (w.cloud.games.get('g-tamper')!.events[1].action as { outcome?: string }).outcome = 'HR';
  const b = w.device(w.owner, 'viewer');
  await assert.rejects(downloadGame(b, 'team-1', 'g-tamper'), /failed verification/);
  assert.equal(await b.store.getGameCache(w.owner.id, 'g-tamper'), null);
});

test('downloads are incremental and verified link by link', async () => {
  const w = await setup(); let s = scoreMore(newGame('g-inc'), 3);
  await uploadGame(w.a, 'team-1', s);
  const b = w.device(w.owner, 'viewer');
  assert.equal((await downloadGame(b, 'team-1', 'g-inc')).state.events.length, 3);
  s = scoreMore(s, 4); await uploadGame(w.a, 'team-1', s);
  const before = w.cloud.calls;
  const got = await downloadGame(b, 'team-1', 'g-inc');
  assert.equal(got.state.events.length, 7); assert.deepEqual(got.state.view.score, s.view.score);
  assert.equal(w.cloud.calls - before, 1, 'only the new plays are fetched');
});

test('teams: two devices editing the same player never overwrite each other; the second gets a Conflict with a copy', async () => {
  const w = await setup();
  const team: Team = { teamId: 'team-2', name: 'Bats', createdAt: 'c', updatedAt: 'u', players: [{ id: 'p1', name: 'Ann', number: '7', active: true }] };
  assert.equal((await pushTeam(w.a, team)).kind, 'cloud-saved');
  const b = w.device(w.owner, 'tablet-b');
  const fromCloud = (await pullTeams(b)).find(t => t.team.teamId === 'team-2')!;
  await adoptCloudTeam(b, 'team-2', fromCloud.records); // tablet B had no copy: it takes the cloud's
  const pulled = fromCloud.team;
  assert.equal((await pushTeam(b, { ...pulled, players: [{ ...pulled.players[0], number: '8' }] })).kind, 'cloud-saved');
  const mine = { ...team, players: [{ ...team.players[0], name: 'Annie' }] };
  // Phone A pulls during an ordinary sync while it still has an unsent edit: that must NOT refresh the versions its edit is based on.
  await pullTeams(w.a);
  assert.equal(await hasUnsentTeamEdits(w.a, mine), true);
  const second = await pushTeam(w.a, mine);
  assert.equal(second.kind, 'conflict'); assert.deepEqual(second.kind === 'conflict' && second.records, ['player:p1']);
  const cloudP1 = w.cloud.players.get('team-2')!.get('p1')!;
  assert.equal(cloudP1.number, '8'); assert.equal(cloudP1.name, 'Ann', 'the first device\'s edit stands; nothing was overwritten');
  assert.equal((await w.a.store.listConflicts(w.owner.id))[0].case, 'record');
  assert.equal((await pushTeam(w.a, mine)).kind, 'conflict');
  assert.equal((await w.a.store.listConflicts(w.owner.id)).length, 1, 'retrying the same conflicting edit keeps one copy');
});

test('replacing a preset at the 20-preset limit works (removals are sent first); a refused write is reported, not thrown', async () => {
  const w = await setup();
  const presets = Array.from({ length: 20 }, (_, i) => ({ id: `pr${i}`, name: `Preset ${i}`, lineup: ['p1'], bench: [] }));
  const team: Team = { teamId: 'team-4', name: 'Bats', createdAt: 'c', updatedAt: 'u', players: [{ id: 'p1', name: 'Ann', number: '7', active: true }], presets };
  assert.equal((await pushTeam(w.a, team)).kind, 'cloud-saved');
  const swapped = { ...team, name: 'Bats 2', presets: [...presets.slice(1), { id: 'pr-new', name: 'New', lineup: [], bench: ['p1'] }] };
  assert.equal((await pushTeam(w.a, swapped)).kind, 'cloud-saved');
  assert.equal(w.cloud.teams.get('team-4')!.name, 'Bats 2');
  assert.equal([...w.cloud.presets.get('team-4')!.values()].filter(p => p.deleted_at === null).length, 20);
  const tooMany = { ...swapped, presets: [...swapped.presets, { id: 'pr-21', name: 'One too many', lineup: [], bench: [] }] };
  assert.equal((await pushTeam(w.a, tooMany)).kind, 'invalid');
});

test('taking over a game the cloud lost plays of (restored) keeps this device\'s confirmed version: C10, nothing re-sent', async () => {
  const w = await setup(); const s = scoreMore(newGame('g-take-c10'), 5);
  await uploadGame(w.a, 'team-1', s);
  const g = w.cloud.games.get('g-take-c10')!;
  g.events = g.events.slice(0, 3); g.version = 3; g.head_hash = g.events[2].chain_hash; g.active_stack = g.active_stack.slice(0, 3); g.ids = new Set(g.events.map(e => e.event_id));
  g.scorer_device_id = 'lost-phone';
  const took = await becomeScorer(w.a, 'team-1', 'g-take-c10', 'take-over', 1);
  assert.ok(took.ok); assert.equal(took.ok && took.conflict, 'C10');
  assert.equal((await w.a.store.getAck(w.owner.id, 'g-take-c10'))!.ackVersion, 5, 'not moved backwards');
  const same = await uploadGame(w.a, 'team-1', s);
  assert.equal(same.kind === 'conflict' && same.case, 'C10', 'even with no new play, the status is Conflict, not Cloud Saved');
  const r = await uploadGame(w.a, 'team-1', scoreMore(s, 1));
  assert.equal(r.kind === 'conflict' && r.case, 'C10'); assert.equal(w.cloud.games.get('g-take-c10')!.version, 3);
  // Another device takes over and scores past this device's confirmed version with a different history; taking over again later
  // must keep the C10 marker (and never adopt a hash this device did not confirm).
  const b = w.device(w.owner, 'tablet-b'); const cloudNow = await downloadGame(b, 'team-1', 'g-take-c10');
  const tb = await becomeScorer(b, 'team-1', 'g-take-c10', 'take-over', w.cloud.games.get('g-take-c10')!.authority_epoch); assert.ok(tb.ok);
  assert.equal((await uploadGame(b, 'team-1', scoreMore(cloudNow.state, 4))).kind, 'cloud-saved');
  const again = await becomeScorer(w.a, 'team-1', 'g-take-c10', 'take-over', w.cloud.games.get('g-take-c10')!.authority_epoch);
  assert.equal(again.ok && again.conflict, 'C10');
  const kept = (await w.a.store.getAck(w.owner.id, 'g-take-c10'))!;
  assert.equal(kept.ackVersion, 5); assert.equal(kept.review, 'C10');
  assert.equal(await uploadGame(w.a, 'team-1', s).then(x => x.kind === 'conflict' && x.case), 'C10');
});

test('taking over a game whose cloud simply has more of the same plays moves forward normally', async () => {
  const w = await setup(); const s = scoreMore(newGame('g-take-ff'), 6);
  const early = replay(s.config, s.events.slice(0, 3)); assert.ok(early.ok);
  await uploadGame(w.a, 'team-1', early.state);
  const b = w.device(w.owner, 'tablet-b');
  await becomeScorer(b, 'team-1', 'g-take-ff', 'take-over', 1);
  assert.equal((await uploadGame(b, 'team-1', s)).kind, 'cloud-saved');
  const flaky = Object.create(w.a.gateway); flaky.gameEvents = async () => { throw new (await import('../../src/sync/gateway.ts')).GatewayError('unreachable', 'lost'); };
  await assert.rejects(becomeScorer({ ...w.a, gateway: flaky }, 'team-1', 'g-take-ff', 'take-over', 2));
  assert.equal((await w.a.store.getAck(w.owner.id, 'g-take-ff'))!.epoch, 3, 'the new epoch is kept even when the follow-up read fails');
  const back = await becomeScorer(w.a, 'team-1', 'g-take-ff', 'claim', 3);
  assert.equal(back.ok, true, 'this device already holds it: claim is a no-op that completes the fast-forward');
  assert.equal(back.ok && back.conflict, null);
  assert.equal((await w.a.store.getAck(w.owner.id, 'g-take-ff'))!.ackVersion, 6);
  assert.equal((await w.a.store.getAck(w.owner.id, 'g-take-ff'))!.epoch, 3);
});

test('a second device with its own copy of a team that already has cloud edits gets a Conflict, never overwrites it', async () => {
  const w = await setup();
  const team: Team = { teamId: 'team-5', name: 'Mavs 2026', createdAt: 'c', updatedAt: 'u', players: [{ id: 'p1', name: 'Ann', number: '7', active: true }], defaultLineup: { lineup: ['p1'], bench: [] } };
  assert.equal((await pushTeam(w.a, team)).kind, 'cloud-saved');
  const b = w.device(w.owner, 'tablet-b'); // the same team arrived on B by a teams file before cloud sync existed
  const r = await pushTeam(b, { ...team, name: 'Mavs', players: [], defaultLineup: undefined });
  assert.equal(r.kind, 'conflict');
  const row = w.cloud.teams.get('team-5')!;
  assert.equal(row.name, 'Mavs 2026'); assert.deepEqual(row.player_order, ['p1']); assert.notEqual(row.default_lineup, null);
});

test('a team whose creation answer was lost continues normally on retry', async () => {
  const w = await setup();
  const team: Team = { teamId: 'team-6', name: 'Bats', createdAt: 'c', updatedAt: 'u', players: [{ id: 'p1', name: 'Ann', number: '7', active: true }] };
  w.cloud.loseNextResponse = true;
  assert.equal((await pushTeam(w.a, team)).kind, 'offline');
  assert.equal((await pushTeam(w.a, team)).kind, 'cloud-saved');
  assert.deepEqual(w.cloud.teams.get('team-6')!.player_order, ['p1']);
});

test('at the preset limit, a conflicting removal is reported as a Conflict (with a copy), not as an invalid request', async () => {
  const w = await setup();
  const presets = Array.from({ length: 20 }, (_, i) => ({ id: `pr${i}`, name: `Preset ${i}`, lineup: ['p1'], bench: [] }));
  const team: Team = { teamId: 'team-7', name: 'Bats', createdAt: 'c', updatedAt: 'u', players: [{ id: 'p1', name: 'Ann', number: '7', active: true }], presets };
  await pushTeam(w.a, team);
  const b = w.device(w.owner, 'tablet-b'); const got = (await pullTeams(b)).find(t => t.team.teamId === 'team-7')!;
  await adoptCloudTeam(b, 'team-7', got.records);
  assert.equal((await pushTeam(b, { ...got.team, presets: got.team.presets!.map(p => p.id === 'pr0' ? { ...p, name: 'Renamed on B' } : p) })).kind, 'cloud-saved');
  const r = await pushTeam(w.a, { ...team, presets: [...presets.slice(1), { id: 'pr-new', name: 'New', lineup: [], bench: [] }] });
  assert.equal(r.kind, 'conflict'); assert.deepEqual(r.kind === 'conflict' && r.records, ['preset:pr0']);
  assert.equal(w.cloud.presets.get('team-7')!.has('pr-new'), false, 'no addition is sent after a conflict');
  assert.equal((await w.a.store.listConflicts(w.owner.id)).length, 1);
});

test('a cached download that no longer matches a restored cloud is replaced, not reported as tampering', async () => {
  const w = await setup(); let s = scoreMore(newGame('g-cache'), 5);
  await uploadGame(w.a, 'team-1', s);
  const b = w.device(w.owner, 'viewer');
  await downloadGame(b, 'team-1', 'g-cache');
  const g = w.cloud.games.get('g-cache')!; // the cloud comes back from a backup with 3 plays, then scoring continues differently
  g.events = g.events.slice(0, 3); g.version = 3; g.head_hash = g.events[2].chain_hash; g.active_stack = g.active_stack.slice(0, 3); g.ids = new Set(g.events.map(e => e.event_id));
  const back = replay(s.config, s.events.slice(0, 3)); assert.ok(back.ok);
  await w.a.store.advanceAck(w.owner.id, { gameId: 'g-cache', teamId: 'team-1', ackVersion: 3, ackHash: g.head_hash, epoch: 1 }, true);
  s = scoreMore(back.state, 4); assert.equal((await uploadGame(w.a, 'team-1', s)).kind, 'cloud-saved');
  const got = await downloadGame(b, 'team-1', 'g-cache');
  assert.deepEqual(got.state.events.map(e => e.id), s.events.map(e => e.id));
  const shorter = w.cloud.games.get('g-cache')!; shorter.events = shorter.events.slice(0, 2); shorter.version = 2; shorter.head_hash = shorter.events[1].chain_hash;
  const viaHead = await downloadGame(b, 'team-1', 'g-cache', { version: 2, head_hash: shorter.head_hash });
  assert.equal(viaHead.state.events.length, 2, 'a cloud with fewer plays than the cache is shown as it is now');
});

test('a game whose details the cloud cannot store is reported as "cannot upload", never altered', async () => {
  const w = await setup(); const r = createGame({ ...makeConfig(), id: 'g-nul', opponent: 'Bad\u0000Name' });
  assert.ok(r.ok);
  const up = await uploadGame(w.a, 'team-1', r.state);
  assert.equal(up.kind, 'cannot-upload'); assert.equal(w.cloud.games.has('g-nul'), false);
});

test('a team edit whose answer was lost is re-sent with the same mutation id and applied once', async () => {
  const w = await setup();
  const team: Team = { teamId: 'team-3', name: 'Bats', createdAt: 'c', updatedAt: 'u', players: [{ id: 'p1', name: 'Ann', number: '7', active: true }] };
  await pushTeam(w.a, team);
  const edited = { ...team, players: [{ ...team.players[0], number: '9' }] };
  w.cloud.loseNextResponse = true;
  assert.equal((await pushTeam(w.a, edited)).kind, 'offline');
  assert.equal(w.cloud.players.get('team-3')!.get('p1')!.row_version, 2, 'the server applied it');
  assert.equal((await pushTeam(w.a, edited)).kind, 'cloud-saved', 'the retry is recognised, not refused as a conflict');
  assert.equal(w.cloud.players.get('team-3')!.get('p1')!.row_version, 2, 'and not applied twice');
  assert.equal(mutationId('a', 1), mutationId('a', 1)); assert.notEqual(mutationId('a', 1), mutationId('a', 2));
  assert.match(mutationId('x'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
