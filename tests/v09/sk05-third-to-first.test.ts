import assert from 'node:assert/strict';
import test from 'node:test';
import { replay } from '../../src/domain/engine.ts';
import { dpChoices, reviewError, reviewOutcome, reviewPreview, selectDP } from '../../src/domain/review.ts';
import { chainHashes } from '../../src/sync/canonical.ts';
import { draftFor, exec, game, outs, runnerOn, withBases } from '../v05/helpers.ts';

for (const startingOuts of [0, 1]) for (const entry of ['groundout', 'GIDP'] as const) {
  test(`SK-05: third-to-first via ${entry} with ${startingOuts} out(s)`, () => {
    const before = outs(withBases(game(), 0b011), startingOuts);
    const { p, d, eventId } = draftFor(before, entry);
    const [batter, first, second] = [runnerOn(p, 0), runnerOn(p, 1), runnerOn(p, 2)];
    const selected = selectDP(before, p, d, 'third-to-first');
    assert.equal(reviewError(before, p, selected), null);
    assert.equal(reviewPreview(before, p, selected, eventId)?.outs, 2);
    const dp = reviewOutcome(before, p, selected, 'GIDP', eventId);
    const ground = reviewOutcome(before, p, dp, 'groundout', eventId);
    assert.equal(dp.displayOutcome, 'GIDP');
    assert.equal(ground.displayOutcome, undefined);
    assert.equal(ground.action, selected.action);
    assert.equal(dp.action, selected.action);
    assert.deepEqual(selected.action, {
      type: 'play', outcome: 'groundout', batterId: p.batterId, outOrder: [second, batter], scoringOrder: [],
      movements: [
        { runnerId: batter, to: 'out', outAt: 1, outKind: 'batter-before-first', rbi: false },
        { runnerId: second, to: 'out', outAt: 3, outKind: 'force', rbi: false },
        { runnerId: first, to: 2, rbi: false },
      ],
      ...(startingOuts ? { thirdOut: { runnerId: batter, countedRunIds: [] } } : {}),
    });
    for (const [choice, order, kind] of [['conventional', [first, batter], 'force'], ['reverse', [batter, first], 'tag']] as const) {
      const alternative = selectDP(before, p, selected, choice);
      assert.equal(reviewError(before, p, alternative), null);
      assert.equal(alternative.action.outcome, 'GIDP');
      assert.deepEqual(alternative.action.outOrder, order);
      assert.equal(alternative.action.movements.find(m => m.runnerId === first)!.outKind, kind);
    }
    const after = exec(before, selected.action, eventId);
    assert.equal(after.view.outs, startingOuts + 2);
    assert.deepEqual(after.view.bases, { 2: before.view.bases[1] });
    assert.equal(after.view.stopReason, startingOuts ? 'three-outs' : undefined);
    assert.deepEqual(after.view.stats[p.batterId], { ...before.view.stats[p.batterId], PA: 1, AB: 1, GIDP: 1 });
    assert.deepEqual(after.view.creditedRuns[eventId], []);
    assert.match(after.units[eventId].text, /P\d+ — ground out\. P0 forced out at 3B; P1 to 2B/);
    assert.deepEqual(chainHashes(after.config, after.events).slice(0, -1), chainHashes(before.config, before.events));
    const again = replay(after.config, after.events);
    assert.ok(again.ok);
    assert.deepEqual(again.state.view, after.view);
    const undone = exec(after, { type: 'undo', targetId: eventId });
    assert.deepEqual(undone.view.bases, before.view.bases);
    assert.deepEqual(undone.view.stats, before.view.stats);
    assert.equal(undone.view.outs, startingOuts);
  });
}

test('SK-05: third to first is not offered without both runners or when only one out remains', () => {
  for (const [bases, startingOuts] of [[0b001, 0], [0b010, 0], [0b111, 0], [0b011, 2]]) {
    const state = outs(withBases(game(), bases), startingOuts);
    const { p, d } = draftFor(state, 'groundout');
    assert.equal(dpChoices(state, p, d).some(choice => choice.id === 'third-to-first'), false);
  }
});
