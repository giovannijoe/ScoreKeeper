// B-212 (v1.0.0 clutch hitting analytics): Properties 1 to 3 over random legal games.
// Property 1: Credit equals the standard statistics (Requirements 1.2, 1.6, 2.6, 6.1, 6.2, 6.4).
// Property 2: Records match the pre-play state, reference model (Requirements 1.1, 1.3, 1.4, 4.4).
// Property 3: Undo leaves no trace (Requirement 1.7).
// Games are built only through the public Engine and the v0.5 test helpers; a transition the Engine rejects is skipped.
import assert from 'node:assert/strict';
import test from 'node:test';
import fc from 'fast-check';
import { latestActiveEvent, proposePlay, replay } from '../../src/domain/engine.ts';
import { confirmationAction } from '../../src/domain/controller.ts';
import { officialProjection } from '../../src/domain/export.ts';
import { isOurHalf } from '../../src/domain/rules.ts';
import { endHalf, exec, finishOurHalf, game, nextId, play, quick, withBases } from '../v05/helpers.ts';
import type { ClutchCreditField, GameEvent, GameState, Outcome, PlateAppearanceRecord, PlayAction } from '../../src/domain/types.ts';

const RUNS = 100;
const FIELDS: readonly ClutchCreditField[] = ['PA', 'AB', 'H', '2B', '3B', 'HR_F', 'HR_I', 'TB', 'BB', 'SF', 'RBI', 'GIDP'];
const OUTCOMES: readonly Outcome[] = ['1B', '2B', '3B', 'HRI', 'BB', 'K', 'groundout', 'airout', 'GIDP', 'FC'];
const records = (s: GameState): readonly PlateAppearanceRecord[] => s.view.plateAppearances ?? [];
const basesOf = (s: GameState) => Object.fromEntries(Object.entries(s.view.bases).map(([b, r]) => [b, { runnerId: r!.id, playerId: r!.playerId }]));

type Step =
  | { t: 'play'; o: Outcome; opp: number }
  | { t: 'undo'; opp: number }
  | { t: 'pair'; opp: number }               // coed male walk + female elected walk as one atomic group
  | { t: 'bases'; mask: number; opp: number } // withBases: hits that hold earlier runners
  | { t: 'finish'; opp: number };            // finishOurHalf
interface Script { side: 'home' | 'away'; coed: boolean; steps: Step[]; ending: 'none' | 'actual' | 'revert' }

const opp = fc.integer({ min: 0, max: 3 });
const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 12, arbitrary: fc.record({ t: fc.constant('play' as const), o: fc.constantFrom(...OUTCOMES), opp }) },
  { weight: 3, arbitrary: fc.record({ t: fc.constant('undo' as const), opp }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('pair' as const), opp }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('bases' as const), mask: fc.integer({ min: 1, max: 7 }), opp }) },
  { weight: 1, arbitrary: fc.record({ t: fc.constant('finish' as const), opp }) },
);
const script: fc.Arbitrary<Script> = fc.record({
  side: fc.constantFrom('home' as const, 'away' as const), coed: fc.boolean(),
  steps: fc.array(step, { minLength: 1, maxLength: 60, size: 'max' }), ending: fc.constantFrom('none' as const, 'actual' as const, 'revert' as const),
});

