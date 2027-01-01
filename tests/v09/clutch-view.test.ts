// B-212 (v1.0.0 clutch hitting analytics), Requirements 7.4, 10 and 11: the Season clutch table data (clutchView, sortClutchRows).
// Seasons are built with seasonView from games scripted through the Engine; sort edge cases also use hand-made rows.
import assert from 'node:assert/strict';
import { seasonBatting } from '../../src/domain/boxScore.ts';
import test from 'node:test';
import { clutchView, DEFAULT_CLUTCH_SORT, DEFAULT_DIRECTION, OPP_3B_OPTIONS, RISP_AB_OPTIONS, sortClutchRows, zeroClutch } from '../../src/domain/clutch.ts';
import type { ClutchCell, ClutchRow, ClutchSort, ClutchThresholds } from '../../src/domain/clutch.ts';
import { backupJson, csvCell, importBackup } from '../../src/domain/export.ts';
import { createTeam } from '../../src/domain/teams.ts';
import { createGame } from '../../src/domain/engine.ts';
import { leaders, libraryGames, libraryRecord, NO_FILTER, seasonCsv, seasonKey, summarize } from '../../src/domain/library.ts';
import { nameSeason } from './seasonScope.ts';
import type { LibraryGame, SeasonFilter, SeasonView } from '../../src/domain/library.ts';
import { reviewRuling } from '../../src/domain/review.ts';
import { draftFor, exec, makeConfig, play, withBases } from '../v05/helpers.ts';
import type { Build } from '../v05/helpers.ts';
import type { GameState } from '../../src/domain/types.ts';

const ANY: ClutchThresholds = { minRispAB: 0, min3BOpp: 0 };
let day = 0;
/** A new game on its own date (later dates are newer, for Last 5 games). */
function fresh(b: Build = {}, editConfig: (config: GameState['config']) => GameState['config'] = config => config): GameState {
  day++;
  const date = new Date(Date.UTC(2026, 0, day)).toISOString().slice(0, 10);
  const r = createGame({ ...editConfig(makeConfig(b)), id: `g${day}`, date });
  if (!r.ok) throw Error(r.error.message); return r.state;
}
const lib = (state: GameState): LibraryGame => ({ summary: summarize(state), state, current: false, savedAt: '2026-06-01' });
/** p0 doubles (no RISP); p1 singles with a runner on second; p2 strikes out with first and third, none out. */
const sample = (b: Build = {}) => play(play(withBases(fresh(b), 0b010), '1B'), 'K');
/** sample, then p3 walks (first and third, one out: AVG and OPS undefined) and p4 singles with the bases loaded. */
const rich = (b: Build = {}) => play(play(sample(b), 'BB'), '1B');
function view(games: GameState[], filter: SeasonFilter = NO_FILTER): SeasonView {
  const all = games.map(lib), v = nameSeason(all, seasonKey('Us', '2026-01-01'), filter);
  assert.ok(v); return v;
}
const names = (rows: readonly ClutchRow[]) => rows.map(r => r.name);
const byName = (rows: readonly ClutchRow[], name: string) => rows.find(r => r.name === name)!;
const below: ClutchCell = { missing: 'below-minimum' }, undef: ClutchCell = { missing: 'undefined' };

test('B-212 R10.1/R10.2: options, default sort and default direction per column', () => {
  assert.deepEqual(RISP_AB_OPTIONS, [0, 5, 10, 20]); assert.deepEqual(OPP_3B_OPTIONS, [0, 3, 5, 10]);
  assert.deepEqual(DEFAULT_CLUTCH_SORT, { column: 'ops', direction: 'desc' });
  assert.deepEqual(DEFAULT_DIRECTION, { player: 'asc', rispAB: 'desc', avg: 'desc', ops: 'desc', opp3B: 'desc', sr3b: 'asc', sr3bPct: 'asc' });
});

