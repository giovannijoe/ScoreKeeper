// v0.8.0 game library and season statistics: pure rules (summaries, record validation, seasons, player identity, filters, leaders).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../src/domain/engine.ts';
import { backupJson, importBackup, officialProjection } from '../../src/domain/export.ts';
import { filterGames, formatRate, isContinuation, leaders, libraryGames, libraryKey, personKey, libraryRecord, matchup, NO_FILTER, opponentViews, readLibraryRecord, seasonKey, seasons, seasonView, sortGames, summarize } from '../../src/domain/library.ts';
import type { LibraryGame } from '../../src/domain/library.ts';
import type { GameConfig, GameState, Outcome } from '../../src/domain/types.ts';
import { draftFor, exec, finishOurHalf, game, makeConfig, play, quick, withBases } from '../v05/helpers.ts';
import { reviewRuling } from '../../src/domain/review.ts';
import type { Build } from '../v05/helpers.ts';

const NAMES = ['Ann', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal', 'Ivy', 'Jo', 'Kim', 'Lu'];
function make(id: string, over: Partial<GameConfig> = {}, build: Build = {}): GameState {
  const base = makeConfig({ innings: 1, ...build });
  const r = createGame({ ...base, id, teamName: 'Sluggers', opponent: 'Owls', date: '2026-06-01', roster: base.roster.map((p, i) => ({ ...p, name: NAMES[i], number: String(i + 1) })), ...over });
  if (!r.ok) throw Error(r.error.message); return r.state;
}
/** One-inning game as the away team: our plays, then strikeouts, then the opponent's runs. */
function oneInning(s: GameState, ours: Outcome[], theirs: number): GameState {
  for (const o of ours) s = play(s, o);
  return quick(finishOurHalf(s), theirs, 0);
}
const lib = (s: GameState, savedAt = '2026-06-01T20:00:00.000Z', current = false): LibraryGame => ({ summary: summarize(s), state: s, current, savedAt });

test('summary: result from the final score, in-progress games are "live", matchup reads vs / @', () => {
  const win = oneInning(make('g-win'), ['HRI', 'HRI'], 1), loss = oneInning(make('g-loss'), ['HRI'], 3), tie = oneInning(make('g-tie'), ['HRI'], 1);
  assert.equal(summarize(win).result, 'W'); assert.equal(summarize(win).us, 2); assert.equal(summarize(win).them, 1);
  assert.equal(summarize(loss).result, 'L');
  assert.equal(tie.view.status, 'complete'); assert.equal(summarize(tie).result, 'T'); assert.match(summarize(tie).detail, /tie/u);
  const live = play(make('g-live'), '1B'), s = summarize(live);
  assert.equal(s.result, 'live'); assert.equal(s.status, 'active'); assert.match(s.detail, /^In progress · top 1$/u);
  assert.equal(matchup({ side: 'away', opponent: 'Owls' }), '@ Owls'); assert.equal(matchup({ side: 'home', opponent: 'Owls' }), 'vs Owls');
});

test('summary: a game ended by a call uses the official score (reverted score), not the observed one', () => {
  let s = make('g-called', {}, { innings: 3 });
  s = quick(finishOurHalf(play(s, 'HRI')), 0, 0);            // 1–0 after one inning
  s = play(play(s, 'HRI'), 'HRI');                            // 3–0 observed in the 2nd
  s = exec(s, { type: 'endGame', reason: 'umpire', treatment: 'revert', note: 'rain' });
  assert.equal(s.view.status, 'complete');
  const sum = summarize(s);
  assert.deepEqual([sum.us, sum.them], [s.view.control.ended!.official.us, s.view.control.ended!.official.opponent]);
  assert.equal(sum.us, 1); assert.equal(sum.result, 'W');
});

test('library record: round-trips through validation; malformed records and the active slot record read as null', () => {
  const s = play(make('g-rec'), '1B'), json = backupJson(s), r = libraryRecord(s, json, '2026-06-02T00:00:00.000Z');
  assert.deepEqual(readLibraryRecord(structuredClone(r)), r);
  assert.equal(libraryKey('abc'), 'game:abc');
  assert.equal(readLibraryRecord({ revision: 3, json }), null, 'the active slot record is not a library record');
  for (const bad of [null, 'x', 7, { ...r, kind: 'other' }, { ...r, us: -1 }, { ...r, side: 'left' }, { ...r, result: 'X' }, { ...r, json: 5 }, { ...r, statLabel: 'odd' }, { ...r, status: 'paused' }]) assert.equal(readLibraryRecord(bad), null);
});

test('seasons: one per team name (case and spacing ignored) and calendar year, newest first', () => {
  const a = lib(make('a', { date: '2026-05-01' })), b = lib(make('b', { date: '2026-07-01', teamName: '  sluggers ' })), c = lib(make('c', { date: '2025-08-01' })), d = lib(make('d', { date: '2026-06-01', teamName: 'Bats' }));
  const list = seasons([a, b, c, d]);
  assert.deepEqual(list.map(s => [s.key, s.games]), [['sluggers|2026', 2], ['bats|2026', 1], ['sluggers|2025', 1]]);
  assert.equal(list[0].teamName, 'sluggers', 'name as written in the most recent game');
  assert.equal(seasonKey('Sunday  Sluggers', '2026-11-18'), 'sunday sluggers|2026');
});

test('season view: totals equal the sum of each game’s official stats; record, runs per game and team OBP', () => {
  const g1 = oneInning(make('s1', { date: '2026-06-01' }), ['1B', 'HRI', 'BB'], 1);     // win
  const g2 = oneInning(make('s2', { date: '2026-06-08' }), ['2B', 'K', '1B'], 4);       // loss
  const g3 = play(make('s3', { date: '2026-06-15' }), '1B');                             // in progress
  const v = seasonView([lib(g1), lib(g2), lib(g3)], 'sluggers|2026')!;
  assert.equal(v.kpis.games, 3); assert.equal(v.kpis.wins, 1); assert.equal(v.kpis.losses, 1); assert.equal(v.kpis.live, 1);
  assert.equal(v.kpis.finished, 2);
  assert.equal(v.kpis.runsFor, g1.view.score.us + g2.view.score.us, 'runs come from finished games only, like the record');
  assert.equal(v.kpis.runsAgainst, g1.view.score.opponent + g2.view.score.opponent);
  assert.equal(v.kpis.runsPerGame, v.kpis.runsFor / 2);
  assert.equal(seasonView([lib(g3)], 'sluggers|2026')!.kpis.runsPerGame, null, 'no finished game: no runs per game');
  for (const field of ['PA', 'AB', 'H', 'R', 'RBI', 'BB', 'TB'] as const) {
    const expected = [g1, g2, g3].reduce((n, g) => n + Object.values(officialProjection(g).stats).reduce((m, st) => m + st[field], 0), 0);
    assert.equal(v.players.reduce((n, l) => n + l.stats[field], 0), expected, field);
  }
  const ann = v.players.find(l => l.name === 'Ann')!;
  assert.equal(ann.games, 3, 'Ann led off in all three games'); assert.equal(ann.stats.H, 3); assert.equal(formatRate(ann.AVG), '1.000');
  assert.ok(ann.OPS !== null && ann.OBP !== null && ann.SLG !== null, 'OPS is available when its components are known');
  assert.equal(ann.OPS, ann.OBP + ann.SLG, 'OPS = OBP + SLG');
  assert.ok(v.kpis.teamOPS !== null, 'team OPS is computed from the same replayed stats');
  const h = v.players.reduce((n, l) => n + l.stats.H, 0), bb = v.players.reduce((n, l) => n + l.stats.BB, 0), ab = v.players.reduce((n, l) => n + l.stats.AB, 0), sf = v.players.reduce((n, l) => n + l.stats.SF, 0);
  assert.equal(v.kpis.teamOBP, (h + bb) / (ab + bb + sf));
  assert.equal(v.label, g1.config.stat.label);
  const relabel = (g: LibraryGame, statLabel: 'strict' | 'custom'): LibraryGame => ({ ...g, summary: { ...g.summary, statLabel } });
  assert.equal(seasonView([relabel(lib(g1), 'strict'), relabel(lib(g2), 'strict')], 'sluggers|2026')!.label, 'strict');
  assert.equal(seasonView([relabel(lib(g1), 'strict'), relabel(lib(g2), 'custom')], 'sluggers|2026')!.label, 'mixed');
});

test('call-up filtering uses the linked current roster and keeps unlinked and low-PA regular players', () => {
  const linked = oneInning(make('linked'), ['HRI', '1B'], 0);
  const unlinked = oneInning(make('unlinked'), ['HRI'], 0);
  const team = { teamId: 'team', name: 'Sluggers', createdAt: '2026-06-01', updatedAt: '2026-06-01', players: [
    { ...linked.config.roster[0], name: 'Annie', active: true, rosterStatus: 'call_up' as const },
    { ...linked.config.roster[1], active: true },
  ] };
  const records = [linked, unlinked].map(state => libraryRecord(state, backupJson(state), '2026-06-01'));
  const { games } = libraryGames(records, null, importBackup, { teams: [team], gameTeamIds: new Map([['linked', team.teamId]]) });
  const full = seasonView(games, 'sluggers|2026')!;
  const filtered = seasonView(games, 'sluggers|2026', { ...NO_FILTER, excludeCallUps: true })!;
  assert.ok(full.players.some(line => line.name === 'Annie'));
  assert.ok(!filtered.players.some(line => line.name === 'Annie'));
  for (const name of ['Ann', 'Bo']) assert.equal(filtered.players.find(line => line.name === name)?.stats.PA, 1);
  assert.equal(filtered.allPlayers, full.allPlayers);
  assert.deepEqual(filtered.kpis, full.kpis);
});

test('confirmed imported IDs use the linked team’s current call-up in both opponent splits', () => {
  const first = play(make('first', { opponent: 'Outcasts' }), '1B');
  const second = play(make('second', { opponent: 'Pacific Maul' }), 'K');
  const imported = first.config.roster[0];
  const player = { id: 'saved-player', name: 'Renamed player', number: '', active: true,
    rosterStatus: 'call_up' as const, importedPlayerIds: [imported.id] };
  const team = { teamId: 'team', name: 'Sluggers', createdAt: '', updatedAt: '', players: [player] };
  const records = [first, second].map(state => libraryRecord(state, backupJson(state), '2026-06-01', team.teamId));
  const read = (teams: typeof team[]) => libraryGames(records, null, importBackup, { teams, gameTeamIds: new Map() }).games;
  const games = read([team]);
  const full = seasonView(games, 'sluggers|2026')!;
  const [line] = full.players;
  assert.equal(line.key, JSON.stringify([team.teamId, player.id]));
  assert.deepEqual([line.name, line.games, line.stats.PA, line.stats.H], [player.name, 2, 2, 1]);
  assert.deepEqual(opponentViews(full).map(split => split.view.players[0].key), [line.key, line.key]);
  const filtered = seasonView(games, full.season.key, { ...NO_FILTER, excludeCallUps: true })!;
  assert.deepEqual(leaders(filtered.players, 'OPS'), []);
  assert.deepEqual(filtered.kpis, full.kpis);
  for (const teams of [[{ ...team, teamId: 'another-team' }], [{ ...team, players: [player, { ...player, id: 'other' }] }]]) {
    assert.equal(seasonView(read(teams), full.season.key)!.players[0].key, personKey(imported.name, imported.number));
  }
});

test('native and imported IDs on the same scorecard count once toward games played', () => {
  const state = play(play(make('same-game'), '1B'), 'K');
  const [native, imported] = state.config.roster;
  const team = { teamId: 't', name: 'Sluggers', createdAt: '', updatedAt: '',
    players: [{ ...native, active: true, importedPlayerIds: [imported.id] }] };
  const result = libraryGames([], state, importBackup, { teams: [team], gameTeamIds: new Map([['same-game', 't']]) });
  const { players } = seasonView(result.games, 'sluggers|2026')!;
  assert.deepEqual(players.map(p => [p.name, p.games, p.stats.PA]), [[native.name, 1, 2]]);
});

test('opponent splits group repeat matchups, respect the game window and recompute rates from totals', () => {
  const game = (id: string, day: string, opponent: string, results: Outcome[]) =>
    lib(oneInning(make(id, { date: `2026-06-${day}`, opponent }), results, 0));
  const games = [game('owls-1', '01', 'Owls', ['1B']), game('owls-2', '08', 'owls', ['K']), game('hawks', '15', 'Hawks', ['HRI'])];
  const view = seasonView(games, 'sluggers|2026', { ...NO_FILTER, minPA: 3 })!;
  const key = personKey('Ann', '1');
  assert.deepEqual(opponentViews(view).map(({ opponent, view: split }) => {
    const line = split.players.find(player => player.key === key)!;
    return [opponent, line.games, line.stats.H, line.OPS];
  }), [['Hawks', 1, 1, 5], ['owls', 2, 1, 1]]);
  const latest = seasonView(games, 'sluggers|2026', { ...NO_FILTER, lastN: 1 })!;
  assert.deepEqual(opponentViews(latest).map(({ opponent }) => opponent), ['Hawks']);
});

test('player identity: one person = the same name and number; ids are ignored (sample rows keep fixed ids whatever they are renamed to)', () => {
  const g1 = oneInning(make('i1'), ['1B'], 0);
  const base = make('i2');
  const retyped = (id: string, edit: (p: GameConfig['roster'][number], i: number) => GameConfig['roster'][number], date = '2026-06-02') => {
    const roster = base.config.roster.map(edit), ids = new Map(base.config.roster.map((p, i) => [p.id, roster[i].id]));
    const r = createGame({ ...base.config, id, date, roster, lineup: base.config.lineup.map(sl => ({ ...sl, playerId: ids.get(sl.playerId)! })) });
    assert.ok(r.ok, r.ok ? '' : r.error.message); return oneInning(r.state, ['1B'], 0);
  };
  // Same ids, same people (a saved team, or the sample rows typed the same way): one line each.
  const same = seasonView([lib(g1), lib(retyped('i2', p => p))], 'sluggers|2026')!;
  assert.equal(same.players.filter(l => l.name === 'Ann').length, 1); assert.equal(same.players.find(l => l.name === 'Ann')!.games, 2);
  // New ids, same name and number (a typed roster): still one line.
  const fresh = seasonView([lib(g1), lib(retyped('i3', (p, i) => ({ ...p, id: `new-${i}` })))], 'sluggers|2026')!;
  assert.equal(fresh.players.find(l => l.name === 'Ann')!.games, 2);
  // The SAME id typed over with a different person (Setup's sample row renamed): two people, never merged.
  const other = seasonView([lib(g1), lib(retyped('i4', (p, i) => i === 0 ? { ...p, name: 'Dave', number: '44' } : p))], 'sluggers|2026')!;
  assert.equal(other.players.find(l => l.name === 'Ann')!.games, 1); assert.equal(other.players.find(l => l.name === 'Dave')!.games, 1);
  // A different number is a different person; case and spacing in the name are ignored.
  const renumbered = seasonView([lib(g1), lib(retyped('i5', (p, i) => i === 0 ? { ...p, number: '99' } : p))], 'sluggers|2026')!;
  assert.equal(renumbered.players.filter(l => l.name === 'Ann').length, 2);
  const spaced = seasonView([lib(g1), lib(retyped('i6', (p, i) => i === 0 ? { ...p, name: ' ann ' } : p))], 'sluggers|2026')!;
  assert.equal(spaced.players.filter(l => /ann/iu.test(l.name)).length, 1);
});

test('continuation: a save extends the saved events; an older or different version does not', () => {
  const a = [{ id: 'e1' }, { id: 'e2' }];
  assert.ok(isContinuation(a, [...a, { id: 'e3' }])); assert.ok(isContinuation(a, a)); assert.ok(isContinuation([], a));
  assert.ok(!isContinuation(a, [{ id: 'e1' }]), 'older backup'); assert.ok(!isContinuation(a, [{ id: 'e1' }, { id: 'x' }, { id: 'e3' }]), 'diverged');
});

test('filters: search, minimum plate appearances, women (coed) and last N games; KPIs follow the games filter only', () => {
  const coed = { coed: true, categories: ['F', 'M', 'F', 'M', 'M', 'M', 'M', 'M', 'M', 'M', 'M', 'M'] as const } as unknown as Build;
  const games = [1, 2, 3, 4, 5, 6].map(i => lib(oneInning(make(`f${i}`, { date: `2026-06-0${i}` }, coed), i > 3 ? ['1B', '1B', '1B'] : ['1B', '1B'], 0)));
  const all = seasonView(games, 'sluggers|2026')!;
  assert.ok(all.hasCoed);
  assert.deepEqual(seasonView(games, 'sluggers|2026', { ...NO_FILTER, search: 'an' })!.players.map(l => l.name), ['Ann']);
  assert.deepEqual(seasonView(games, 'sluggers|2026', { ...NO_FILTER, search: '2' })!.players.map(l => l.name), ['Bo'], 'a number matches exactly');
  assert.deepEqual(seasonView(games, 'sluggers|2026', { ...NO_FILTER, women: true })!.players.map(l => l.name).sort(), ['Ann', 'Cy']);
  const min6 = seasonView(games, 'sluggers|2026', { ...NO_FILTER, minPA: 6 })!;
  assert.ok(min6.players.every(l => l.stats.PA >= 6)); assert.ok(min6.players.length < all.players.length);
  assert.equal(min6.kpis.games, 6, 'player filters never change the team summary');
  const last5 = seasonView(games, 'sluggers|2026', { ...NO_FILTER, lastN: 5 })!;
  assert.equal(last5.kpis.games, 5); assert.ok(last5.games.every(g => g.summary.gameId !== 'f1'), 'the oldest game drops out');
});

test('pending credit: the season keeps the known figures, counts the game and marks only the affected player', () => {
  const clean = oneInning(make('p1'), ['1B'], 0);
  let pend = withBases(make('p2', {}, { profile: 'seed-mls', innings: 3 }), 0b001);
  pend = play(play(pend, 'HR'), 'HR');
  const d = draftFor(pend, 'XFR');
  pend = exec(pend, reviewRuling(pend, d.p, reviewRuling(pend, d.p, d.d, { note: 'Over limit: batter out' }), { countEffect: 'unresolved' }).action, d.eventId);
  assert.ok(pend.view.pending.length > 0, 'the fixture has pending credit');
  const pendingIds = new Set(pend.view.pending.map(p => p.playerId));
  const v = seasonView([lib(clean), lib(pend)], 'sluggers|2026')!;
  assert.equal(v.pendingGames, 1);
  const pendingKeys = new Set(pend.config.roster.filter(p => pendingIds.has(p.id)).map(p => personKey(p.name, p.number)));
  for (const l of v.players) assert.equal(l.pending, pendingKeys.has(l.key), l.name);
  const known = officialProjection(pend).stats;
  assert.equal(v.players.reduce((n, l) => n + l.stats.PA, 0), Object.values(officialProjection(clean).stats).reduce((n, st) => n + st.PA, 0) + Object.values(known).reduce((n, st) => n + st.PA, 0));
});

test('leaders: rate leaders need a qualifying appearance, counts need at least one; ties keep name order; top N', () => {
  const g = oneInning(make('l1'), ['HRI', 'HRI', 'K', 'BB', '1B'], 0);
  const v = seasonView([lib(g)], 'sluggers|2026')!;
  const hr = leaders(v.players, 'HR');
  assert.deepEqual(hr.map(x => [x.line.name, x.value]), [['Ann', 1], ['Bo', 1]]);
  assert.ok(leaders(v.players, 'AVG').every(x => x.line.stats.AB > 0));
  assert.ok(!leaders(v.players, 'AVG').some(x => x.line.name === 'Di'), 'a walk-only player has no AVG');
  assert.ok(leaders(v.players, 'OBP').some(x => x.line.name === 'Di'), '…but does have an OBP');
  assert.equal(leaders(v.players, 'H', 2).length, 2);
  assert.equal(formatRate(0.5), '.500'); assert.equal(formatRate(1), '1.000'); assert.equal(formatRate(null), '…');
});

test('games list: newest first by date then save time; search by opponent, team or date; result filters', () => {
  const a = lib(oneInning(make('a', { date: '2026-06-01', opponent: 'Owls' }), ['HRI'], 0), '2026-06-01T01:00:00.000Z');
  const b = lib(oneInning(make('b', { date: '2026-06-03', opponent: 'Hawks' }), [], 2), '2026-06-03T01:00:00.000Z');
  const c = lib(play(make('c', { date: '2026-06-03', opponent: 'Rally' }), '1B'), '2026-06-03T05:00:00.000Z');
  assert.deepEqual(sortGames([a, b, c]).map(g => g.summary.gameId), ['c', 'b', 'a']);
  assert.deepEqual(filterGames([a, b, c], 'hawk', 'all').map(g => g.summary.gameId), ['b']);
  assert.deepEqual(filterGames([a, b, c], '2026-06-03', 'all').map(g => g.summary.gameId), ['c', 'b']);
  assert.deepEqual(filterGames([a, b, c], '', 'W').map(g => g.summary.gameId), ['a']);
  assert.deepEqual(filterGames([a, b, c], '', 'L').map(g => g.summary.gameId), ['b']);
  assert.deepEqual(filterGames([a, b, c], '', 'live').map(g => g.summary.gameId), ['c']);
  assert.equal(game().config.schema, 4, 'the library stores schema-4 games unchanged');
});