const attempt = (s: GameState, f: (s: GameState) => GameState): GameState => { try { return f(s); } catch { return s; } };
/** Bring the game to our half with no stopped half pending; null when the game is over or cannot move on. */
function toOurTurn(s: GameState, runs: number): GameState | null {
  for (let guard = 0; guard < 4; guard++) {
    if (s.view.status !== 'active') return null;
    if (s.view.stopReason) { const n = attempt(s, endHalf); if (n === s) return null; s = n; continue; }
    if (isOurHalf(s.config, s.view)) return s;
    let n = attempt(s, x => quick(x, runs));
    if (n === s) n = attempt(s, endHalf);
    if (n === s) return null;
    s = n;
  }
  return s.view.status === 'active' && isOurHalf(s.config, s.view) && !s.view.stopReason ? s : null;
}
function coedPair(s: GameState): GameState {
  const maleId = nextId(), male = confirmationAction(proposePlay(s, 'BB', maleId)), afterMale = exec(s, male, maleId);
  const femaleId = nextId(), female = confirmationAction(proposePlay(afterMale, 'BB', femaleId, { elected: true }));
  return exec(s, { type: 'group', label: 'Coed walk pair', children: [{ id: maleId, action: male }, { id: femaleId, action: female }] }, nextId('grp'));
}
/** Play a script; every rejected transition is skipped. */
function build(sc: Script): GameState {
  let s = game({ side: sc.side, ...(sc.coed ? { categories: Array.from({ length: 12 }, (_, i) => (i % 2 ? 'F' : 'M') as 'M' | 'F'), gameplay: g => ({ ...g, coed: { enabled: true, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] }, absence: { ...g.absence, policy: 'skip' } }) } : {}) });
  for (const st of sc.steps) {
    if (st.t === 'undo') { const last = latestActiveEvent(s); if (last) s = attempt(s, x => exec(x, { type: 'undo', targetId: last.id })); continue; }
    const ours = toOurTurn(s, st.opp); if (!ours) break; s = ours;
    if (st.t === 'play') s = attempt(s, x => play(x, st.o));
    else if (st.t === 'pair') s = attempt(s, coedPair);
    else if (st.t === 'bases') s = attempt(s, x => withBases(x, st.mask));
    else s = attempt(s, finishOurHalf);
  }
  if (sc.ending !== 'none' && s.view.status === 'active') s = attempt(s, x => exec(x, { type: 'endGame', reason: 'time', treatment: sc.ending as 'actual' | 'revert', note: 'test' }));
  return s;
}
/** The active events: each undo removes the latest active unit (mirrors the Engine's LIFO rule). */
function activeOnly(events: readonly GameEvent[]): GameEvent[] {
  const active: GameEvent[] = [];
  for (const e of events) { if (e.action.type === 'undo') active.pop(); else active.push(e); }
  return active;
}
/** Design: a reverted game includes records with inning <= officialCutoff; otherwise all records. */
function includedInline(s: GameState): readonly PlateAppearanceRecord[] {
  const ended = s.view.control.ended;
  return ended?.treatment === 'revert' ? records(s).filter(r => r.inning <= ended.officialCutoff) : records(s);
}
const sumBy = (rs: readonly PlateAppearanceRecord[], player: string, f: ClutchCreditField) => rs.reduce((t, r) => t + (r.batterId === player ? r.credit[f] : 0), 0);

test('B-212 Property 1: Credit equals the standard statistics (all records and the official projection)', () => {
  // **Validates: Requirements 1.2, 1.6, 2.6, 6.1, 6.2, 6.4**
  fc.assert(fc.property(script, sc => {
    const s = build(sc), official = officialProjection(s).stats, included = includedInline(s);
    for (const player of s.config.roster.map(p => p.id)) for (const f of FIELDS) {
      assert.equal(sumBy(records(s), player, f), s.view.stats[player][f], `${player} ${f}: records vs view.stats`);
      assert.equal(sumBy(included, player, f), official[player][f], `${player} ${f}: included records vs official projection`);
    }
  }), { numRuns: RUNS });
});

