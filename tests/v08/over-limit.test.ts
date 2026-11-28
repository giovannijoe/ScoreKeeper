// v0.8.1: HR(F) is never locked. Over the fence home-run limit the league's rule decides: an automatic batter out, or the umpire's ruling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fenceTap, overLimitOut, OVER_LIMIT_NOTE } from '../../src/domain/overLimit.ts';
import { fenceGate } from '../../src/domain/fence.ts';
import { exec, finishOurHalf, game, nextId, play, withBases } from '../v05/helpers.ts';
import type { GameplayRules, GameState } from '../../src/domain/types.ts';

/** Our team at its limit: fixed total 1, one fence HR already hit. */
const atLimit = (penalty: GameplayRules['fence']['penalty']): GameState =>
  play(game({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'fixed', total: 1, penalty } }) }), 'HR');

test('under the limit HR(F) is an ordinary fence HR; with no fence there is nothing to tap', () => {
  assert.deepEqual(fenceTap(game({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'fixed', total: 2 } }) })), { kind: 'hr' });
  assert.equal(fenceTap(game({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'none' } }) })).kind, 'none');
});

test('over the limit with the "batter out" rule: one tap records the batter out on a dead ball; runners stay; AB charged; counts unchanged', () => {
  const s = withBases(atLimit('dead-ball-out'), 0b011);
  assert.equal(fenceGate(s.config, s.view).status, 'blocked');
  assert.deepEqual(fenceTap(s), { kind: 'out' });
  const eventId = nextId(), action = overLimitOut(s, eventId), after = exec(s, action, eventId);
  assert.equal(after.view.outs, 1); assert.equal(after.view.halfRuns, s.view.halfRuns, 'no run scores on the dead ball');
  assert.deepEqual(Object.keys(after.view.bases).sort(), ['1', '2'], 'runners stay where they were');
  const batter = s.config.lineup[s.view.cursor].slotId, st = after.view.stats[s.view.membership[batter]];
  assert.deepEqual([st.PA, st.AB, st.H, st.HR_F], [1, 1, 0, 0]);
  assert.equal(after.view.pending.length, 0, 'nothing is left pending: the league rule settles it');
  assert.equal(action.ruling?.note, OVER_LIMIT_NOTE);
  assert.deepEqual(fenceGate(after.config, after.view).own, fenceGate(s.config, s.view).own, 'the allowed fence-HR count does not change');
  assert.equal(fenceTap(after).kind, 'out', 'still over the limit for the next batter');
});

test('over the limit when the penalty is not confirmed: the umpire rules (Review), nothing is recorded automatically', () => {
  assert.deepEqual(fenceTap(atLimit('unconfirmed')), { kind: 'umpire' });
});

test('matching rule (MLS 2, then up 1): a team at 2 waiting for the other team taps HR(F) and the batter is out', () => {
  let s = game({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'match', initial: 2, lead: 1, penalty: 'dead-ball-out' } }) });
  s = play(play(s, 'HR'), 'HR');
  assert.equal(fenceGate(s.config, s.view).status, 'wait');
  assert.deepEqual(fenceTap(s), { kind: 'out' });
  const id = nextId(), after = exec(s, overLimitOut(s, id), id);
  assert.equal(after.view.outs, 1);
});

test('the automatic out can be the third out: the half ends as usual and can be undone', () => {
  let s = atLimit('dead-ball-out');
  s = play(play(s, 'K'), 'K');
  const id = nextId(), after = exec(s, overLimitOut(s, id), id);
  assert.equal(after.view.outs, 3); assert.equal(after.view.stopReason, 'three-outs');
  const undone = exec(after, { type: 'undo', targetId: id });
  assert.equal(undone.view.outs, 2);
  void finishOurHalf;
});
