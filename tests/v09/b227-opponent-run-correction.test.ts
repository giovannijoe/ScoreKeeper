// v1.1 (B-227, D-72): an appended correction sets the right total of the opponent's runs in one completed half, in an active or a
// Final game. The original entries stay in the log, the inning's line-score cell, the total and the official score follow it, and
// the result (W, L or T) may change. Our own runs are corrected only through the plays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { correctableOpponentHalves, replay } from '../../src/domain/engine.ts';
import { summarize } from '../../src/domain/library.ts';
import type { Action, GameState } from '../../src/domain/types.ts';
import { exec, finishOurHalf, game, opponentOuts, play, rejects } from '../v05/helpers.ts';
import type { Build } from '../v05/helpers.ts';
const fix = (inning: number, runs: number, note = 'umpire card'): Action => ({ type: 'opponentRunsCorrection', inning, runs, note });
const live = (s: GameState) => s.view.opponentMode === 'live' ? s : exec(s, { type: 'opponentMode', mode: 'live' });
const runs = (s: GameState, n: number) => { s = live(s); for (let i = 0; i < n; i++) s = exec(s, { type: 'opponentRun', amount: 1 }); return s; };
/** We are away: top 1 ours (no runs), bottom 1 theirs with `n` runs, then top 2 begins. */
function afterTheirFirst(n: number, b: Build = {}): GameState { return opponentOuts(runs(finishOurHalf(game(b)), n)); }

test('B-227 too many runs: bottom 1 recorded 3 is corrected to 1 in that inning; the entries stay, undo restores', () => {
  const s = afterTheirFirst(3), fixed = exec(s, fix(1, 1, 'three taps, one run'), 'fix-1');
  assert.equal(s.view.innings[0].opponent, 3);
  assert.equal(fixed.view.innings[0].opponent, 1, 'the line-score cell of the inning where the runs were recorded');
  assert.equal(fixed.view.score.opponent, 1);
  assert.deepEqual(fixed.events.slice(0, -1), s.events, 'every original entry is kept');
  assert.equal(fixed.view.inning, 2); assert.equal(fixed.view.half, 'top'); assert.equal(fixed.view.halfRuns, 0, 'the half in progress is untouched');
  assert.match(fixed.units['fix-1'].text, /Them runs corrected: bottom 1 3 → 1\. Score 0–3 → 0–1\. Reason: three taps, one run/);
  assert.deepEqual(fixed.units['fix-1'].scoreAfter, { us: 0, opponent: 1 });
  const again = replay(fixed.config, fixed.events); assert.ok(again.ok); assert.deepEqual(again.state.view, fixed.view, 'replay gives the same game');
  const undone = exec(fixed, { type: 'undo', targetId: 'fix-1' });
  assert.equal(undone.view.innings[0].opponent, 3); assert.equal(undone.view.score.opponent, 3);
});

test('B-227 missed runs: bottom 1 recorded 1 is corrected up to 4; later innings and scoring continue from the corrected score', () => {
  let s = exec(afterTheirFirst(1), fix(1, 4));
  assert.equal(s.view.innings[0].opponent, 4); assert.equal(s.view.score.opponent, 4);
  s = opponentOuts(runs(finishOurHalf(s), 2));
  assert.deepEqual(s.view.innings.slice(0, 2).map(r => r.opponent), [4, 2]); assert.equal(s.view.score.opponent, 6);
  s = exec(s, fix(1, 0, 'scorebook check'));
  assert.deepEqual(s.view.innings.slice(0, 2).map(r => r.opponent), [0, 2]); assert.equal(s.view.score.opponent, 2, 'a later correction of the same half sets its total again');
});