test('B-212 Property 2: Records match the pre-play state (reference model)', () => {
  // **Validates: Requirements 1.1, 1.3, 1.4, 4.4**
  fc.assert(fc.property(script, sc => {
    const s = build(sc), active = activeOnly(s.events);
    // Reference: every active play of our team, group children in order, with the events that precede it.
    const expected: { id: string; action: PlayAction; before: GameEvent[] }[] = [];
    active.forEach((e, i) => {
      if (e.action.type === 'play') expected.push({ id: e.id, action: e.action, before: active.slice(0, i) });
      else if (e.action.type === 'group') e.action.children.forEach((c, k) => {
        if (c.action.type !== 'play') return;
        const earlier = e.action.type === 'group' ? e.action.children.slice(0, k).map(x => ({ id: x.id, at: e.at, action: x.action })) : [];
        expected.push({ id: c.id, action: c.action, before: [...active.slice(0, i), ...earlier] });
      });
    });
    const plays = records(s).filter(r => r.kind === 'play');
    assert.deepEqual(plays.map(r => r.unitId), expected.map(x => x.id), 'one record per active play, in order');
    plays.forEach((r, i) => {
      const x = expected[i], pre = replay(s.config, x.before);
      assert.ok(pre.ok, 'the prefix before a play replays');
      assert.equal(r.batterId, x.action.batterId); assert.equal(r.outcome, x.action.outcome);
      assert.equal(r.outsBefore, pre.state.view.outs ?? 0, `${r.unitId} outsBefore`);
      assert.deepEqual(r.basesBefore, basesOf(pre.state), `${r.unitId} basesBefore`);
      assert.deepEqual(r.countedRunIds, s.view.creditedRuns[r.unitId], `${r.unitId} countedRunIds`);
    });
  }), { numRuns: RUNS });
});

