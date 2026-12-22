// v0.9.0 sync model: pure rules for unsynced plays, log comparison, batching, conflict classification, status and team mapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, replay } from '../../src/domain/engine.ts';
import { cleanTeam, readTeam, type Team } from '../../src/domain/teams.ts';
import { chainHashes } from '../../src/sync/canonical.ts';
import { classifyAppend, compareLogs, deriveUnsynced, gameSummary, holdsAuthority, planBatches, planTeamPush, REMOVED, STATUS_LABEL, syncStatus, teamFromCloud } from '../../src/sync/model.ts';
import type { CloudTeam } from '../../src/sync/gateway.ts';
import { makeConfig, play } from '../v05/helpers.ts';
import type { GameState } from '../../src/domain/types.ts';

function scored(id: string, n: number): GameState {
  const r = createGame({ ...makeConfig(), id }); if (!r.ok) throw Error(r.error.message);
  let s = r.state; for (let i = 0; i < n; i++) s = play(s, i % 3 === 2 ? 'K' : '1B');
  return s;
}
const ackFor = (s: GameState, v: number) => ({ gameId: s.config.id, teamId: 't', ackVersion: v, ackHash: chainHashes(s.config, s.events)[v], epoch: 1 });

test('unsynced plays are derived from the game: everything after the acknowledged prefix, verified by hash', () => {
  const s = scored('g1', 6);
  assert.deepEqual(deriveUnsynced(s.config, s.events, null), { kind: 'not-uploaded' });
  const u = deriveUnsynced(s.config, s.events, ackFor(s, 4));
  assert.equal(u.kind, 'events'); assert.equal(u.kind === 'events' && u.from, 4); assert.deepEqual(u.kind === 'events' && u.events, s.events.slice(4));
  assert.deepEqual(deriveUnsynced(s.config, s.events, ackFor(s, 6)), { kind: 'events', from: 6, events: [] });
});

test('a Restore of an older backup or a different history never yields "unsynced" plays (mismatch instead)', () => {
  const s = scored('g1', 6), older = scored('g1', 3);
  assert.deepEqual(deriveUnsynced(older.config, older.events, ackFor(s, 5)), { kind: 'mismatch' }, 'shorter than the acknowledgement');
  const other = scored('g1', 6); const forked = { ...other, events: [...s.events.slice(0, 3), ...other.events.slice(3).map((e, i) => ({ ...e, id: `x${i}` }))] };
  assert.deepEqual(deriveUnsynced(forked.config, forked.events, ackFor(s, 5)), { kind: 'mismatch' }, 'different plays inside the acknowledged prefix');
});

test('log comparison: in sync, ahead, behind (fast-forward, C5) and diverged (C6)', () => {
  const s = scored('g1', 6), h = chainHashes(s.config, s.events);
  assert.deepEqual(compareLogs(s.config, s.events, h), { kind: 'in-sync', version: 6 });
  assert.deepEqual(compareLogs(s.config, s.events, h.slice(0, 4)), { kind: 'ahead', common: 3 });
  assert.deepEqual(compareLogs(s.config, s.events.slice(0, 2), h), { kind: 'behind', common: 2 });
  const prefix = replay(s.config, s.events.slice(0, 3)); assert.ok(prefix.ok); const alt = play(prefix.state, 'BB');
  assert.deepEqual(compareLogs(s.config, alt.events, h), { kind: 'diverged', common: 3 });
  assert.equal(compareLogs(s.config, s.events, chainHashes({ ...s.config, opponent: 'Other' }, [])).kind, 'diverged', 'a different config never matches');
});