test('B-212 R11.3: one game, Any thresholds: rows, cells and true values; no RISP PA and no opportunity is not listed', () => {
  const v = clutchView(view([rich()]), ANY, DEFAULT_CLUTCH_SORT);
  assert.equal(v.filteredPlayers, 5); // p0 to p4 batted
  // Default sort OPS/RISP highest first: P1 and P4 tie at 2.000 (name order), P2 at 0, P3 undefined last.
  assert.deepEqual(names(v.rows), ['P1', 'P4', 'P2', 'P3']);
  const p1 = byName(v.rows, 'P1'), p2 = byName(v.rows, 'P2'), p3 = byName(v.rows, 'P3'), p4 = byName(v.rows, 'P4');
  assert.deepEqual([p1.rispAB, p1.avg, p1.ops, p1.opp3B, p1.sr3b, p1.sr3bPct], [1, { value: 1 }, { value: 2 }, 0, 0, undef]);
  assert.deepEqual([p2.rispAB, p2.avg, p2.ops, p2.opp3B, p2.sr3b, p2.sr3bPct], [1, { value: 0 }, { value: 0 }, 1, 1, { value: 100 }]);
  assert.deepEqual([p3.rispAB, p3.avg, p3.ops, p3.opp3B, p3.sr3b, p3.sr3bPct], [0, undef, undef, 1, 0, { value: 0 }]);
  assert.equal(p3.counters.PA, 1); assert.equal(p3.counters.BB, 1); assert.equal(p3.rates.OBP, 1);
  assert.deepEqual([p4.rispAB, p4.ops, p4.opp3B, p4.sr3b], [1, { value: 2 }, 1, 0]);
  assert.equal(p1.key, 'p1#1'); assert.equal(p1.number, '1'); assert.equal(p1.pending, false);
});

test('B-212 R11.2/R11.3/R11.4/R11.5: every threshold option lists and masks by its own group', () => {
  const games = Array.from({ length: 10 }, () => sample()); // p1 and p2: 10 RISP AB each; p2: 10 opportunities
  const v = view(games);
  for (const minRispAB of RISP_AB_OPTIONS) for (const min3BOpp of OPP_3B_OPTIONS) {
    const rows = clutchView(v, { minRispAB, min3BOpp }, DEFAULT_CLUTCH_SORT).rows, rispOk = 10 >= minRispAB, oppOk = 10 >= min3BOpp;
    const label = `${minRispAB}/${min3BOpp}`;
    // P1 has RISP only: listed only through the RISP group. P2 has both groups.
    assert.equal(rows.some(r => r.name === 'P1'), rispOk, label);
    assert.equal(rows.some(r => r.name === 'P2'), rispOk || oppOk, label);
    const p2 = byName(rows, 'P2');
    if (p2) {
      assert.deepEqual(p2.avg, rispOk ? { value: 0 } : below, label); assert.deepEqual(p2.ops, rispOk ? { value: 0 } : below, label);
      assert.deepEqual(p2.sr3bPct, oppOk ? { value: 100 } : below, label);
      assert.equal(p2.rispAB, 10); assert.equal(p2.opp3B, 10); assert.equal(p2.sr3b, 10, 'counts are never masked');
      assert.equal(p2.rates.AVG, 0); assert.equal(p2.rates.SR3BPct, 100, 'true rates are kept');
    }
  }
});

test('B-212 R11.3/R11.4: a row listed through 3B OPP below Min RISP AB shows dashes for AVG and OPS, and a value for SR3B%', () => {
  const v = view([rich()]);
  const rows = clutchView(v, { minRispAB: 5, min3BOpp: 0 }, DEFAULT_CLUTCH_SORT).rows;
  assert.deepEqual(names(rows), ['P2', 'P3', 'P4'], 'P1 has no opportunity and is below Min RISP AB');
  for (const r of rows) { assert.deepEqual(r.avg, below); assert.deepEqual(r.ops, below); assert.ok('value' in r.sr3bPct); }
  assert.equal(byName(rows, 'P4').rates.OPS, 2);
  // Min 3B OPP 3 as well: nobody qualifies (empty result), but the filtered count is unchanged.
  const none = clutchView(v, { minRispAB: 5, min3BOpp: 3 }, DEFAULT_CLUTCH_SORT);
  assert.deepEqual(none.rows, []); assert.equal(none.filteredPlayers, 5);
  // Min RISP AB 0 and Min 3B OPP 3: SR3B% is masked, AVG and OPS are not.
  const p2 = byName(clutchView(v, { minRispAB: 0, min3BOpp: 3 }, DEFAULT_CLUTCH_SORT).rows, 'P2');
  assert.deepEqual(p2.sr3bPct, below); assert.deepEqual(p2.avg, { value: 0 });
});

