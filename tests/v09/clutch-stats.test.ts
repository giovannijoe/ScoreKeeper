// B-212 (v1.0.0 clutch hitting analytics), Requirements 2 to 5: RISP counters, RISP rates, SR3B and the edge-case table (design.md).
// Every situation is scripted through the Engine; the clutch module only reads view.plateAppearances.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { addCounters, addRecord, aggregateClutch, clutchRates, formatPercent, gameClutch, includedRecords, isRisp, isSr3b, isThirdBaseOpportunity, zeroClutch } from '../../src/domain/clutch.ts';
import type { ClutchCounters } from '../../src/domain/clutch.ts';
import { createGame, rates, zeroStats } from '../../src/domain/engine.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { libraryGames, personKey } from '../../src/domain/library.ts';
import { reviewCaughtOut, reviewDestination, reviewRuling } from '../../src/domain/review.ts';
import type { ReviewDraft } from '../../src/domain/review.ts';
import { draftFor, exec, finishOurHalf, game, makeConfig, outs, play, quick, withBases } from '../v05/helpers.ts';
import type { Base, GameState, Outcome, PlateAppearanceRecord } from '../../src/domain/types.ts';

type Draft = ReturnType<typeof draftFor>;
const records = (s: GameState): readonly PlateAppearanceRecord[] => s.view.plateAppearances ?? [];
const last = (s: GameState) => records(s).at(-1)!;
const count = (...rs: PlateAppearanceRecord[]) => rs.reduce(addRecord, zeroClutch());
const runnerFrom = (d: Draft, base: 0 | Base) => d.p.participants.find(x => x.from === base)!.runner.id;
/** Save a reviewed play: edit the proposed draft, check it is valid, then save it. */
function reviewed(s: GameState, outcome: Outcome, edit: (d: Draft) => ReviewDraft, options: Parameters<typeof draftFor>[2] = {}): GameState {
  const d = draftFor(s, outcome, options), draft = edit(d);
  return exec(s, draft.action, d.eventId);
}
/** Assert the situational counters of one record (fields not listed must be zero). */
function expectCounters(c: ClutchCounters, expected: Partial<ClutchCounters>) {
  assert.deepEqual(c, { ...zeroClutch(), ...expected });
}
const roe = () => game({ gameplay: g => ({ ...g, roeEnabled: true }) });

// ---- Requirement 2: RISP classification and counters, by bases and outs ----

test('B-212 R2: empty bases and first base only are not RISP; no counter moves', () => {
  const empty = last(play(game(), '1B'));
  assert.equal(isRisp(empty), false); expectCounters(count(empty), {});
  const first = last(play(withBases(game(), 0b001), '2B'));
  assert.ok(first.basesBefore[1]); assert.equal(isRisp(first), false); assert.equal(isThirdBaseOpportunity(first), false); expectCounters(count(first), {});
});

test('B-212 R2: a single with a runner on second counts one RISP PA, AB, H and TB, and no 3B opportunity', () => {
  const r = last(play(withBases(game(), 0b010), '1B'));
  assert.equal(isRisp(r), true); assert.equal(isThirdBaseOpportunity(r), false);
  const c = count(r);
  assert.equal(c.PA, 1); assert.equal(c.AB, 1); assert.equal(c.H, 1); assert.equal(c.TB, 1); assert.equal(c.opp3B, 0); assert.equal(c.sr3b, 0);
  assert.equal(c.RBI, r.credit.RBI, 'RISP RBI is the play credit');
});

