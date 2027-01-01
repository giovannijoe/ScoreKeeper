// v1.3.2 (D-87): the season figures the guest Stats browser tests asserted before WP-4 (tests/browser/stats-library.spec.ts), kept
// here on seasonView with the same games and the same expected values. Since D-87 a guest has no season on screen, and a cloud team's
// season counts only Final games (D-79); those screens are tested signed in. seasonView itself still sums exactly the games it is given.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, play, SEASON_GAMES, seasonGame } from '../browser/fixtures.ts';
import { withBases } from '../v05/helpers.ts';
import { officialProjection } from '../../src/domain/export.ts';
import { rates } from '../../src/domain/engine.ts';
import { formatRate, leaders, NO_FILTER, seasonView, summarize } from '../../src/domain/library.ts';
import type { LibraryGame } from '../../src/domain/library.ts';
import type { GameState, PlayerStats } from '../../src/domain/types.ts';

const PAST = SEASON_GAMES.map(seasonGame);
const current = (): GameState => play(play(withBases(fixture(), 0b001), 'HRI'), 'K');
const ALL = (): GameState[] => [...PAST, current()];
const lib = (s: GameState, i: number, all: GameState[]): LibraryGame => ({ summary: summarize(s), state: s, current: i === all.length - 1, savedAt: '2026-11-18T23:00:00.000Z' });
const season = (games = ALL(), filter = NO_FILTER) =>
  seasonView(games.map((g, i) => lib(g, i, games)), { teamId: 'sluggers', teamName: 'Sunday Sluggers', year: '2026', gameIds: games.map(g => g.config.id) }, filter)!;
function seasonOf(games: GameState[], name: string): PlayerStats & { G: number } {
  const total = { PA: 0, AB: 0, H: 0, '2B': 0, '3B': 0, BB: 0, TB: 0, R: 0, RBI: 0, SF: 0, GIDP: 0, HR_F: 0, HR_I: 0, BB2: 0, G: 0 };
  for (const g of games) {
    const p = g.config.roster.find(x => x.name === name)!, s = officialProjection(g).stats[p.id];
    for (const k of Object.keys(s) as (keyof PlayerStats)[]) total[k] += s[k];
    if (s.PA > 0) total.G++;
  }
  return total;
}
const NAMES = ['Mike', 'Giovanni', 'Chris', 'Alex', 'Taylor', 'Jordan', 'Sam', 'Riley', 'Morgan', 'Casey'];

