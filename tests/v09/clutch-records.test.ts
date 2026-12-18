// B-212 (v1.0.0 clutch hitting analytics), Requirement 1: plate appearance situation records built during replay.
import assert from 'node:assert/strict';
import test from 'node:test';
import { proposePlay, replay } from '../../src/domain/engine.ts';
import { backupJson } from '../../src/domain/export.ts';
import { reviewRuling } from '../../src/domain/review.ts';
import { confirmationAction, draftFor, exec, game, nextId, play, withBases } from '../v05/helpers.ts';
import type { Base, ClutchCreditField, GameState, Outcome, PlateAppearanceRecord, PlayAction, PlayerStats } from '../../src/domain/types.ts';

const FIELDS: readonly ClutchCreditField[] = ['PA', 'AB', 'H', '2B', '3B', 'HR_F', 'HR_I', 'TB', 'BB', 'SF', 'RBI', 'GIDP'];
const records = (s: GameState): readonly PlateAppearanceRecord[] => s.view.plateAppearances ?? [];
const diff = (after: PlayerStats, before: PlayerStats) => Object.fromEntries(FIELDS.map(f => [f, after[f] - before[f]]));
const basesOf = (s: GameState) => Object.fromEntries(Object.entries(s.view.bases).map(([b, r]) => [b, { runnerId: r!.id, playerId: r!.playerId }]));
const batterOf = (s: GameState, id: string) => (s.events.find(e => e.id === id)!.action as { batterId: string }).batterId;

/** Every play record must hold the pre-play situation, the stat difference and the counted runs. */
function checkPlay(before: GameState, after: GameState, outcome: Outcome): PlateAppearanceRecord {
  const id = after.events.at(-1)!.id, batterId = batterOf(after, id);
  assert.equal(records(after).length, records(before).length + 1, 'one record per play');
  const r = records(after).at(-1)!;
  assert.equal(r.unitId, id); assert.equal(r.kind, 'play'); assert.equal(r.outcome, outcome); assert.equal(r.batterId, batterId);
  assert.equal(r.inning, before.view.inning); assert.equal(r.half, before.view.half); assert.equal(r.outsBefore, before.view.outs ?? 0);
  assert.deepEqual(r.basesBefore, basesOf(before));
  assert.deepEqual(r.credit, diff(after.view.stats[batterId], before.view.stats[batterId]));
  assert.deepEqual(r.countedRunIds, after.view.creditedRuns[id]);
  const batterMove = (after.events.at(-1)!.action as PlayAction).movements.find(m => m.runnerId === `${id}:b`);
  assert.equal(r.batterOut, batterMove?.to === 'out');
  return r;
}

test('B-212: a single with nobody on records the situation and credit', () => {
  const s = game(), a = play(s, '1B'), r = checkPlay(s, a, '1B');
  assert.equal(r.outsBefore, 0); assert.deepEqual(r.basesBefore, {}); assert.equal(r.batterOut, false);
  assert.equal(r.credit.PA, 1); assert.equal(r.credit.AB, 1); assert.equal(r.credit.H, 1); assert.equal(r.credit.TB, 1); assert.deepEqual(r.pending, []);
});

test('B-212: a fielder’s choice with a runner on third keeps outcome FC and the runner on third', () => {
  const s = withBases(game(), 0b100), before = records(s).length, a = play(s, 'FC'), r = checkPlay(s, a, 'FC');
  assert.equal(before, 1, 'the setup triple is itself a record');
  assert.equal(r.basesBefore[3 as Base]?.playerId, s.view.bases[3]!.playerId); assert.equal(r.credit.H, 0);
});

test('B-212: a walk with runners on first and second records both runners and BB credit', () => {
  const s = withBases(game(), 0b011), a = play(s, 'BB'), r = checkPlay(s, a, 'BB');
  assert.deepEqual(Object.keys(r.basesBefore).sort(), ['1', '2']); assert.equal(r.credit.BB, 1); assert.equal(r.credit.AB, 0); assert.equal(r.batterOut, false);
});

test('B-212: a double play with a runner on third records GIDP credit and the batter out', () => {
  const s = withBases(game(), 0b101), a = play(s, 'GIDP'), r = checkPlay(s, a, 'GIDP');
  assert.equal(r.credit.GIDP, 1); assert.equal(r.batterOut, true); assert.ok(r.basesBefore[3 as Base]);
});