test('B-212 R2/R5.7: a strikeout with a runner on third and none out: RISP PA and AB, 1 opportunity, 1 SR3B', () => {
  const r = last(play(withBases(game(), 0b100), 'K'));
  assert.equal(r.outsBefore, 0); expectCounters(count(r), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R2/R4: first and third with one out, a fly out with the runners holding is an SR3B', () => {
  const s = outs(withBases(game(), 0b101), 1), r = last(play(s, 'airout', undefined, { caught: 'fly' }));
  assert.equal(r.outsBefore, 1); assert.ok(r.basesBefore[1] && r.basesBefore[3]);
  expectCounters(count(r), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R2.3/R4.2: bases loaded with two outs, a groundout counts once for RISP and never as a 3B opportunity', () => {
  const s = outs(withBases(game(), 0b111), 2), r = last(play(s, 'groundout'));
  assert.equal(r.outsBefore, 2); assert.equal(Object.keys(r.basesBefore).length, 3);
  assert.equal(isThirdBaseOpportunity(r), false); assert.equal(isSr3b(r), false);
  expectCounters(count(r), { PA: 1, AB: 1 });
});

test('B-212 R2.5: a runner on second is RISP with 0, 1 and 2 outs; a double counts 2B and TB', () => {
  for (const n of [0, 1, 2]) {
    const r = last(play(outs(withBases(game(), 0b010), n), '2B'));
    assert.equal(r.outsBefore, n); assert.equal(isRisp(r), true);
    const c = count(r); assert.equal(c.PA, 1); assert.equal(c.H, 1); assert.equal(c['2B'], 1); assert.equal(c.TB, 2);
  }
});

test('B-212 R2.4: HR equals HR_F plus HR_I with a runner in scoring position', () => {
  const fence = count(last(play(withBases(game(), 0b010), 'HR'))), inside = count(last(play(withBases(game(), 0b100), 'HRI')));
  assert.equal(fence.HR, 1); assert.equal(fence.TB, 4); assert.equal(inside.HR, 1); assert.equal(inside.sr3b, 0, 'a hit is never an SR3B');
});

// ---- Requirement 4 and 5: third-base opportunities and stranded runners ----

test('B-212 R5.16: a walk with a runner on third and one out: 1 opportunity, no SR3B, RISP BB and no AB', () => {
  const r = last(play(outs(withBases(game(), 0b100), 1), 'BB'));
  expectCounters(count(r), { PA: 1, BB: 1, opp3B: 1 });
});

test('B-212 R4: a groundout that scores the runner from third: opportunity, no SR3B', () => {
  const s = withBases(game(), 0b100);
  const a = reviewed(s, 'groundout', d => reviewDestination(s, d.p, d.d, runnerFrom(d, 3), 'home')), r = last(a);
  assert.ok(r.countedRunIds.includes(r.basesBefore[3]!.runnerId)); assert.equal(r.batterOut, true);
  const c = count(r); assert.equal(c.opp3B, 1); assert.equal(c.sr3b, 0); assert.equal(c.PA, 1); assert.equal(c.AB + c.SF, 1);
});

test('B-212 R4: a groundout with the runner from third held is an SR3B', () => {
  const r = last(play(withBases(game(), 0b100), 'groundout'));
  expectCounters(count(r), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R5.5: a sacrifice fly scores the runner from third: RISP PA and SF, no AB, opportunity, no SR3B', () => {
  const s = withBases(game(), 0b100);
  const r = last(reviewed(s, 'airout', d => reviewDestination(s, d.p, d.d, runnerFrom(d, 3), 'home'), { caught: 'fly' }));
  assert.equal(r.credit.SF, 1);
  const c = count(r); assert.equal(c.PA, 1); assert.equal(c.SF, 1); assert.equal(c.AB, 0); assert.equal(c.opp3B, 1); assert.equal(c.sr3b, 0);
});

test('B-212 R5.6: a caught ball with the runner from third doubled off is an SR3B', () => {
  const s = withBases(game(), 0b100);
  const r = last(reviewed(s, 'airout', d => reviewCaughtOut(s, d.p, d.d, runnerFrom(d, 3), 'doubled-off'), { caught: 'line' }));
  expectCounters(count(r), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R5.1/R5.8: a double play with one out ends the half; the runner from third crosses but the run does not count: SR3B', () => {
  const s = outs(withBases(game(), 0b101), 1);
  const a = reviewed(s, 'GIDP', d => reviewDestination(s, d.p, d.d, runnerFrom(d, 3), 'home')), r = last(a);
  assert.equal(a.view.outs, 3); assert.ok(!r.countedRunIds.includes(r.basesBefore[3]!.runnerId));
  expectCounters(count(r), { PA: 1, AB: 1, GIDP: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R5.2: a double play with none out; the runner from third scores and the run counts: no SR3B', () => {
  const s = withBases(game(), 0b101);
  const r = last(reviewed(s, 'GIDP', d => reviewDestination(s, d.p, d.d, runnerFrom(d, 3), 'home')));
  assert.ok(r.countedRunIds.includes(r.basesBefore[3]!.runnerId));
  const c = count(r); assert.equal(c.GIDP, 1); assert.equal(c.opp3B, 1); assert.equal(c.sr3b, 0);
});

test('B-212 R5.3 (Q-27): a fielder’s choice with the runner from third retired at home is an SR3B although the batter is safe', () => {
  const r = last(play(withBases(game(), 0b100), 'FC'));
  assert.equal(r.batterOut, false);
  expectCounters(count(r), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R5.3 (Q-27): a fielder’s choice with the runner from third held is an SR3B', () => {
  const r = last(play(withBases(game(), 0b101), 'FC'));
  assert.equal(r.batterOut, false); assert.ok(!r.countedRunIds.includes(r.basesBefore[3]!.runnerId));
  expectCounters(count(r), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R5.15: a fielder’s choice that scores the runner from third: opportunity, no SR3B', () => {
  const s = withBases(game(), 0b101);
  const r = last(reviewed(s, 'FC', d => reviewDestination(s, d.p, d.d, runnerFrom(d, 3), 'home')));
  assert.ok(r.countedRunIds.includes(r.basesBefore[3]!.runnerId));
  const c = count(r); assert.equal(c.opp3B, 1); assert.equal(c.sr3b, 0);
});

test('B-212 R5.4 (Q-27): reached on error with the runner from third held is an SR3B', () => {
  const s = withBases(roe(), 0b100);
  const r = last(reviewed(s, 'ROE', d => reviewDestination(s, d.p, d.d, runnerFrom(d, 3), 3)));
  assert.equal(r.outcome, 'ROE'); assert.equal(r.batterOut, false); assert.deepEqual(r.countedRunIds, []);
  expectCounters(count(r), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
});

test('B-212 R5.15: reached on error that scores the runner from third: opportunity, no SR3B', () => {
  const r = last(play(withBases(roe(), 0b100), 'ROE'));
  assert.ok(r.countedRunIds.includes(r.basesBefore[3]!.runnerId));
  const c = count(r); assert.equal(c.opp3B, 1); assert.equal(c.sr3b, 0); assert.equal(c.AB, 1); assert.equal(c.H, 0);
});

test('B-212 R4.7/Q-28: a single with the runner from third held, and a single with the batter out stretching, are never SR3B', () => {
  const held = withBases(game(), 0b100);
  const h = last(reviewed(held, '1B', d => reviewDestination(held, d.p, d.d, runnerFrom(d, 3), 3)));
  assert.deepEqual(h.countedRunIds, []); assert.equal(h.credit.H, 1);
  const hc = count(h); assert.equal(hc.opp3B, 1); assert.equal(hc.sr3b, 0); assert.equal(hc.H, 1);
  const s = withBases(game(), 0b100);
  const st = last(reviewed(s, '1B', d => reviewDestination(s, d.p, d.d, runnerFrom(d, 0), 'out')));
  assert.equal(st.batterOut, true); assert.equal(st.credit.H, 1);
  const sc = count(st); assert.equal(sc.opp3B, 1); assert.equal(sc.sr3b, 0); assert.equal(sc.AB, 1); assert.equal(sc.H, 1); assert.equal(sc.TB, 1);
});

test('B-212 R5.9: a courtesy runner on third keeps the original runner id and the same SR3B rule', () => {
  let s = game({ gameplay: g => ({ ...g, courtesy: { policy: 'last-out', sameBatterOnce: false } }) });
  s = withBases(s, 0b100); const original = s.view.bases[3]!.id;
  s = exec(s, { type: 'courtesyRunner', runnerId: original, playerId: 'p10' });
  assert.equal(s.view.bases[3]!.runBy, 'p10');
  const k = last(play(s, 'K'));
  assert.equal(k.basesBefore[3]!.runnerId, original); expectCounters(count(k), { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
  const scored = withBases(game({ gameplay: g => ({ ...g, courtesy: { policy: 'last-out', sameBatterOnce: false } }) }), 0b100);
  const withCr = exec(scored, { type: 'courtesyRunner', runnerId: scored.view.bases[3]!.id, playerId: 'p10' });
  const hit = last(play(withCr, '1B'));
  assert.ok(hit.countedRunIds.includes(hit.basesBefore[3]!.runnerId), 'the courtesy runner’s run counts under the original runner id');
  assert.equal(count(hit).sr3b, 0);
});

test('B-212 R5.10: a substitution between plate appearances: the next record is the substitute’s, from the bases and outs before it', () => {
  let s = outs(withBases(game(), 0b010), 1);
  const slot = s.config.lineup[s.view.cursor % s.config.lineup.length].slotId;
  s = exec(s, { type: 'substitute', slotId: slot, playerId: 'p10' });
  const r = last(play(s, 'K'));
  assert.equal(r.batterId, 'p10'); assert.equal(r.outsBefore, 1); assert.ok(r.basesBefore[2]);
  expectCounters(count(r), { PA: 1, AB: 1 });
});

test('B-212 R5.11: a runner out between plays that ends the half adds no plate appearance', () => {
  let s = outs(withBases(game(), 0b100), 2); const before = records(s).length;
  s = exec(s, { type: 'runnerOut', runnerId: s.view.bases[3]!.id });
  assert.equal(s.view.outs, 3); assert.equal(records(s).length, before);
});

test('B-212 R5.12/R5.13: an absent-slot auto-out with a runner on second: never an opportunity, resolved credit counts for RISP', () => {
  let s = game({ players: 4, bench: 0, gameplay: g => ({ ...g, absence: { policy: 'auto-out', repeat: 'once', stat: 'pending' } }) });
  s = withBases(s, 0b100);
  const slot = s.config.lineup[s.view.cursor % s.config.lineup.length].slotId;
  s = exec(s, { type: 'availability', slotId: slot, available: false });
  const id = 'absent-1', a = exec(s, { type: 'absentOut', slotId: slot }, id), r = last(a);
  assert.equal(r.kind, 'absent-out'); assert.ok(r.basesBefore[3]);
  assert.equal(isThirdBaseOpportunity(r), false); assert.equal(isSr3b(r), false);
  expectCounters(count(r), { pending: true });
  const resolved = exec(a, { type: 'statResolve', targetId: id, playerId: r.batterId, values: { PA: 1, AB: 1 }, basis: 'league office' });
  expectCounters(count(records(resolved).find(x => x.unitId === id)!), { PA: 1, AB: 1 });
});

test('B-212 R5.14: an XFR with pending AB, H and TB on a RISP plate appearance counts the PA now and the AB after resolution', () => {
  let s = game({ profile: 'seed-mls' }); s = withBases(s, 0b001); s = play(s, 'HR'); s = play(s, 'HR'); s = withBases(s, 0b010);
  const d = draftFor(s, 'XFR');
  const draft = reviewRuling(s, d.p, reviewRuling(s, d.p, d.d, { note: 'Over limit: batter out, runner returns' }), { countEffect: 'unresolved' });
  const a = exec(s, draft.action, d.eventId), r = last(a);
  assert.equal(isRisp(r), true);
  const c = count(r); assert.equal(c.PA, 1); assert.equal(c.AB, 0); assert.equal(c.pending, true);
  const resolved = exec(a, { type: 'statResolve', targetId: d.eventId, playerId: r.batterId, values: { AB: 1, H: 0, TB: 0 }, basis: 'league office: counts as an out' });
  const rc = count(records(resolved).find(x => x.unitId === d.eventId)!); assert.equal(rc.AB, 1); assert.equal(rc.pending, false);
});

test('B-212 R4.5: a record adds at most one opportunity and one SR3B; counters sum over records and across games', () => {
  const s = withBases(game(), 0b100), k = last(play(s, 'K')), bb = last(play(s, 'BB'));
  const c = count(k, bb); assert.equal(c.opp3B, 2); assert.equal(c.sr3b, 1); assert.equal(c.PA, 2); assert.equal(c.AB, 1); assert.equal(c.BB, 1);
  assert.deepEqual(addCounters(count(k), count(bb)), c);
  assert.deepEqual(addCounters(zeroClutch(), c), c);
});

// ---- Requirement 3 and 4.8/4.9: rates ----

test('B-212 R3.5/R3.6/R4.9: zero denominators make every rate undefined', () => {
  assert.deepEqual(clutchRates(zeroClutch()), { AVG: null, OBP: null, SLG: null, OPS: null, SR3BPct: null });
});

test('B-212 R3.6: RISP walks only: OBP is defined, AVG, SLG and OPS are undefined', () => {
  const s = withBases(game(), 0b010), c = count(last(play(s, 'BB')), last(play(s, 'BB')));
  assert.deepEqual(clutchRates(c), { AVG: null, OBP: 1, SLG: null, OPS: null, SR3BPct: null });
  const sf = { ...zeroClutch(), PA: 1, SF: 1 };
  assert.deepEqual(clutchRates(sf), { AVG: null, OBP: 0, SLG: null, OPS: null, SR3BPct: null });
});

test('B-212 R3.1 to R3.4: rates use the existing rates() formulas over the RISP counters', () => {
  const c: ClutchCounters = { ...zeroClutch(), PA: 7, AB: 5, H: 2, '2B': 1, HR: 0, TB: 3, BB: 1, SF: 1, opp3B: 3, sr3b: 1 };
  const expected = rates({ ...zeroStats(), PA: 7, AB: 5, H: 2, '2B': 1, TB: 3, BB: 1, SF: 1 });
  const r = clutchRates(c);
  assert.equal(r.AVG, 2 / 5); assert.equal(r.OBP, 3 / 7); assert.equal(r.SLG, 3 / 5);
  assert.equal(r.AVG, expected.AVG); assert.equal(r.OBP, expected.OBP); assert.equal(r.SLG, expected.SLG); assert.equal(r.OPS, expected.OPS);
  assert.equal(r.SR3BPct, 100 / 3);
});

test('B-212 R4.8: SR3B% is 100 times SR3B over 3B OPP, formatted with one decimal', () => {
  assert.equal(clutchRates({ ...zeroClutch(), opp3B: 4, sr3b: 0 }).SR3BPct, 0);
  assert.equal(clutchRates({ ...zeroClutch(), opp3B: 2, sr3b: 2 }).SR3BPct, 100);
  assert.equal(formatPercent(100 / 3), '33.3%'); assert.equal(formatPercent(0), '0.0%'); assert.equal(formatPercent(100), '100.0%'); assert.equal(formatPercent(200 / 3), '66.7%');
});

// ---- Requirements 6 to 8: included records, game, season and career aggregation, historical games (task 3.2) ----

test('B-212 R6.1/R6.2: a reverted game counts only innings up to the official cutoff; the actual treatment counts every inning', () => {
  let s = withBases(game(), 0b010); s = play(s, '1B'); s = finishOurHalf(s); s = quick(s, 0);
  s = withBases(s, 0b100); s = play(s, 'K');
  const k = last(s); assert.equal(k.inning, 2);
  const reverted = exec(s, { type: 'endGame', reason: 'time', treatment: 'revert', note: 'test' });
  assert.equal(reverted.view.control.ended!.officialCutoff, 1);
  assert.ok(includedRecords(reverted).every(r => r.inning <= 1)); assert.ok(includedRecords(reverted).length < records(reverted).length);
  assert.equal(gameClutch(reverted)[k.batterId], undefined, 'the inning-2 strikeout is not counted');
  expectCounters(gameClutch(reverted).p1, { PA: 1, AB: 1, H: 1, TB: 1 });
  const actual = exec(s, { type: 'endGame', reason: 'time', treatment: 'actual', note: 'test' });
  assert.deepEqual(includedRecords(actual), records(actual));
  expectCounters(gameClutch(actual)[k.batterId], { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
  assert.deepEqual(includedRecords({ ...s, view: { ...s.view, plateAppearances: undefined } }), []);
});

test('B-212 R6.3: an XFR with pending AB, H and TB marks the player row pending until it is resolved', () => {
  let s = game({ profile: 'seed-mls' }); s = withBases(s, 0b001); s = play(s, 'HR'); s = play(s, 'HR'); s = withBases(s, 0b010);
  const d = draftFor(s, 'XFR');
  const draft = reviewRuling(s, d.p, reviewRuling(s, d.p, d.d, { note: 'Over limit: batter out, runner returns' }), { countEffect: 'unresolved' });
  const a = exec(s, draft.action, d.eventId), batter = last(a).batterId;
  const row = gameClutch(a)[batter]; assert.equal(row.pending, true); assert.equal(row.PA, 1); assert.equal(row.AB, 0);
  const resolved = exec(a, { type: 'statResolve', targetId: d.eventId, playerId: batter, values: { AB: 1, H: 0, TB: 0 }, basis: 'league office: counts as an out' });
  const after = gameClutch(resolved)[batter]; assert.equal(after.pending, false); assert.equal(after.AB, 1);
});

/** One game: p1 singles with a runner on second, p2 strikes out with runners on first and third and none out. */
const sample = () => play(play(withBases(game(), 0b010), '1B'), 'K');
const renamed = (name: string) => { const c = makeConfig(), r = createGame({ ...c, roster: c.roster.map(p => p.id === 'p1' ? { ...p, name } : p) }); if (!r.ok) throw Error(r.error.message); return play(play(withBases(r.state, 0b010), '1B'), 'K'); };

test('B-212 R7.1: one game: counters by roster player id', () => {
  const g = gameClutch(sample());
  expectCounters(g.p1, { PA: 1, AB: 1, H: 1, TB: 1 });
  expectCounters(g.p2, { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
  expectCounters(g.p0, {}); assert.equal(g.p5, undefined, 'a player with no plate appearance has no entry');
});

test('B-212 R7.2/R7.3/R3.7: a season of three games sums counters by Person_Key in any order, before any rate', () => {
  const big = play(play(withBases(game(), 0b100), 'BB'), 'K'); // p1 walks with a runner on third; p2 strikes out, first and third, none out
  const season = [sample(), sample(), big], m = aggregateClutch(season);
  const p1 = m.get(personKey('P1', '1'))!;
  expectCounters(p1, { PA: 3, AB: 2, H: 2, TB: 2, BB: 1, opp3B: 1 });
  expectCounters(m.get(personKey('P2', '2'))!, { PA: 3, AB: 3, opp3B: 3, sr3b: 3 });
  assert.deepEqual(aggregateClutch([...season].reverse()), m); assert.deepEqual(aggregateClutch([season[2], season[0], season[1]]), m);
  assert.equal(clutchRates(p1).AVG, 1); assert.equal(clutchRates(p1).OBP, 1);
  // A renamed player is another person (seasonView's rule), although the roster id is the same.
  const r = aggregateClutch([sample(), renamed('Pat')]);
  expectCounters(r.get(personKey('P1', '1'))!, { PA: 1, AB: 1, H: 1, TB: 1 }); expectCounters(r.get(personKey('Pat', '1'))!, { PA: 1, AB: 1, H: 1, TB: 1 });
});

test('B-212 R7.5: two seasons as a career use the same function and equal the sum of the season counters', () => {
  const first = [sample(), sample()], second = [sample(), sample(), sample()], career = aggregateClutch([...first, ...second]);
  const a = aggregateClutch(first), b = aggregateClutch(second);
  for (const [k, c] of career) assert.deepEqual(c, addCounters(a.get(k) ?? zeroClutch(), b.get(k) ?? zeroClutch()), k);
  expectCounters(career.get(personKey('P1', '1'))!, { PA: 5, AB: 5, H: 5, TB: 5 });
  assert.equal(aggregateClutch([]).size, 0);
});

test('B-212 R8.1/R8.3: a hand-written schema-4 backup with a v0.5-era config (no sacFly, no courtesy) gains clutch figures on replay', () => {
  const config = makeConfig(); // the frozen v0.8.0 built-in profile, as a v0.5 to v0.8.0 game was saved
  assert.equal(config.league.gameplay.sacFly, undefined); assert.equal(config.league.gameplay.courtesy, undefined);
  const at = '2025-06-01T19:00:00.000Z';
  const events = [
    { id: 'h-1', at, action: { type: 'play', outcome: '2B', batterId: 'p0', movements: [{ runnerId: 'h-1:b', to: 2, rbi: false }], scoringOrder: [], outOrder: [] } },
    { id: 'h-2', at, action: { type: 'play', outcome: '1B', batterId: 'p1', movements: [{ runnerId: 'h-2:b', to: 1, rbi: false }, { runnerId: 'h-1:b', to: 3, advanceCause: 'batted-ball', rbi: false }], scoringOrder: [], outOrder: [] } },
    { id: 'h-3', at, action: { type: 'play', outcome: 'K', batterId: 'p2', movements: [{ runnerId: 'h-3:b', to: 'out', outKind: 'strikeout', outAt: 1, rbi: false }, { runnerId: 'h-2:b', to: 1, rbi: false }, { runnerId: 'h-1:b', to: 3, rbi: false }], scoringOrder: [], outOrder: ['h-3:b'] } },
  ];
  const json = JSON.stringify({ schemaVersion: 4, engine: 'diamond-v4', exportVersion: 'v0.5', config, events });
  const r = importBackup(json); assert.ok(r.ok);
  const g = gameClutch(r.state);
  expectCounters(g.p1, { PA: 1, AB: 1, H: 1, TB: 1 }); expectCounters(g.p2, { PA: 1, AB: 1, opp3B: 1, sr3b: 1 });
  assert.equal(JSON.parse(backupJson(r.state)).events.length, 3); assert.equal('plateAppearances' in JSON.parse(backupJson(r.state)), false, 'nothing derived is stored');
});

test('B-212 R8.2: a schema-3 record is left out by libraryGames and contributes no clutch figures', () => {
  const v3 = readFileSync(new URL('../fixtures/v04-schema3.json', import.meta.url), 'utf8');
  assert.equal(importBackup(v3).ok, false);
  const { games, unreadable } = libraryGames([{ gameId: 'old', json: v3, savedAt: '2024-01-01' }], null, importBackup);
  assert.equal(aggregateClutch(games.map(x => x.state)).size, 0);
  assert.equal(games.length, 0); assert.equal(unreadable, 1);
});

test('B-212 R8.4: zero counts, undefined rates and pending credit are distinguished', () => {
  // Zero: a player who batted, never with a runner in scoring position, has zero counters and undefined rates.
  const g = gameClutch(sample()); expectCounters(g.p0, {}); assert.deepEqual(clutchRates(g.p0), { AVG: null, OBP: null, SLG: null, OPS: null, SR3BPct: null });
  // A zero rate is a number: 0 hits in 1 RISP at-bat is AVG 0, and SR3B% 100 is defined.
  assert.equal(clutchRates(g.p2).AVG, 0); assert.equal(clutchRates(g.p2).SR3BPct, 100); assert.equal(g.p2.pending, false);
  // Pending is a separate flag on the row, not a rate value.
  let s = game({ players: 4, bench: 0, gameplay: x => ({ ...x, absence: { policy: 'auto-out', repeat: 'once', stat: 'pending' } }) });
  s = withBases(s, 0b010);
  const slot = s.config.lineup[s.view.cursor % s.config.lineup.length].slotId;
  s = exec(exec(s, { type: 'availability', slotId: slot, available: false }), { type: 'absentOut', slotId: slot });
  const row = gameClutch(s)[last(s).batterId];
  expectCounters(row, { pending: true }); assert.deepEqual(clutchRates(row), { AVG: null, OBP: null, SLG: null, OPS: null, SR3BPct: null });
});