test('B-212 Property 3: Undo leaves no trace', () => {
  // **Validates: Requirements 1.7**
  fc.assert(fc.property(script, sc => {
    const s = build(sc), full = replay(s.config, s.events), clean = replay(s.config, activeOnly(s.events));
    assert.ok(full.ok && clean.ok);
    assert.deepEqual(full.state.view.plateAppearances, clean.state.view.plateAppearances);
  }), { numRuns: RUNS });
});
// Properties 4 to 6: classification, counters and rates over generated PA_Records and counters (task 3.4 to 3.6).
import { addRecord, clutchRates, isRisp, isSr3b, isThirdBaseOpportunity, zeroClutch } from '../../src/domain/clutch.ts';
import type { ClutchCounters } from '../../src/domain/clutch.ts';
import { rates, zeroStats } from '../../src/domain/engine.ts';
import type { Base, CreditField } from '../../src/domain/types.ts';
const ALL_OUTCOMES: readonly Outcome[] = ['1B', '2B', '3B', 'HR', 'HRI', 'BB', 'airout', 'groundout', 'K', 'GIDP', 'IFF', 'FC', 'ROE', 'XFR'];
const PENDING_FIELDS: readonly CreditField[] = ['PA', 'AB', 'H', 'TB', 'RBI'];
const small = fc.nat({ max: 4 });
const credit: fc.Arbitrary<Record<ClutchCreditField, number>> = fc.record({
  PA: fc.nat({ max: 1 }), AB: fc.nat({ max: 1 }), H: small, '2B': small, '3B': small, HR_F: small, HR_I: small,
  TB: small, BB: small, SF: small, RBI: small, GIDP: small,
});
const paRecord: fc.Arbitrary<PlateAppearanceRecord> = fc.record({
  mask: fc.integer({ min: 0, max: 7 }), tag: fc.nat({ max: 999 }), outs: fc.integer({ min: 0, max: 2 }),
  kind: fc.constantFrom('play' as const, 'absent-out' as const), outcome: fc.constantFrom(...ALL_OUTCOMES), batterOut: fc.boolean(),
  credit, thirdCounted: fc.boolean(), otherCounted: fc.subarray(['r1', 'r2', 'batter']), pending: fc.subarray([...PENDING_FIELDS]),
}).map(g => {
  const basesBefore: Partial<Record<Base, { runnerId: string; playerId: string }>> = {};
  for (const b of [1, 2, 3] as const) if (g.mask & (1 << (b - 1))) basesBefore[b] = { runnerId: `run${b}-${g.tag}`, playerId: `p${b}` };
  const countedRunIds = [...g.otherCounted.map(x => `${x}-${g.tag}`), ...(g.thirdCounted && basesBefore[3] ? [basesBefore[3].runnerId] : [])];
  return {
    unitId: `u${g.tag}`, kind: g.kind, ...(g.kind === 'play' ? { outcome: g.outcome } : {}), batterId: 'batter', inning: 1, half: 'top' as const,
    outsBefore: g.outs, basesBefore, batterOut: g.kind === 'absent-out' ? true : g.batterOut, countedRunIds, credit: g.credit, pending: g.pending,
  };
});
const RISP_KEYS = ['PA', 'AB', 'H', '2B', '3B', 'HR', 'TB', 'BB', 'SF', 'RBI', 'GIDP'] as const;
const creditOf = (r: PlateAppearanceRecord, k: typeof RISP_KEYS[number]) => k === 'HR' ? r.credit.HR_F + r.credit.HR_I : r.credit[k];
test('B-212 Property 4: Classification predicates match the definitions', () => {
  // **Validates: Requirements 2.1, 2.3, 2.5, 4.1, 4.3, 4.5**
  fc.assert(fc.property(paRecord, r => {
    const b = r.basesBefore, risp = b[2] !== undefined || b[3] !== undefined;
    const opp = r.kind === 'play' && b[3] !== undefined && r.outsBefore <= 1;
    const sr = opp && r.credit.H === 0 && !r.countedRunIds.includes(b[3]!.runnerId) && (r.batterOut || r.outcome === 'FC' || r.outcome === 'ROE');
    assert.equal(isRisp(r), risp, 'isRisp');
    assert.equal(isThirdBaseOpportunity(r), opp, 'isThirdBaseOpportunity');
    assert.equal(isSr3b(r), sr, 'isSr3b');
    const c = addRecord(zeroClutch(), r);
    assert.ok(c.PA <= 1 && c.opp3B <= 1 && c.sr3b <= 1, 'one record adds at most 1 to RISP PA, 3B OPP and SR3B');
    assert.equal(c.PA, risp ? r.credit.PA : 0); assert.equal(c.opp3B, opp ? 1 : 0); assert.equal(c.sr3b, sr ? 1 : 0);
  }), { numRuns: RUNS });
});
test('B-212 Property 5: Counters are filtered sums and stay bounded', () => {
  // **Validates: Requirements 2.4, 2.6, 4.5**
  fc.assert(fc.property(fc.array(paRecord, { maxLength: 40 }), rs => {
    const c = rs.reduce(addRecord, zeroClutch()), risp = rs.filter(r => r.basesBefore[2] !== undefined || r.basesBefore[3] !== undefined);
    for (const k of RISP_KEYS) {
      const sum = risp.reduce((t, r) => t + creditOf(r, k), 0), total = rs.reduce((t, r) => t + creditOf(r, k), 0);
      assert.equal(c[k], sum, `RISP ${k} is the credit sum over RISP records`);
      assert.ok(c[k] <= total, `RISP ${k} <= standard total`);
    }
    assert.equal(c.pending, risp.some(r => r.pending.length > 0), 'pending iff a RISP record holds pending fields');
    assert.ok(c.sr3b <= c.opp3B && c.opp3B <= rs.filter(r => r.kind === 'play').length, 'SR3B <= 3B OPP <= play records');
  }), { numRuns: RUNS });
});
const counters: fc.Arbitrary<ClutchCounters> = fc.record({
  PA: fc.nat({ max: 50 }), AB: fc.nat({ max: 50 }), H: fc.nat({ max: 50 }), '2B': fc.nat({ max: 20 }), '3B': fc.nat({ max: 20 }), HR: fc.nat({ max: 20 }),
  TB: fc.nat({ max: 200 }), BB: fc.nat({ max: 20 }), SF: fc.nat({ max: 10 }), RBI: fc.nat({ max: 50 }), GIDP: fc.nat({ max: 10 }),
  opp3B: fc.nat({ max: 30 }), sr3b: fc.nat({ max: 30 }), pending: fc.boolean(),
});
test('B-212 Property 6: Rates agree with the existing rate rules', () => {
  // **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.8, 4.9**
  fc.assert(fc.property(counters, c => {
    const std = rates({ ...zeroStats(), PA: c.PA, AB: c.AB, H: c.H, '2B': c['2B'], '3B': c['3B'], HR_F: c.HR, TB: c.TB, BB: c.BB, SF: c.SF, RBI: c.RBI, GIDP: c.GIDP });
    const got = clutchRates(c);
    assert.equal(got.AVG, c.AB > 0 ? std.AVG : null, 'AVG');
    assert.equal(got.OBP, c.AB + c.BB + c.SF > 0 ? std.OBP : null, 'OBP');
    assert.equal(got.SLG, c.AB > 0 ? std.SLG : null, 'SLG');
    assert.equal(got.OPS, c.AB > 0 ? got.OBP! + got.SLG! : null, 'OPS');
    assert.equal(got.SR3BPct, c.opp3B > 0 ? (100 * c.sr3b) / c.opp3B : null, 'SR3B%');
  }), { numRuns: RUNS });
});
// Property 7: aggregation over 1 to 4 random legal games (task 3.7). Every game uses the helpers' roster (P0#0, P1#1, ...), so
// Person_Keys repeat across games and summation is exercised; a game may be renamed to give it Person_Keys of its own.
import { aggregateClutch, gameClutch } from '../../src/domain/clutch.ts';
import { personKey } from '../../src/domain/library.ts';
const COUNTER_KEYS = [...RISP_KEYS, 'opp3B', 'sr3b'] as const;
const shortScript: fc.Arbitrary<Script> = fc.record({
  side: fc.constantFrom('home' as const, 'away' as const), coed: fc.boolean(),
  steps: fc.array(step, { minLength: 1, maxLength: 25 }), ending: fc.constantFrom('none' as const, 'actual' as const, 'revert' as const),
});
const gameList = fc.array(fc.record({ sc: shortScript, renamed: fc.boolean() }), { minLength: 1, maxLength: 4 }).chain(gs =>
  fc.tuple(fc.constant(gs), fc.shuffledSubarray(gs.map((_, i) => i), { minLength: gs.length, maxLength: gs.length })));