test('B-227 limits: only completed opponent halves; a reason; a changed total within the cap and at least their fence HRs', () => {
  const fenced: Build = { runCap: 5, gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'unlimited' } }) };
  let half = runs(finishOurHalf(game(fenced)), 1);
  rejects(half, fix(1, 0), /Only a completed opponent half/);
  half = exec(half, { type: 'opponentFence', runs: 2 });
  const s = opponentOuts(half);
  assert.deepEqual(correctableOpponentHalves(s.config, s.view), [{ inning: 1, half: 'bottom', runs: 3, min: 1, max: 5 }]);
  rejects(s, fix(2, 0), /Only a completed opponent half/);
  rejects(s, fix(1, 6), /from 1 to 5/);
  rejects(s, fix(1, 0), /from 1 to 5/); // a credited fence HR scores at least the batter
  rejects(s, fix(1, 3), /already shows 3 runs/);
  rejects(s, fix(1, 2, '  '), /Correction reason is required/);
  rejects(s, { type: 'opponentRunsCorrection', inning: '1', runs: 2, note: 'x' } as unknown as Action, /Only a completed opponent half/);
  assert.equal(exec(s, fix(1, 1)).view.score.opponent, 1);
  rejects(exec(s, fix(1, 1)), { type: 'group', label: 'x', children: [{ id: 'c1', action: fix(1, 2) as never }] }, /plays and coed choices only/);
});

test('B-227 Final game: a correction keeps it Final, changes the official score and the result, and the library follows', () => {
  // We are home in a one-inning game: they score 3 in the top, we go down in order, so we lose 0–3.
  const s = finishOurHalf(opponentOuts(runs(game({ side: 'home', innings: 1 }), 3)));
  assert.equal(s.view.status, 'complete'); assert.equal(summarize(s).result, 'L');
  const fixed = exec(s, fix(1, 0, 'umpire card: no runs'), 'fix-final');
  assert.equal(fixed.view.status, 'complete', 'still Final');
  assert.deepEqual(fixed.view.control.ended?.official, { us: 0, opponent: 0 });
  assert.equal(summarize(fixed).result, 'T'); assert.equal(summarize(fixed).them, 0);
  assert.equal(fixed.view.completionReason, 'Regulation · opponent runs corrected', 'the old text named a loss');
  assert.match(fixed.units['fix-final'].text, /Score 0–3 → 0–0 · result L → T/);
  rejects(fixed, { type: 'opponentRun', amount: 1 }, /The game is complete/);
});

test('B-227 walk-off half: the winning-run rule limits the corrected total; lowering it turns their win into a tie', () => {
  // We are away in a one-inning game: two solo HRs, then they walk off with 3 in the bottom (the third run wins).
  let s = finishOurHalf(play(play(game({ innings: 1 }), 'HR'), 'HR'));
  s = runs(s, 3); assert.equal(s.view.stopReason, 'walkoff'); s = exec(s, { type: 'endHalf', reason: 'walkoff' });
  assert.equal(s.view.status, 'complete'); assert.equal(summarize(s).result, 'L');
  assert.equal(correctableOpponentHalves(s.config, s.view)[0].max, 3, 'only the runs needed to win count');
  rejects(s, fix(1, 4), /from 0 to 3/);
  const tied = exec(s, fix(1, 2));
  assert.deepEqual(tied.view.control.ended?.official, { us: 2, opponent: 2 }); assert.equal(summarize(tied).result, 'T');
  assert.equal(tied.view.halfRuns, 2, 'the last half of a Final game shows the corrected runs too');
});

test('B-227 reverted ending: a correction inside the official cutoff changes the official score', () => {
  let s = finishOurHalf(play(game(), 'HR'));
  s = opponentOuts(runs(s, 2)); s = play(s, 'K');
  s = exec(s, { type: 'endGame', reason: 'umpire', treatment: 'revert', note: 'rain' });
  assert.deepEqual(s.view.control.ended?.official, { us: 1, opponent: 2 }); assert.equal(s.view.control.ended?.officialCutoff, 1);
  const fixed = exec(s, fix(1, 0));
  assert.deepEqual(fixed.view.control.ended?.official, { us: 1, opponent: 0 }); assert.equal(summarize(fixed).result, 'W');
  assert.equal(fixed.view.completionReason, s.view.completionReason, 'an umpire ending keeps its recorded reason');
});

test('B-227 our own runs are not correctable this way', () => {
  const s = finishOurHalf(play(game(), 'HR'));
  assert.deepEqual(correctableOpponentHalves(s.config, s.view), [], 'our completed half is never listed');
  rejects(s, fix(1, 0), /Only a completed opponent half/);
  const theirs = opponentOuts(runs(game({ side: 'home' }), 1));
  assert.deepEqual(correctableOpponentHalves(theirs.config, theirs.view).map(h => [h.inning, h.half]), [[1, 'top']]);
});