test('formerly stats-library "Season: games, record, runs per game and team OBP": the same figures from seasonView', () => {
  const v = season(), all = ALL(), done = all.filter(g => g.view.status === 'complete');
  const runs = done.reduce((n, g) => n + (g.view.control.ended?.official.us ?? g.view.score.us), 0);
  assert.equal(done.length, 3);
  assert.equal(`${v.season.teamName} · ${v.season.year} season`, 'Sunday Sluggers · 2026 season');
  assert.equal(v.kpis.games, 4);
  assert.equal(`${v.kpis.wins}–${v.kpis.losses}`, '2–1');
  assert.equal(v.kpis.runsPerGame!.toFixed(1), (runs / 3).toFixed(1));
  const team = all.flatMap(g => Object.values(officialProjection(g).stats)).reduce((t, s) => ({ H: t.H + s.H, BB: t.BB + s.BB, AB: t.AB + s.AB, SF: t.SF + s.SF }), { H: 0, BB: 0, AB: 0, SF: 0 });
  assert.equal(formatRate(v.kpis.teamOBP), formatRate((team.H + team.BB) / (team.AB + team.BB + team.SF)));
  assert.equal(v.kpis.runsFor, runs); assert.equal(v.kpis.finished, 3);
  assert.equal(v.kpis.live, 1, 'seasonView still reports a live game it is given; the team season never gives it one (D-79)');
});
test('formerly stats-library "Season batting": each line is the sum of the games; AVG and OBP follow from it', () => {
  const v = season();
  for (const name of ['Mike', 'Giovanni', 'Chris']) {
    const want = seasonOf(ALL(), name), r = rates(want), line = v.players.find(l => l.name === name)!;
    assert.deepEqual([line.games, line.stats.PA, line.stats.AB, line.stats.R, line.stats.H, line.stats['2B'], line.stats['3B'], line.HR, line.stats.RBI, line.stats.BB],
      [want.G, want.PA, want.AB, want.R, want.H, want['2B'], want['3B'], want.HR_F + want.HR_I, want.RBI, want.BB], name);
    assert.equal(formatRate(line.AVG), formatRate(r.AVG)); assert.equal(formatRate(line.OBP), formatRate(r.OBP));
  }
});
test('formerly stats-library "Leaders" and "Filters": H leader, Min 10 PA, search and Last 5 games over the four games', () => {
  const v = season();
  const hits = NAMES.map(n => ({ n, h: seasonOf(ALL(), n).H })).filter(x => x.h > 0).sort((a, b) => b.h - a.h || a.n.localeCompare(b.n));
  const top = leaders(v.players, 'H');
  assert.equal(top.length, 5); assert.equal(top[0].line.name, hits[0].n); assert.equal(top[0].value, hits[0].h);
  const qualified = NAMES.filter(n => seasonOf(ALL(), n).PA >= 10);
  assert.equal(season(ALL(), { ...NO_FILTER, minPA: 10 }).players.length, qualified.length);
  assert.deepEqual(season(ALL(), { ...NO_FILTER, search: 'gio' }).players.map(l => l.name), ['Giovanni']);
  assert.equal(season(ALL(), { ...NO_FILTER, lastN: 5 }).games.length, 4, 'only four games exist ("last 4")');
  assert.equal(v.hasCoed, false, 'no Women (F) filter for this season');
});
test('formerly stats-library "the game being scored stays current": a new play is summed at once by seasonView', () => {
  const before = current(), now = play(before, '1B'), games = [...PAST, now];
  const batter = now.config.roster.find(p => (officialProjection(now).stats[p.id]?.H ?? 0) > (officialProjection(before).stats[p.id]?.H ?? 0))!;
  const other = now.config.roster.find(p => p.name !== batter.name && seasonOf(ALL(), p.name).PA > 0)!;
  assert.equal(season(games).players.find(l => l.name === batter.name)!.stats.H, seasonOf(ALL(), batter.name).H + 1);
  assert.equal(season(games).players.find(l => l.name === other.name)!.stats.H, seasonOf(ALL(), other.name).H);
});
test('formerly teams.spec "the same person keeps one identity in a later game, even after a rename": one line, Annie #29, GP 2', async () => {
  const { createGame } = await import('../../src/domain/engine.ts');
  const { backupJson, importBackup } = await import('../../src/domain/export.ts');
  const { libraryGames, libraryRecord } = await import('../../src/domain/library.ts');
  const { game } = await import('../v05/helpers.ts');
  const make = (id: string, date: string, name: string, number: string) => {
    const base = game().config;
    const r = createGame({ ...base, id, date, teamName: 'Sluggers', roster: base.roster.map((p, i) => i === 0 ? { ...p, name, number } : p) });
    if (!r.ok) throw Error(r.error.message);
    return play(r.state, '1B');
  };
  const first = make('id-1', '2026-11-18', 'Ann (game only)', '7'), second = make('id-2', '2026-11-19', 'Annie', '29');
  const pid = first.config.roster[0].id;
  assert.equal(first.view.stats[pid].H, 1); assert.equal(second.view.stats[pid].H, 1);
  const team = { teamId: 'device-sluggers', name: 'Sluggers', createdAt: '', updatedAt: '', players: [{ id: pid, name: 'Annie', number: '29', active: true, rosterStatus: 'call_up' as const }] };
  const records = [first, second].map(s => libraryRecord(s, backupJson(s), '2026-11-19T00:00:00.000Z', team.teamId));
  const { games } = libraryGames(records, null, importBackup, { teams: [team], gameTeamIds: new Map() });
  const scope = { teamId: team.teamId, teamName: team.name, year: '2026', gameIds: ['id-1', 'id-2'] };
  const v = seasonView(games, scope)!;
  assert.equal(v.players.length, 1);
  assert.deepEqual([`${v.players[0].name} #${v.players[0].number}`, v.players[0].games], ['Annie #29', 2]);
  assert.equal(leaders(v.players, 'OBP')[0].line.number, '29');
  const noCallUps = seasonView(games, scope, { ...NO_FILTER, excludeCallUps: true })!;
  assert.equal(noCallUps.players.length, 0); assert.deepEqual(leaders(noCallUps.players, 'OBP'), []);
  assert.equal(seasonView(games, scope, NO_FILTER)!.players.length, 1, 'All players shows the line again');
});
