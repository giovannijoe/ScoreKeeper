// v0.9.3 (F6): the batter's line in this game replaces "slot N" in the Now / On deck / In the hole strip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gameLine } from '../../src/domain/lineup.ts';
import { zeroStats } from '../../src/domain/engine.ts';
import { game, play } from '../v05/helpers.ts';

test('before the first plate appearance the line says "First time up"', () => {
  assert.equal(gameLine(undefined), 'First time up');
  assert.equal(gameLine(zeroStats()), 'First time up');
});
test('hits for at-bats always; RBI and walks only when there are some', () => {
  assert.equal(gameLine({ ...zeroStats(), PA: 3, AB: 3, H: 2, RBI: 2 }), '2-for-3, 2 RBI');
  assert.equal(gameLine({ ...zeroStats(), PA: 1, AB: 1 }), '0-for-1');
  assert.equal(gameLine({ ...zeroStats(), PA: 2, AB: 1, H: 1, BB: 1 }), '1-for-1, 1 BB');
  assert.equal(gameLine({ ...zeroStats(), PA: 1, AB: 0, BB: 1 }), '0-for-0, 1 BB');
});
test('the line follows the game the engine scored, so a single and a strikeout read 1-for-1 and 0-for-1', () => {
  let s = game();
  const first = s.view.membership[s.config.lineup[0].slotId], second = s.view.membership[s.config.lineup[1].slotId];
  assert.equal(gameLine(s.view.stats[first]), 'First time up');
  s = play(s, '1B'); s = play(s, 'K');
  assert.equal(gameLine(s.view.stats[first]), '1-for-1');
  assert.equal(gameLine(s.view.stats[second]), '0-for-1');
});