test('B-212 R11.1: search narrows the rows; a search with no match gives an empty result', () => {
  const games = [rich()];
  const v = clutchView(view(games, { ...NO_FILTER, search: 'P4' }), ANY, DEFAULT_CLUTCH_SORT);
  assert.deepEqual(names(v.rows), ['P4']); assert.equal(v.filteredPlayers, 1);
  const byNumber = clutchView(view(games, { ...NO_FILTER, search: '2' }), ANY, DEFAULT_CLUTCH_SORT);
  assert.deepEqual(names(byNumber.rows), ['P2']);
  const empty = clutchView(view(games, { ...NO_FILTER, search: 'nobody' }), ANY, DEFAULT_CLUTCH_SORT);
  assert.deepEqual(empty, { rows: [], filteredPlayers: 0 });
});

test('B-212 R11.1: Min 10 PA narrows the rows', () => {
  const games = [rich(), ...Array.from({ length: 9 }, () => sample())]; // P1 and P2: 10 PA; P3 and P4: 1 PA
  assert.deepEqual(names(clutchView(view(games), ANY, DEFAULT_CLUTCH_SORT).rows).sort(), ['P1', 'P2', 'P3', 'P4']);
  const v = clutchView(view(games, { ...NO_FILTER, minPA: 10 }), ANY, DEFAULT_CLUTCH_SORT);
  assert.deepEqual(names(v.rows), ['P1', 'P2']); assert.equal(v.filteredPlayers, 3, 'P0 also has 10 PA and no RISP PA');
});

test('B-212 R11.1: Women (F) narrows the rows', () => {
  const games = [rich({ categories: ['M', 'F', 'M', 'F', 'M'] })];
  const v = clutchView(view(games, { ...NO_FILTER, women: true }), ANY, DEFAULT_CLUTCH_SORT);
  assert.deepEqual(names(v.rows), ['P1', 'P3']); assert.equal(v.filteredPlayers, 2);
});

test('B-212 R7.4/R11.1: Last 5 games limits the aggregated games and the rows', () => {
  const games = [rich(), ...Array.from({ length: 5 }, () => sample())]; // the rich game is the oldest
  const all = clutchView(view(games), ANY, DEFAULT_CLUTCH_SORT);
  assert.equal(byName(all.rows, 'P1').rispAB, 6); assert.ok(byName(all.rows, 'P4'));
  const last5 = clutchView(view(games, { ...NO_FILTER, lastN: 5 }), ANY, DEFAULT_CLUTCH_SORT);
  assert.deepEqual(names(last5.rows), ['P1', 'P2'], 'P3 and P4 batted only in the oldest game');
  assert.equal(byName(last5.rows, 'P1').rispAB, 5); assert.equal(byName(last5.rows, 'P2').opp3B, 5);
});

test('B-212 R6.3: a pending XFR credit marks the row pending', () => {
  let s = fresh({ profile: 'seed-mls' }); s = withBases(s, 0b001); s = play(s, 'HR'); s = play(s, 'HR'); s = withBases(s, 0b010);
  const d = draftFor(s, 'XFR');
  const draft = reviewRuling(s, d.p, reviewRuling(s, d.p, d.d, { note: 'Over limit: batter out, runner returns' }), { countEffect: 'unresolved' });
  const a = exec(s, draft.action, d.eventId), batter = a.config.roster.find(p => p.id === a.view.plateAppearances!.at(-1)!.batterId)!;
  const row = byName(clutchView(view([a]), ANY, DEFAULT_CLUTCH_SORT).rows, batter.name);
  assert.equal(row.pending, true); assert.equal(row.counters.PA, 1);
});

