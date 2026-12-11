// v0.9.2 SK-13: find a past game without typing the exact opponent or date.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterGames, opponentsOf } from '../../src/domain/library.ts';
import type { LibraryGame } from '../../src/domain/library.ts';

const game = (gameId: string, opponent: string, date: string, result: 'W' | 'L' | 'T' | 'live' = 'W'): LibraryGame => ({
  summary: { gameId, teamName: 'Sluggers', opponent, date, side: 'away', status: 'complete', us: 5, them: 3, result, detail: '7 innings', statLabel: 'strict' }, state: {} as never, current: false, savedAt: `${date}T20:00:00.000Z` });
const GAMES = [game('a', 'Northside Owls', '2026-05-03'), game('b', 'northside owls ', '2026-06-14', 'L'), game('c', 'Harbour Hawks', '2026-06-28'), game('d', 'Eastgate Eagles', '2026-09-01', 'T'), game('e', '', '2026-09-02')];
const ids = (g: LibraryGame[]) => g.map(x => x.summary.gameId);

test('opponents are listed once each, whatever the spelling or capitalization, A to Z', () => {
  // the spelling shown is the one on the newest game against that opponent
  assert.deepEqual(opponentsOf(GAMES), ['Eastgate Eagles', 'Harbour Hawks', 'northside owls']);
  assert.equal(opponentsOf(GAMES).filter(o => /northside/i.test(o)).length, 1);
});
test('picking an opponent finds every game against it, however it was typed', () => {
  assert.deepEqual(ids(filterGames(GAMES, '', 'all', { opponent: 'NORTHSIDE OWLS' })).sort(), ['a', 'b']);
});
test('a date range is inclusive at both ends and combines with the opponent and the result chips', () => {
  assert.deepEqual(ids(filterGames(GAMES, '', 'all', { from: '2026-06-14', to: '2026-09-01' })).sort(), ['b', 'c', 'd']);
  assert.deepEqual(ids(filterGames(GAMES, '', 'all', { from: '2026-06-01' })).sort(), ['b', 'c', 'd', 'e']);
  assert.deepEqual(ids(filterGames(GAMES, '', 'L', { opponent: 'northside owls', from: '2026-06-01', to: '2026-06-30' })), ['b']);
  assert.deepEqual(ids(filterGames(GAMES, '', 'all', { opponent: 'Harbour Hawks', to: '2026-06-01' })), []);
});
test('the words search and the old call without a range behave exactly as before', () => {
  assert.deepEqual(ids(filterGames(GAMES, 'hawk', 'all')), ['c']); assert.equal(filterGames(GAMES, '', 'all').length, 5);
  assert.deepEqual(ids(filterGames(GAMES, '2026-09', 'all')).sort(), ['d', 'e']);
});