/** Reference: per-game gameClutch counters keyed by Person_Key and summed field by field, without addCounters. */
function summedByPerson(states: readonly GameState[]): Map<string, ClutchCounters> {
  const out = new Map<string, ClutchCounters>();
  for (const s of states) for (const [playerId, c] of Object.entries(gameClutch(s))) {
    const p = s.config.roster.find(x => x.id === playerId)!, k = personKey(p.name, p.number);
    const acc = out.get(k) ?? zeroClutch();
    for (const f of COUNTER_KEYS) acc[f] += c[f];
    acc.pending = acc.pending || c.pending;
    out.set(k, acc);
  }
  return out;
}
const sorted = (m: Map<string, ClutchCounters>) => [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
test('B-212 Property 7: Aggregation sums before rating and ignores order', () => {
  // **Validates: Requirements 3.7, 7.2, 7.3, 7.5**
  fc.assert(fc.property(gameList, ([gs, order]) => {
    const states = gs.map(({ sc, renamed }, i) => {
      const s = build(sc);
      return renamed ? { ...s, config: { ...s.config, roster: s.config.roster.map(p => ({ ...p, name: `G${i} ${p.name}` })) } } : s;
    });
    const agg = aggregateClutch(states), expected = summedByPerson(states);
    assert.deepEqual(sorted(agg), sorted(expected), 'aggregate equals the field-wise sum by Person_Key');
    assert.deepEqual(sorted(aggregateClutch(order.map(i => states[i]))), sorted(agg), 'the same map for a permutation of the games');
    for (const [k, c] of expected) assert.deepEqual(clutchRates(agg.get(k)!), clutchRates(c), `${k}: rates of the aggregate equal rates of the sum`);
  }), { numRuns: RUNS });
});
// Property 8: listing and sorting rules (task 3.8). Listing drives clutchView itself with a synthetic SeasonView: clutchView reads
// only season.games[].state (config.roster, view.plateAppearances, view.control) and season.players, so each game is a minimal
// state holding generated PA_Records (paRecord above) for a generated roster. Expected counters come from addRecord (Property 5).
import { clutchView, sortClutchRows, OPP_3B_OPTIONS, RISP_AB_OPTIONS } from '../../src/domain/clutch.ts';
import type { ClutchCell, ClutchColumn, ClutchRow, ClutchSort } from '../../src/domain/clutch.ts';
import type { SeasonView } from '../../src/domain/library.ts';
const DEFAULT_SORT: ClutchSort = { column: 'ops', direction: 'desc' };
const COLUMNS: readonly ClutchColumn[] = ['player', 'rispAB', 'avg', 'ops', 'opp3B', 'sr3b', 'sr3bPct'];
const NAMES = ['Ana', 'ana', 'Bea', 'Cy', 'Dee'], NUMBERS = ['1', '2', '10', '9'];
const people = fc.uniqueArray(fc.record({ name: fc.constantFrom(...NAMES), number: fc.constantFrom(...NUMBERS) }), { maxLength: 8, selector: p => personKey(p.name, p.number) });
const listingCase = fc.record({
  people, minRispAB: fc.constantFrom(...RISP_AB_OPTIONS), min3BOpp: fc.constantFrom(...OPP_3B_OPTIONS),
  games: fc.array(fc.array(fc.record({ who: fc.nat({ max: 9 }), r: paRecord }), { maxLength: 30 }), { minLength: 1, maxLength: 3 }),
  listedOnly: fc.array(fc.boolean(), { minLength: 8, maxLength: 8 }), // false: the person is filtered out of season.players
});
test('B-212 Property 8a: clutchView lists exactly the rows meeting a minimum and masks the groups below it', () => {
  // **Validates: Requirements 11.3, 11.4, 11.5**
  fc.assert(fc.property(listingCase, ({ people: ps, minRispAB, min3BOpp, games, listedOnly }) => {
    const roster = ps.map((p, i) => ({ id: `pl${i}`, name: p.name, number: p.number }));
    const states = games.map(g => ({
      config: { roster },
      view: { plateAppearances: ps.length === 0 ? [] : g.map(({ who, r }) => ({ ...r, batterId: `pl${who % ps.length}` })), control: {} },
    }));
    const players = ps.filter((_, i) => listedOnly[i]).map(p => ({ key: personKey(p.name, p.number), name: p.name, number: p.number }));
    const season = { games: states.map(state => ({ state })), players } as unknown as SeasonView;
    const view = clutchView(season, { minRispAB, min3BOpp }, DEFAULT_SORT);
    const expected = new Map<string, ClutchCounters>();
    for (const s of states) for (const r of s.view.plateAppearances) {
      const p = roster.find(x => x.id === r.batterId)!, k = personKey(p.name, p.number);
      expected.set(k, addRecord(expected.get(k) ?? zeroClutch(), r));
    }
    const listed = players.filter(p => {
      const c = expected.get(p.key); if (!c) return false;
      return (c.PA >= 1 && c.AB >= minRispAB) || (c.opp3B >= 1 && c.opp3B >= min3BOpp);
    }).map(p => p.key).sort();
    assert.deepEqual(view.rows.map(r => r.key).sort(), listed, 'listed rows are exactly those meeting Requirement 11.3');
    assert.equal(view.filteredPlayers, players.length);
    const below: ClutchCell = { missing: 'below-minimum' };
    for (const row of view.rows) {
      const c = expected.get(row.key)!, rt = clutchRates(c);
      assert.deepEqual(row.counters, c, `${row.key}: true counters`);
      assert.equal(row.rispAB, c.AB); assert.equal(row.opp3B, c.opp3B); assert.equal(row.sr3b, c.sr3b);
      const show = (v: number | null, meets: boolean): ClutchCell => !meets ? below : v === null ? { missing: 'undefined' } : { value: v };
      assert.deepEqual(row.avg, show(rt.AVG, c.AB >= minRispAB), `${row.key}: AVG/RISP cell`);
      assert.deepEqual(row.ops, show(rt.OPS, c.AB >= minRispAB), `${row.key}: OPS/RISP cell`);
      assert.deepEqual(row.sr3bPct, show(rt.SR3BPct, c.opp3B >= min3BOpp), `${row.key}: SR3B% cell`);
    }
  }), { numRuns: RUNS });
});
const cellArb: fc.Arbitrary<ClutchCell> = fc.oneof(
  fc.integer({ min: 0, max: 4 }).map(v => ({ value: v / 4 })),
  fc.constantFrom({ missing: 'undefined' as const }, { missing: 'below-minimum' as const }),
);
const rowsArb: fc.Arbitrary<ClutchRow[]> = fc.array(fc.record({
  name: fc.constantFrom(...NAMES), number: fc.constantFrom(...NUMBERS), avg: cellArb, ops: cellArb, sr3bPct: cellArb,
  rispAB: fc.nat({ max: 3 }), opp3B: fc.nat({ max: 3 }), sr3b: fc.nat({ max: 3 }),
}), { maxLength: 20 }).map(rs => rs.map((r, i) => ({ ...r, key: `row${i}`, pending: false, counters: zeroClutch(), rates: clutchRates(zeroClutch()) })));
const sortArb: fc.Arbitrary<ClutchSort> = fc.record({ column: fc.constantFrom(...COLUMNS), direction: fc.constantFrom('asc' as const, 'desc' as const) });
const valueOf = (row: ClutchRow, column: Exclude<ClutchColumn, 'player'>): number | null => {
  const v = row[column]; return typeof v === 'number' ? v : 'value' in v ? v.value : null;
};
const person = (a: ClutchRow, b: ClutchRow) => a.name.localeCompare(b.name) || a.number.localeCompare(b.number);
test('B-212 Property 8b: sortClutchRows is a permutation with missing cells last and ties by name then number', () => {
  // **Validates: Requirements 10.4, 10.5**
  fc.assert(fc.property(rowsArb, sortArb, (rows, sort) => {
    const out = sortClutchRows(rows, sort), sign = sort.direction === 'asc' ? 1 : -1;
    assert.deepEqual(out.map(r => r.key).sort(), rows.map(r => r.key).sort(), 'a permutation');
    for (let i = 1; i < out.length; i++) {
      const a = out[i - 1], b = out[i];
      if (sort.column === 'player') { assert.ok(sign * person(a, b) <= 0, `${a.key} before ${b.key}: player ${sort.direction}`); continue; }
      const x = valueOf(a, sort.column), y = valueOf(b, sort.column);
      assert.ok(!(x === null && y !== null), `${a.key} (missing) before ${b.key} (value)`);
      if (x !== null && y !== null) {
        assert.ok(sign * (x - y) <= 0, `${a.key} before ${b.key}: ${sort.column} ${sort.direction}`);
        if (x === y) assert.ok(person(a, b) <= 0, `${a.key} before ${b.key}: equal values by name then number`);
      } else if (x === null && y === null) assert.ok(person(a, b) <= 0, `${a.key} before ${b.key}: missing cells by name then number`);
    }
  }), { numRuns: RUNS });
});