// ---- Sorting (Requirement 10) ----
const cellOf = (v: number | null | 'below'): ClutchCell => v === 'below' ? below : v === null ? undef : { value: v };
function row(name: string, number: string, v: { rispAB?: number; avg?: number | null | 'below'; ops?: number | null | 'below'; opp3B?: number; sr3b?: number; sr3bPct?: number | null | 'below' }): ClutchRow {
  const c = zeroClutch();
  return { key: `${name}#${number}`, name, number, pending: false, counters: c, rates: { AVG: null, OBP: null, SLG: null, OPS: null, SR3BPct: null },
    rispAB: v.rispAB ?? 0, avg: cellOf(v.avg ?? null), ops: cellOf(v.ops ?? null), opp3B: v.opp3B ?? 0, sr3b: v.sr3b ?? 0, sr3bPct: cellOf(v.sr3bPct ?? null) };
}
const order = (rows: readonly ClutchRow[], sort: ClutchSort) => sortClutchRows(rows, sort).map(r => `${r.name}#${r.number}`);

test('B-212 R10.3/R10.4: reversing a column keeps undefined and below-minimum cells last in both directions', () => {
  const rows = [row('Ann', '1', { ops: null }), row('Bea', '2', { ops: 1.5 }), row('Cal', '3', { ops: 'below' }), row('Dee', '4', { ops: 0.9 }), row('Eve', '5', { ops: 2.1 })];
  assert.deepEqual(order(rows, { column: 'ops', direction: 'desc' }), ['Eve#5', 'Bea#2', 'Dee#4', 'Ann#1', 'Cal#3']);
  assert.deepEqual(order(rows, { column: 'ops', direction: 'asc' }), ['Dee#4', 'Bea#2', 'Eve#5', 'Ann#1', 'Cal#3']);
  const pct = [row('Ann', '1', { sr3bPct: 50 }), row('Bea', '2', { sr3bPct: 'below' }), row('Cal', '3', { sr3bPct: 0 })];
  assert.deepEqual(order(pct, { column: 'sr3bPct', direction: DEFAULT_DIRECTION.sr3bPct }), ['Cal#3', 'Ann#1', 'Bea#2']);
  assert.deepEqual(order(pct, { column: 'sr3bPct', direction: 'desc' }), ['Ann#1', 'Cal#3', 'Bea#2']);
  assert.deepEqual(order(rows, { column: 'avg', direction: 'asc' }), ['Ann#1', 'Bea#2', 'Cal#3', 'Dee#4', 'Eve#5'], 'all missing: name order');
});

test('B-212 R10.5: equal values order by name, then number, in either direction; count columns are plain numbers', () => {
  const rows = [row('Max', '7', { rispAB: 3, avg: 0.5 }), row('Ann', '9', { rispAB: 3, avg: 0.5 }), row('Ann', '12', { rispAB: 3, avg: 0.5 }), row('Zed', '1', { rispAB: 8, avg: 0.2 })];
  assert.deepEqual(order(rows, { column: 'avg', direction: 'desc' }), ['Ann#12', 'Ann#9', 'Max#7', 'Zed#1']);
  assert.deepEqual(order(rows, { column: 'avg', direction: 'asc' }), ['Zed#1', 'Ann#12', 'Ann#9', 'Max#7']);
  assert.deepEqual(order(rows, { column: 'rispAB', direction: 'desc' }), ['Zed#1', 'Ann#12', 'Ann#9', 'Max#7']);
  const counts = [row('Ann', '1', { opp3B: 2, sr3b: 1 }), row('Bea', '2', { opp3B: 0, sr3b: 0 }), row('Cal', '3', { opp3B: 5, sr3b: 3 })];
  assert.deepEqual(order(counts, { column: 'opp3B', direction: DEFAULT_DIRECTION.opp3B }), ['Cal#3', 'Ann#1', 'Bea#2'], 'zero is a value, not a dash');
  assert.deepEqual(order(counts, { column: 'sr3b', direction: DEFAULT_DIRECTION.sr3b }), ['Bea#2', 'Ann#1', 'Cal#3']);
});

