import assert from 'node:assert/strict';
import test from 'node:test';
import { boxScore, seasonBatting } from '../../src/domain/boxScore.ts';
import { NO_FILTER, seasonKey, summarize } from '../../src/domain/library.ts';
import { nameSeason } from './seasonScope.ts';
import { statsCsv } from '../../src/domain/export.ts';
import { fixture, pendingRispGame, play, exec, quick, finishOurHalf } from '../browser/fixtures.ts';

test('Box score totals and extra bases use credited hits, both home run types and actual strikeouts', () => {
  const game = play(play(play(play(play(play(fixture(), '2B'), '3B'), 'HR'), 'HRI'), 'K'), 'groundout');
  const box = boxScore(game);
  assert.equal(box.totals.SO, 1);
  assert.equal(box.players[4].values.SO, 1);
  assert.equal(box.players[5].values.SO, 0);
  assert.equal(box.totals.HR, 2);
  assert.equal(box.totals.TB, 13);
  assert.deepEqual(box.highlights.map(h => [h.field, h.entries.map(e => [e.name, e.count])]), [
    ['2B', [['Mike', 1]]], ['3B', [['Giovanni', 1]]], ['HR(F)', [['Chris', 1]]], ['HR(I)', [['Alex', 1]]],
    ['TB', [['Chris', 4], ['Alex', 4], ['Giovanni', 3], ['Mike', 2]]],
  ]);
  const csv = statsCsv(game);
  assert.ok(csv.ok);
  const header = csv.csv.split(String.fromCharCode(10))[1].split(',');
  assert.ok(header.includes('"PA"') && header.includes('"BB2"'), '#87: PA and BB2 stay in the detailed export');
});

test('Pending total bases are labelled, including a zero known subtotal', () => {
  const box = boxScore(pendingRispGame());
  assert.ok(box.fields.has('TB'));
  const entry = box.highlights.find(h => h.field === 'TB')?.entries.find(e => e.name === 'Taylor');
  assert.equal(entry?.pending, true);
  assert.equal(entry?.count, 0);
});

test('Undo and a reverted inning remove strikeouts and extra bases from the official box score', () => {
  const first = play(fixture(), 'K');
  const undone = exec(first, { type: 'undo', targetId: first.events.at(-1)!.id });
  assert.equal(boxScore(undone).totals.SO, 0);
  const second = play(play(quick(finishOurHalf(first), 0), '2B'), 'K');
  assert.equal(boxScore(second).totals.SO, 4);
  const final = exec(second, { type: 'endGame', reason: 'time', treatment: 'revert', note: 'called' });
  assert.equal(boxScore(final).totals.SO, 3);
  assert.deepEqual(boxScore(final).highlights, []);
});

test('Season SO follows the selected games and player identity across games', () => {
  const games = ['Mike', 'Mike', 'John'].map((name, i) => {
    const s = play(fixture(), 'K');
    const roster = s.config.roster.map((p, n) => n === 0 ? { ...p, name } : p);
    const state = { ...s, config: { ...s.config, roster, id: String(i), date: '2026-11-0' + (i + 1) } };
    return { summary: summarize(state), state, current: false, savedAt: state.config.date };
  });
  const key = seasonKey(games[0].state.config.teamName, '2026-11-01');
  const lines = (lastN: number | null) => seasonBatting(nameSeason(games, key, { ...NO_FILTER, lastN })!);
  assert.equal(lines(null).find(l => l.name === 'Mike')?.SO, 2);
  assert.deepEqual(lines(1).map(l => [l.name, l.SO]), [['John', 1]]);
});

test('#54: the box score lists the batting order, marks substitutes and leaves unused bench players out', () => {
  const game = fixture();
  const lineupIds = game.config.lineup.map(s => s.playerId);
  const bench = game.config.roster.find(p => !lineupIds.includes(p.id))!;
  assert.deepEqual(boxScore(game).players.map(p => p.id), lineupIds);
  assert.ok(!boxScore(game).players.some(p => p.id === bench.id), 'an unused bench player is not listed');
  const slot = game.config.lineup[0];
  const sub = exec(game, { type: 'substitute', slotId: slot.slotId, playerId: bench.id });
  const subLine = boxScore(sub).players.find(p => p.id === bench.id);
  assert.equal(subLine?.substitute, true, 'a substitute stays listed and is marked');
  assert.ok(boxScore(sub).players.some(p => p.id === slot.playerId), 'the replaced player stays listed');
});
test('#54: a courtesy-only runner is not listed as a substitute in the game box score', () => {
  const game = fixture({ gameplay: g => ({ ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false } }) });
  const first = play(game, '1B');
  const runner = Object.values(first.view.bases)[0]!;
  const courtesy = exec(first, { type: 'courtesyRunner', runnerId: runner.id, playerId: 'p10' });
  const line = boxScore(courtesy).players.find(p => p.id === 'p10');
  assert.equal(line, undefined, 'a courtesy runner is not a batting-line substitute (the season line keeps CR)');
});