test('B-212: a coed BB2 atomic group appends one record per child, each with its own pre-play situation', () => {
  const s = game({ categories: ['M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F'], gameplay: g => ({ ...g, coed: { enabled: true, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] }, absence: { ...g.absence, policy: 'skip' } }) });
  const maleId = nextId(), male = confirmationAction(proposePlay(s, 'BB', maleId)), afterMale = exec(s, male, maleId);
  const femaleId = nextId(), female = confirmationAction(proposePlay(afterMale, 'BB', femaleId, { elected: true }));
  const g = exec(s, { type: 'group', label: 'Coed walk pair', children: [{ id: maleId, action: male }, { id: femaleId, action: female }] }, nextId('grp'));
  const [m, f] = records(g);
  assert.equal(records(g).length, 2);
  assert.equal(m.unitId, maleId); assert.equal(m.batterId, 'p0'); assert.deepEqual(m.basesBefore, {}); assert.equal(m.credit.BB, 1);
  assert.equal(f.unitId, femaleId); assert.equal(f.batterId, 'p1'); assert.equal(f.basesBefore[2 as Base]?.playerId, 'p0', 'female child sees the BB2 runner on second'); assert.equal(f.credit.BB, 1);
});

test('B-212: an absent-slot auto-out with pending attribution records zero credit, then statResolve adds it', () => {
  let s = game({ players: 4, bench: 0, gameplay: g => ({ ...g, absence: { policy: 'auto-out', repeat: 'once', stat: 'pending' } }) });
  s = exec(s, { type: 'availability', slotId: 's0', available: false });
  const id = nextId(); const a = exec(s, { type: 'absentOut', slotId: 's0' }, id);
  const r = records(a).at(-1)!;
  assert.equal(r.kind, 'absent-out'); assert.equal(r.unitId, id); assert.equal(r.batterId, 'p0'); assert.equal(r.outcome, undefined);
  assert.equal(r.outsBefore, 0); assert.deepEqual(r.basesBefore, {}); assert.equal(r.batterOut, true); assert.deepEqual(r.countedRunIds, []);
  assert.ok(FIELDS.every(f => r.credit[f] === 0)); assert.deepEqual(r.pending, ['PA', 'AB']);
  const resolved = exec(a, { type: 'statResolve', targetId: id, playerId: 'p0', values: { PA: 1, AB: 1 }, basis: 'league office' });
  const rr = records(resolved).find(x => x.unitId === id)!;
  assert.equal(rr.credit.PA, 1); assert.equal(rr.credit.AB, 1); assert.deepEqual(rr.pending, []);
  assert.equal(records(resolved).length, records(a).length, 'statResolve adds no record');
});

test('B-212: an XFR ruling with pending AB, H and TB records the pending fields, then statResolve resolves them', () => {
  let s = game({ profile: 'seed-mls' }); s = withBases(s, 0b001); s = play(s, 'HR'); s = play(s, 'HR');
  const d = draftFor(s, 'XFR');
  const draft = reviewRuling(s, d.p, reviewRuling(s, d.p, d.d, { note: 'Over limit: batter out, runner returns' }), { countEffect: 'unresolved' });
  const a = exec(s, draft.action, d.eventId), r = checkPlay(s, a, 'XFR'), batter = batterOf(a, d.eventId);
  assert.deepEqual(r.pending, ['AB', 'H', 'TB']); assert.equal(r.credit.PA, 1); assert.equal(r.credit.AB, 0);
  const resolved = exec(a, { type: 'statResolve', targetId: d.eventId, playerId: batter, values: { AB: 1, H: 0, TB: 0 }, basis: 'league office: counts as an out' });
  const rr = records(resolved).find(x => x.unitId === d.eventId)!;
  assert.equal(rr.credit.AB, 1); assert.equal(rr.credit.H, 0); assert.equal(rr.credit.TB, 0); assert.deepEqual(rr.pending, []);
  assert.deepEqual(rr.credit, diff(resolved.view.stats[batter], s.view.stats[batter]), 'resolved credit still equals the stat difference');
});

test('B-212: undo of the latest play leaves no record for it', () => {
  const s = play(play(game(), '1B'), '2B'), last = s.events.at(-1)!.id;
  const u = exec(s, { type: 'undo', targetId: last });
  assert.equal(records(u).length, 1); assert.ok(!records(u).some(r => r.unitId === last));
  const again = replay(u.config, u.events); assert.ok(again.ok); assert.deepEqual(again.state.view.plateAppearances, u.view.plateAppearances);
});

test('B-212: backup JSON is unchanged and holds no plateAppearances key', () => {
  const s = play(withBases(game(), 0b001), '2B'), json = backupJson(s);
  assert.ok(records(s).length > 0); assert.ok(!json.includes('plateAppearances'));
  assert.deepEqual(Object.keys(JSON.parse(json)), ['schemaVersion', 'engine', 'exportVersion', 'config', 'events']);
});