test('B-212 R10.2/R10.3: the player column sorts by name A to Z, reversed Z to A; the input is not changed', () => {
  const rows = [row('Cal', '3', { ops: 3 }), row('Ann', '1', {}), row('Bea', '2', { ops: 1 })];
  assert.deepEqual(order(rows, { column: 'player', direction: DEFAULT_DIRECTION.player }), ['Ann#1', 'Bea#2', 'Cal#3']);
  assert.deepEqual(order(rows, { column: 'player', direction: 'desc' }), ['Cal#3', 'Bea#2', 'Ann#1']);
  assert.deepEqual(rows.map(r => r.name), ['Cal', 'Ann', 'Bea']);
  // The view applies the sort it is given.
  const v = view([rich()]);
  assert.deepEqual(names(clutchView(v, ANY, { column: 'player', direction: 'desc' }).rows), ['P4', 'P3', 'P2', 'P1']);
  assert.deepEqual(names(clutchView(v, ANY, { column: 'ops', direction: 'asc' }).rows), ['P2', 'P1', 'P4', 'P3']);
});


test('season batting, leaders, search and Clutch share a verified team player through roster edits', () => {
  const scored = (name: string, number: string, playerId = 'p1') => {
    const state = fresh({}, config => ({
      ...config,
      roster: config.roster.map(p => p.id === 'p1' ? { ...p, id: playerId, name, number } : p),
      lineup: config.lineup.map(slot => slot.playerId === 'p1' ? { ...slot, playerId } : slot),
    }));
    return play(play(withBases(state, 0b010), '1B'), 'K');
  };
  const old = scored('Rob B', ''), newer = scored('Rob B', '12');
  const otherTeamGame = scored('Rob B', ''), unlinked = scored('Rob B', '');
  const guest = scored('Guest Rob', '29', 'sub-today');
  const team = createTeam('Us', 'team-a', '2026-01-01'), otherTeam = createTeam('Us', 'team-b', '2026-01-01');
  otherTeam.players = [{ id: 'p1', name: 'Robert from Team B', number: '', active: true }];
  const gameTeamIds = new Map([[old.config.id, team.teamId], [otherTeamGame.config.id, otherTeam.teamId], [guest.config.id, team.teamId]]);
  const records = [old, newer, otherTeamGame, unlinked, guest].map(g => libraryRecord(
    g, backupJson(g), g.config.date, g === newer || g === otherTeamGame ? team.teamId : undefined,
  ));
  const key = seasonKey('Us', '2026-01-01');

  let previousKey: string | undefined;
  for (const [name, number] of [['Rob B', '29'], ['Robert Brown', '31'], ['Robert Brown', '']]) {
    team.players = [
      { id: 'p1', name, number, active: false },
      { id: 'p2', name: 'Pat Updated', number: '11', active: true },
    ];
    const { games } = libraryGames(records, number === '29' ? newer : null, importBackup, { teams: [team, otherTeam], gameTeamIds });
    const season = nameSeason(games, key);
    assert.ok(season);
    const rob = season.players.find(p => p.games === 2 && p.name === name);
    assert.ok(rob);
    assert.equal(rob.number, number);
    assert.equal(rob.stats.H, 2);
    assert.equal(seasonBatting(season).find(p => p.name === 'Pat Updated')?.SO, 3);
    if (previousKey) assert.equal(rob.key, previousKey);
    previousKey = rob.key;
    assert.equal(leaders(season.players, 'H').find(l => l.line.key === rob.key)?.value, 2);
    assert.equal(clutchView(season, ANY, DEFAULT_CLUTCH_SORT).rows.find(r => r.key === rob.key)?.rispAB, 2);
    assert.ok(nameSeason(games, key, { ...NO_FILTER, search: number || 'Robert Brown' })?.players.some(p => p.key === rob.key));
    assert.ok(seasonCsv(season).includes([name, number, 2].map(csvCell).join(',') + ','));
    assert.equal(season.players.find(p => p.name === 'Robert from Team B')?.stats.H, 1);
    assert.ok(season.players.some(p => p.key === 'rob b#' && p.games === 1));
    assert.ok(season.players.some(p => p.key === 'guest rob#29' && p.games === 1));
    assert.equal(games.find(g => g.state.config.id === old.config.id)?.state.config.roster.find(p => p.id === 'p1')?.number, '');
    assert.equal(newer.config.roster.find(p => p.id === 'p1')?.number, '12');
  }
});