test('batches follow the server limits and an event the cloud cannot store is refused, never altered', () => {
  const s = scored('g1', 7);
  const plan = planBatches(s.events, 0, 3);
  assert.ok(plan.ok); assert.deepEqual(plan.batches.map(b => [b.expectedVersion, b.events.length]), [[0, 3], [3, 3], [6, 1]]);
  const nul = { ...s.events[2], action: { ...s.events[2].action, note: 'bad\u0000note' } } as typeof s.events[0];
  const bad = planBatches([s.events[0], s.events[1], nul], 4);
  assert.equal(bad.ok, false); assert.equal(!bad.ok && bad.index, 6); assert.match(!bad.ok ? bad.reason : '', /NUL/);
  const big = { ...s.events[0], action: { ...s.events[0].action, note: 'x'.repeat(16400) } } as typeof s.events[0];
  assert.equal(planBatches([big], 0).ok, false);
  assert.equal(planBatches(s.events, 9998).ok, false, 'more than 10,000 plays');
});

test('server answers map to the conflict cases of the plan (C2, C3, C4, C6, C7, C10)', () => {
  const head = { version: 5, head_hash: 'h', authority_epoch: 1, scorer_user_id: 'u', scorer_device_id: 'd', discarded: false };
  assert.equal(classifyAppend(5, 5, { ok: true, reached_version: 7, reached_hash: 'x', appended: 2, skipped: 0, ...head }).kind, 'ok');
  const c = (code: string, version: number, expected = 5, ack = 5) => { const o = classifyAppend(expected, ack, { ok: false, code: code as never, ...head, version }); return o.kind === 'conflict' ? o.case : o.kind; };
  assert.equal(c('EVENT_ID_REUSED', 7), 'C2'); assert.equal(c('DUPLICATE', 7), 'C2');
  assert.equal(c('AUTHORITY', 5), 'C4'); assert.equal(c('DISCARDED', 5), 'C7');
  assert.equal(c('VERSION_CONFLICT', 8), 'C3', 'the cloud moved on');
  assert.equal(c('VERSION_CONFLICT', 2), 'C10', 'the cloud is behind what this device had confirmed: restored from a backup');
  assert.equal(c('DIVERGED', 6), 'C6'); assert.equal(c('DIVERGED', 3, 4, 5), 'C10');
  assert.equal(c('QUOTA', 5), 'refused');
});

test('status: NOT SAVED outranks Conflict, which outranks Syncing, Local Saved and Cloud Saved; exact labels', () => {
  const base = { localSaveFailed: false, conflict: false, inFlight: false, unsynced: 0, uploaded: true };
  assert.equal(syncStatus(base), 'cloud-saved');
  assert.equal(syncStatus({ ...base, unsynced: 2 }), 'local-saved');
  assert.equal(syncStatus({ ...base, uploaded: false }), 'local-saved');
  assert.equal(syncStatus({ ...base, unsynced: 2, inFlight: true }), 'syncing');
  assert.equal(syncStatus({ ...base, unsynced: 2, inFlight: true, conflict: true }), 'conflict');
  assert.equal(syncStatus({ ...base, conflict: true, localSaveFailed: true }), 'not-saved');
  assert.deepEqual(Object.values(STATUS_LABEL), ['NOT SAVED', 'Conflict', 'Syncing', 'Local Saved', 'Cloud Saved']);
  assert.equal(holdsAuthority({ scorer_user_id: 'u', scorer_device_id: 'd' }, 'u', 'd'), true);
  assert.equal(holdsAuthority({ scorer_user_id: 'u', scorer_device_id: 'd' }, 'u', 'other'), false);
  assert.equal(holdsAuthority({ scorer_user_id: 'u', scorer_device_id: 'd' }, null, 'd'), false);
});

test('the display summary is the library score; statistics are never sent', () => {
  const s = scored('g1', 4);
  assert.deepEqual(gameSummary(s), { status: 'active', us: s.view.score.us, them: s.view.score.opponent, result: null });
});

