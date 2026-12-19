import assert from 'node:assert/strict';
import test from 'node:test';
import { boxScore, seasonBatting } from '../../src/domain/boxScore.ts';
import { NO_FILTER, seasonKey, seasonView, summarize } from '../../src/domain/library.ts';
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
    ['2B', [['Mike', 1]]], ['3B', [['Giovanni', 1]]], ['HR', [['Chris', 1], ['Alex', 1]]],
    ['TB', [['Chris', 4], ['Alex', 4], ['Giovanni', 3], ['Mike', 2]]],
  ]);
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
  const lines = (lastN: number | null) => seasonBatting(seasonView(games, key, { ...NO_FILTER, lastN })!);
  assert.equal(lines(null).find(l => l.name === 'Mike')?.SO, 2);
  assert.deepEqual(lines(1).map(l => [l.name, l.SO]), [['John', 1]]);
});