const team = (): Team => ({ teamId: 't1', name: 'Mavs', createdAt: 'c', updatedAt: 'u', players: [{ id: 'a', name: 'Ann', number: '7', category: 'F', active: true }, { id: 'b', name: 'Bob', number: '1', active: false }], defaultLineup: { lineup: ['a'], bench: ['b'] }, presets: [{ id: 'x', name: 'Playoffs', lineup: ['b', 'a'], bench: [] }] });
const row = (t: Team, v = 3): CloudTeam => ({ id: t.teamId, name: t.name, player_order: t.players.map(p => p.id), default_lineup: t.defaultLineup ?? null, row_version: v, created_at: 'c', updated_at: 'u', role: 'owner' });

test('team mapping round trip: the cloud rows rebuild exactly the same local team, and nothing needs sending', () => {
  const t = team();
  const { team: back, synced } = teamFromCloud(row(t), t.players.map(p => ({ player_id: p.id, name: p.name, number: p.number, category: p.category ?? null, active: p.active, removed_at: null, row_version: 2 })), [{ preset_id: 'x', name: 'Playoffs', lineup: ['b', 'a'], bench: [], row_version: 4, deleted_at: null }]);
  assert.deepEqual(back, t);
  assert.deepEqual(planTeamPush(t, synced), { team: null, players: [], presets: [] });
});

test('confirmed imported IDs survive a cloud pull, roster edit and offline reload', () => {
  const now = '2026-12-06T12:00:00Z';
  const cloud = { ...row(team()), created_at: now, updated_at: now };
  const { team: pulled, synced } = teamFromCloud(cloud, [{
    player_id: 'a', name: 'Ann', number: '', category: null, active: true, roster_status: 'call_up',
    imported_player_ids: ['gc-import-ann'], removed_at: null, row_version: 2,
  }], []);
  pulled.players[0].name = 'Anne';
  const saved = readTeam(JSON.parse(JSON.stringify(cleanTeam(pulled, now))))!;
  assert.deepEqual(saved.players[0].importedPlayerIds, ['gc-import-ann']);
  const [write] = planTeamPush(saved, synced).players;
  assert.equal(write.name, 'Anne');
  assert.ok(!('imported_player_ids' in write));
});

test('only changed records are sent, each with the row version it was based on; removals are soft', () => {
  const t = team(); const cloudPlayers = t.players.map(p => ({ player_id: p.id, name: p.name, number: p.number, category: p.category ?? null, active: p.active, removed_at: null, row_version: 2 }));
  const { synced } = teamFromCloud(row(t), cloudPlayers, [{ preset_id: 'x', name: 'Playoffs', lineup: ['b', 'a'], bench: [], row_version: 4, deleted_at: null }]);
  const edited: Team = { ...t, name: 'Mavericks', players: [{ ...t.players[0], number: '8' }, { id: 'c', name: 'Cy', number: '', active: true }], presets: [] };
  const push = planTeamPush(edited, synced);
  assert.deepEqual(push.team, { expectedRowVersion: 3, shape: { name: 'Mavericks', playerOrder: ['a', 'c'], defaultLineup: { lineup: ['a'], bench: ['b'] } } });
  assert.deepEqual(push.players.map(p => [p.player_id, p.expected_row_version, p.removed]), [['b', 2, true], ['a', 2, false], ['c', 0, false]], 'removals first');
  assert.deepEqual(push.presets.map(p => [p.presetId, p.expectedRowVersion, p.deleted]), [['x', 4, true]]);
  const removedOnce = new Map(synced); removedOnce.set('player:b', { rowVersion: 3, hash: REMOVED }); removedOnce.set('preset:x', { rowVersion: 5, hash: REMOVED });
  assert.equal(planTeamPush(edited, removedOnce).players.some(p => p.player_id === 'b'), false, 'a removal is sent once');
  const { team: rebuilt } = teamFromCloud(row(t), [...cloudPlayers, { player_id: 'z', name: 'Gone', number: '', category: null, active: true, removed_at: '2026-01-01', row_version: 3 }], []);
  assert.equal(rebuilt.players.some(p => p.id === 'z'), false, 'removed players are not shown');
});
