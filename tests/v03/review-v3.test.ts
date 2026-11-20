import test from 'node:test';
import assert from 'node:assert/strict';
import { availableActions, createGame, DEFAULT_POLICY, proposePlay, transition } from '../../src/frozen/v03/domain/engine.ts';
import { confirmationAction } from '../../src/frozen/v03/domain/controller.ts';
import { destinationOptions, outAtOptions, outKindOptions, PRIMARY_OUTCOMES, timingRunOptions } from '../../src/frozen/v03/domain/rules.ts';
import { createReview, dpChoices, fcStatement, fixedAppealNullification, fixedDestinationRepair, needsCause, needsReachedObservation, reviewCatch, reviewControls, reviewDestination, reviewError, reviewHit, reviewMovement, reviewNote, reviewOutcome, reviewPreview, reviewProposal, reviewRows, reviewSequence, reviewTarget, reviewTiming, reviewTimingOptions, selectDP, shouldReviewPlay, timingKey } from '../../src/frozen/v03/domain/review.ts';
import { backupJson, importBackup } from '../../src/frozen/v03/domain/export.ts';
import { OperationLock } from '../../src/frozen/v03/storage/operationLock.ts';
import { resolveFocusTarget } from '../../src/frozen/v03/components/focusTarget.ts';
import { SaveController } from '../../src/frozen/v03/storage/saveController.ts';
import { StaleStorageError } from '../../src/frozen/v03/storage/persistence.ts';
import type { Action, GameConfig, GameState, Outcome } from '../../src/frozen/v03/domain/types.ts';

let sequence = 0;
const id = () => `review-${++sequence}`, at = '2026-11-16T07:00:00Z';
function config(overrides: Partial<GameConfig> = {}): GameConfig {
  return { id: 'review-game', teamName: 'Us', opponent: 'Them', date: '2026-11-16', side: 'away', roster: Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `Player ${i}`, number: `${i}` })), rules: { innings: 7, runCap: 99, openLastInning: false, outsPerHalf: 3 }, policy: DEFAULT_POLICY, ...overrides };
}
function setup(c = config()) { const r = createGame(c); if (!r.ok) throw Error((r as { error: { message: string } }).error.message); return r.state; }
function execute(s: GameState, action: Action, eventId = id()) {
  const r = transition(s, { ...action, eventId, expectedVersion: s.version, at });
  assert.equal(r.ok, true, r.ok ? '' : r.error.message); if (!r.ok) throw Error((r as { error: { message: string } }).error.message); return r.state;
}
function play(s: GameState, outcome: Outcome) { const eventId = id(); return execute(s, confirmationAction(proposePlay(s, outcome, eventId)), eventId); }
function bases(mask: number, outs = 0, c = config()) {
  let s = setup(c);
  for (const base of [3, 2, 1] as const) if (mask & (1 << (base - 1))) {
    const eventId = id(), p = proposePlay(s, `${base}B` as Outcome, eventId), action = confirmationAction(p);
    action.movements = action.movements.map(m => { const actor = p.participants.find(p => p.runner.id === m.runnerId)!; return actor.from ? { runnerId: m.runnerId, to: actor.from, rbi: false } : m; }); action.scoringOrder = []; s = execute(s, action, eventId);
  }
  for (let i = 0; i < outs; i++) s = play(s, 'K');
  return s;
}
function review(s: GameState, outcome: Outcome) { const eventId = id(), p = proposePlay(s, outcome, eventId); return { eventId, p, d: createReview(s, p) }; }

test('v0.3 pure review retains all 312 action contexts / 263 available v0.2 proposals', () => {
  let contexts = 0, valid = 0;
  for (let mask = 0; mask < 8; mask++) for (let outs = 0; outs < 3; outs++) {
    const s = bases(mask, outs);
    for (const outcome of [...PRIMARY_OUTCOMES, 'IFF' as const]) {
      contexts++;
      if (!availableActions(s).find(o => o.value === outcome)!.enabled) continue;
      const { p, d, eventId } = review(s, outcome);
      assert.equal(reviewError(s, p, d), null, `${mask}/${outs}/${outcome}`);
      const preview = reviewPreview(s, p, d, eventId)!;
      assert.ok(preview); const next = execute(s, d.action, eventId);
      assert.deepEqual(preview.creditedRunIds, next.view.creditedRuns[eventId]); valid++;
    }
  }
  assert.equal(contexts, 312); assert.equal(valid, 263);
});

test('UI routing reviews every hit including empty-base batter-only corrections, while routine fixed outs retain one tap', () => {
  const s = setup();
  for (const outcome of ['1B', '2B', '3B', 'HR', 'ROE'] as const) assert.equal(shouldReviewPlay(proposePlay(s, outcome, id())), true);
  for (const outcome of ['airout', 'groundout', 'K', 'BB'] as const) assert.equal(shouldReviewPlay(proposePlay(s, outcome, id())), false);
  const occupied = bases(1); assert.equal(shouldReviewPlay(proposePlay(occupied, 'FC', id())), true);
  const { p, d, eventId } = review(s, '2B'); let next = reviewDestination(s, p, d, p.participants[0].runner.id, 3);
  assert.match(reviewError(s, p, next)!, /throw or error/);
  next = reviewMovement(s, p, next, p.participants[0].runner.id, { advanceCause: 'throw' });
  assert.equal(reviewError(s, p, next), null); assert.equal(reviewPreview(s, p, next, eventId)!.hitBases, 2);
  assert.equal(next.action.movements[0].to, 3); assert.equal(next.action.outcome, '2B');
  const roe = review(s, 'ROE'), advanced = reviewDestination(s, roe.p, roe.d, roe.p.participants[0].runner.id, 3);
  assert.equal(reviewError(s, roe.p, advanced), null); assert.equal(reviewPreview(s, roe.p, advanced, roe.eventId)!.hitBases, 0);
});

test('stable batter / third-to-first rows include holding runners and never mutate proposal', () => {
  const s = bases(7), { p, d } = review(s, 'FC'), snapshot = JSON.stringify(p);
  assert.deepEqual(reviewRows(p).map(p => p.from), [0, 3, 2, 1]);
  const next = reviewDestination(s, p, d, s.view.bases[2]!.id, 3);
  assert.deepEqual(reviewRows(p).map(p => p.from), [0, 3, 2, 1]); assert.equal(JSON.stringify(p), snapshot);
  assert.equal(next.action.movements.find(m => m.runnerId === s.view.bases[3]!.id)!.to, 3);
});

test('named shared-base draft conflicts are legal edits, block Save, retain every other actor, and can be repaired', () => {
  const s = bases(3), { p, d } = review(s, '1B'), r1 = s.view.bases[1]!.id, r2 = s.view.bases[2]!.id;
  assert.ok(destinationOptions(s, p, p.participants.find(p => p.runner.id === r1)!).find(o => o.value === 3)!.enabled);
  const next = reviewDestination(s, p, d, r1, 3);
  assert.equal(next.action.movements.find(m => m.runnerId === r2)!.to, 3);
  assert.deepEqual(next.action.movements.filter(m => m.runnerId !== r1), d.action.movements.filter(m => m.runnerId !== r1));
  assert.match(reviewError(s, p, next)!, /Player 0.*Player 1|Player 1.*Player 0/);
  assert.match(reviewError(s, p, next)!, /both at 3B.*nobody was moved/);
  assert.equal(reviewPreview(s, p, next, id()), null);
  assert.equal(reviewError(s, p, reviewDestination(s, p, next, r2, 'home')), null);
});

test('FC proposed force at second is action + Save with generated facts and no extra target/reached interaction', () => {
  const s = bases(1), { p, d, eventId } = review(s, 'FC');
  assert.equal(reviewError(s, p, d), null); assert.match(fcStatement(p, d.action), /Player 0.*out at 2B \(Force\)/);
  assert.equal(d.action.fcAttempt!.explanation, fcStatement(p, d.action));
  const next = execute(s, d.action, eventId); assert.equal(next.view.outs, 1); assert.equal(next.view.stats.p1.H, 0);
});

test('FC target switch changes generated explanation only; failed attempt with everyone safe is valid', () => {
  const s = bases(3), { p, d } = review(s, 'FC'), target = s.view.bases[2]!.id;
  const changed = reviewTarget(s, p, d, target);
  assert.deepEqual(changed.action.movements, d.action.movements);
  assert.match(changed.action.fcAttempt!.explanation, /Player 0.*safe at 2B.*failed/);
  assert.notEqual(changed.action.fcAttempt!.explanation, d.action.fcAttempt!.explanation);
  const onlySecond = bases(2), r = review(onlySecond, 'FC');
  const safe = reviewDestination(onlySecond, r.p, r.d, onlySecond.view.bases[2]!.id, 3);
  assert.match(safe.action.fcAttempt!.explanation, /safe at 3B.*failed/); assert.equal(reviewError(onlySecond, r.p, safe), null);
  assert.equal(execute(onlySecond, safe.action, r.eventId).view.outs, 0);
});

test('routine SF two pure operations preserve proposed RBI and expose exact preview', () => {
  const s = bases(4), { p, d, eventId } = review(s, 'SF');
  assert.equal(reviewError(s, p, d), null); assert.equal(d.action.movements.find(m => m.to === 'home')!.rbi, true);
  const preview = reviewPreview(s, p, d, eventId)!;
  assert.equal(preview.credited, 1); assert.equal(preview.rbi, 1); assert.equal(preview.outs, 1);
  const next = execute(s, d.action, eventId); assert.equal(next.view.stats.p1.SF, 1); assert.equal(next.view.stats.p1.AB, 0);
});

test('complete conventional / reverse DP atomically sets sequence, classification and RBI, preserving unrelated runners', () => {
  const s = bases(7, 1), { p, d, eventId } = review(s, 'GIDP');
  for (const choice of dpChoices(s, p, d)) {
    assert.equal(choice.error, null); const next = selectDP(s, p, d, choice.id);
    assert.equal(reviewError(s, p, next), null);
    const runner = p.participants.find(p => p.from === 1)!;
    const m = next.action.movements.find(m => m.runnerId === runner.runner.id)!;
    assert.equal(m.outKind, choice.id === 'reverse' ? 'tag' : 'force');
    assert.equal(needsReachedObservation(p, runner, m, next.action), choice.id === 'conventional');
    assert.deepEqual(next.action.movements.filter(m => p.participants.find(p => p.runner.id === m.runnerId)!.from > 1), d.action.movements.filter(m => p.participants.find(p => p.runner.id === m.runnerId)!.from > 1));
    const preview = reviewPreview(s, p, next, eventId)!; assert.equal(preview.outs, 2); assert.equal(preview.rbi, 0);
  }
});

test('generic sequence edit leaves invalid force visibly classified until explicit repair', () => {
  const s = bases(1), { p, d } = review(s, 'GIDP');
  const next = reviewSequence(s, p, d, 0, 1), r1 = s.view.bases[1]!.id;
  assert.equal(next.action.movements.find(m => m.runnerId === r1)!.outKind, 'force');
  assert.match(reviewError(s, p, next)!, /classification/); assert.equal(reviewPreview(s, p, next, id()), null);
  assert.equal(reviewError(s, p, reviewMovement(s, p, next, r1, { outKind: 'tag' })), null);
});

test('out location/type are editable through a temporary invalid force; tag is never a silent workaround', () => {
  const s = bases(1), { p, d } = review(s, 'FC'), actor = p.participants.find(p => p.from === 1)!, m = d.action.movements.find(m => m.runnerId === actor.runner.id)!;
  assert.equal(outAtOptions(p, actor, { ...m, outKind: undefined }).find(o => o.value === 3)!.enabled, true);
  const moved = reviewMovement(s, p, d, actor.runner.id, { outAt: 3 });
  assert.equal(moved.action.movements.find(m => m.runnerId === actor.runner.id)!.outKind, 'force'); assert.match(reviewError(s, p, moved)!, /location/);
  assert.equal(reviewError(s, p, reviewMovement(s, p, moved, actor.runner.id, { outKind: 'tag' })), null);
  const reached = reviewMovement(s, p, d, actor.runner.id, { forceBaseReached: true });
  assert.match(reviewError(s, p, reached)!, /classification/); assert.equal(reviewError(s, p, reviewMovement(s, p, reached, actor.runner.id, { outKind: 'tag' })), null);
});

test('one crossing timing needs an actual answer; relevant edits invalidate, RBI/note edits do not', () => {
  const s = bases(5, 1), { p, d, eventId } = review(s, 'SF'), r1 = s.view.bases[1]!.id;
  let next = reviewDestination(s, p, d, r1, 'out');
  assert.match(reviewError(s, p, next)!, /actual crossing timing/); assert.equal(reviewPreview(s, p, next, eventId), null);
  next = reviewTiming(s, p, next, 1); assert.equal(reviewError(s, p, next), null); assert.equal(reviewPreview(s, p, next, eventId)!.credited, 1);
  const note = reviewNote(s, p, next, 'Runner crossed before the tag'); assert.equal(note.timingAcknowledgment, next.timingAcknowledgment);
  const judgment = reviewMovement(s, p, next, s.view.bases[3]!.id, { rbi: false }); assert.equal(judgment.timingAcknowledgment, next.timingAcknowledgment);
  const changed = reviewMovement(s, p, next, r1, { outAt: 3 }); assert.equal(changed.timingAcknowledgment, undefined); assert.equal(reviewPreview(s, p, changed, eventId), null);
  const catchChange = reviewCatch(s, p, next, 'line'); assert.equal(catchChange.timingAcknowledgment, undefined);
  const after = reviewTiming(s, p, reviewOutcome(s, p, next, 'airout', eventId), 0); assert.equal(reviewError(s, reviewProposal(p, after), after), null); assert.equal(reviewPreview(s, p, after, eventId)!.credited, 0);
});

test('multiple crossing timing uses named legal prefixes; answer invalidates after changing crossings', () => {
  const s = bases(7, 1), { p, d, eventId } = review(s, 'airout');
  let next = reviewDestination(s, p, d, s.view.bases[3]!.id, 'home'); next = reviewDestination(s, p, next, s.view.bases[2]!.id, 'home'); next = reviewDestination(s, p, next, s.view.bases[1]!.id, 'out');
  assert.equal(next.action.scoringOrder.length, 2); assert.equal(reviewPreview(s, p, next, eventId), null);
  next = reviewTiming(s, p, next, 1); assert.deepEqual(next.action.thirdOut!.countedRunIds, [s.view.bases[3]!.id]); assert.equal(reviewPreview(s, p, next, eventId)!.credited, 1);
  next = reviewDestination(s, p, next, s.view.bases[2]!.id, 3); assert.equal(next.timingAcknowledgment, undefined);
});

test('supported appeal permits only leading prefixes, never force; unsupported appeals remain blocked', () => {
  const s = bases(7, 1), { p, d, eventId } = review(s, 'airout');
  let next = reviewDestination(s, p, d, s.view.bases[3]!.id, 'home'); next = reviewDestination(s, p, next, s.view.bases[1]!.id, 'home'); next = reviewDestination(s, p, next, s.view.bases[2]!.id, 'out');
  next = reviewMovement(s, p, next, s.view.bases[2]!.id, { outKind: 'appeal', outAt: 2 });
  assert.deepEqual(timingRunOptions(p, next.action).map(o => o.enabled), [true, true, false]);
  const bothBefore = reviewTiming(s, p, next, 2);
  assert.deepEqual(bothBefore.action.observedBeforeThirdOutIds, [s.view.bases[3]!.id, s.view.bases[1]!.id]);
  assert.deepEqual(bothBefore.action.thirdOut!.countedRunIds, [s.view.bases[3]!.id]);
  assert.deepEqual(reviewTimingOptions(p, next.action).map(o => o.enabled), [true, true, true]);
  next = reviewTiming(s, p, next, 1); assert.equal(reviewError(s, p, next), null); assert.equal(reviewPreview(s, p, next, eventId)!.credited, 1);
  const wrongBase = reviewMovement(s, p, next, s.view.bases[2]!.id, { outAt: 3 }); assert.match(reviewError(s, p, wrongBase)!, /retouch appeals/); assert.equal(reviewPreview(s, p, wrongBase, eventId), null);
  const fc = review(bases(2), 'FC'); const actor = fc.p.participants[1];
  assert.equal(outKindOptions(fc.p, actor, fc.d.action.movements, fc.d.action.outOrder!).find(o => o.value === 'appeal')!.enabled, false);
});

test('third force/catch retirement eliminates runs without a timing question', () => {
  const s = bases(7, 2), { p, d, eventId } = review(s, 'FC');
  const next = reviewDestination(s, p, d, s.view.bases[3]!.id, 'home');
  assert.equal(reviewError(s, p, next), null); assert.equal(next.timingAcknowledgment, undefined);
  const preview = reviewPreview(s, p, next, eventId)!; assert.equal(preview.credited, 0); assert.match(preview.summary, /third out force/);
  const caught = review(bases(4, 2), 'airout'); assert.equal(caught.d.timingAcknowledgment, undefined);
});

test('hit credit remains separate from final base and preserves throw cause / notes during edits', () => {
  const s = bases(2), { p, d, eventId } = review(s, '2B'), batter = p.participants[0].runner.id;
  let next = reviewMovement(s, p, d, batter, { advanceCause: 'throw' }); next = reviewDestination(s, p, next, batter, 3);
  assert.equal(next.action.outcome, '2B'); assert.equal(next.action.movements[0].advanceCause, 'throw'); assert.equal(reviewError(s, p, next), null);
  next = reviewNote(s, p, next, 'Advanced on throw'); next = reviewHit(s, p, next, '1B'); assert.equal(next.action.movements[0].to, 3); assert.equal(next.action.movements[0].advanceCause, 'throw'); assert.equal(next.action.note, 'Advanced on throw');
  assert.equal(reviewPreview(s, p, next, eventId)!.hitBases, 1);
});

test('meaningful reclassification zero-run SF to catch; FC to hit/ROE preserves observed kinds and flags incompatibility', () => {
  const s = bases(4), r = review(s, 'SF');
  const held = reviewDestination(s, r.p, r.d, s.view.bases[3]!.id, 3); assert.match(reviewError(s, r.p, held)!, /credited run/);
  const caught = reviewOutcome(s, r.p, held, 'airout', r.eventId); assert.equal(reviewError(s, reviewProposal(r.p, caught), caught), null);
  const forceState = bases(1), fc = review(forceState, 'FC');
  const hit = reviewOutcome(forceState, fc.p, fc.d, '1B', fc.eventId); assert.equal(hit.action.movements[1].outKind, 'force'); assert.ok(reviewError(forceState, reviewProposal(fc.p, hit), hit));
  const roe = reviewOutcome(forceState, fc.p, fc.d, 'ROE', fc.eventId); assert.equal(roe.action.fcAttempt, undefined); assert.equal(roe.action.movements[1].outKind, 'force'); assert.equal(reviewError(forceState, reviewProposal(fc.p, roe), roe), null);
});

test('single legal destination after reclassification has explicit per-actor repair, without silently moving others', () => {
  const s = bases(2), r = review(s, '2B'); let hr = reviewOutcome(s, r.p, r.d, 'HR', r.eventId), p = reviewProposal(r.p, hr);
  assert.equal(hr.action.movements[0].to, 2); assert.ok(reviewError(s, p, hr));
  const repair = fixedDestinationRepair(s, p, p.participants[0], hr.action); assert.equal(repair, 'home');
  const others = hr.action.movements.slice(1); hr = reviewDestination(s, p, hr, p.participants[0].runner.id, repair!); assert.deepEqual(hr.action.movements.slice(1), others); assert.equal(reviewError(s, p, hr), null);
  const s2 = bases(2), actual = review(s2, 'SF'); let k = reviewOutcome(s2, actual.p, actual.d, 'K', actual.eventId); p = reviewProposal(actual.p, k);
  const runner = p.participants[1]; assert.equal(fixedDestinationRepair(s2, p, runner, k.action), 2);
  k = reviewDestination(s2, p, k, runner.runner.id, 2); assert.equal(reviewError(s2, p, k), null);
});

test('authoritative preview cap/walkoff credits, hit cap, HR exception, and DP no-RBI are exact', () => {
  const capped = bases(7, 0, config({ rules: { innings: 7, runCap: 1, openLastInning: false, outsPerHalf: 3 } })), r = review(capped, 'HR');
  const preview = reviewPreview(capped, r.p, r.d, r.eventId)!; assert.equal(preview.crossed, 4); assert.equal(preview.credited, 1); assert.equal(preview.rbi, 1); assert.match(preview.summary, /inning cap/);
  let home = setup(config({ side: 'home', rules: { innings: 1, runCap: 99, openLastInning: true, outsPerHalf: 3 } })); home = execute(home, { type: 'quickScore', runs: 0 }); home = execute(home, { type: 'endHalf', reason: 'quick-score-completed' }); for (let n = 0; n < 3; n++) home = play(home, 'BB');
  const winning = review(home, '2B'); let d = winning.d; for (const m of d.action.movements.filter(m => m.to === 'home')) d = reviewMovement(home, winning.p, d, m.runnerId, { rbi: true });
  const win = reviewPreview(home, winning.p, d, winning.eventId)!; assert.equal(win.credited, 1); assert.equal(win.rbi, 1); assert.equal(win.hitBases, 1); assert.match(win.summary, /winning run limit.*winning hit credited 1B/);
  const hr = review(home, 'HR'); assert.equal(reviewPreview(home, hr.p, hr.d, hr.eventId)!.credited, 4);
});

test('cap trimming on third-out tag with all crossings before it reports cap, not a spurious timing reduction', () => {
  const s = bases(7, 1, config({ rules: { innings: 7, runCap: 1, openLastInning: false, outsPerHalf: 3 } })), { p, d, eventId } = review(s, 'airout');
  let next = reviewDestination(s, p, d, s.view.bases[3]!.id, 'home'); next = reviewDestination(s, p, next, s.view.bases[2]!.id, 'home'); next = reviewDestination(s, p, next, s.view.bases[1]!.id, 'out'); next = reviewTiming(s, p, next, 2);
  const preview = reviewPreview(s, p, next, eventId)!; assert.equal(preview.crossed, 2); assert.equal(preview.credited, 1); assert.match(preview.summary, /inning cap/); assert.doesNotMatch(preview.summary, /third out tag/);
  assert.equal(execute(s, next.action, eventId).view.stopReason, 'three-outs');
});

test('optional note is additive schema2 with strict length/type rules; original schema2 remains writable', () => {
  const s = bases(4), { p, d, eventId } = review(s, 'SF'), note = reviewNote(s, p, d, 'Observed legal tag-up');
  const saved = execute(s, note.action, eventId); assert.equal(saved.events.at(-1)!.action.type, 'play'); assert.equal(importBackup(backupJson(saved)).ok, true);
  for (const invalid of [301, 'x'.repeat(301), null]) {
    const result = transition(s, { ...d.action, note: invalid as never, eventId, expectedVersion: s.version, at }); assert.equal(result.ok, false); if (!result.ok) assert.match(result.error.message, /note/);
  }
  const imported = importBackup(backupJson(s)); assert.ok(imported.ok); if (imported.ok) assert.equal(execute(imported.state, d.action, eventId).version, s.version + 1);
});

test('selected required batter-out cause remains editable from batted ball to throw/error without changing Out or hit credit', () => {
  const s = setup(), { p, d, eventId } = review(s, '2B'), actor = p.participants[0];
  let next = reviewDestination(s, p, d, actor.runner.id, 'out');
  assert.equal(next.action.movements[0].advanceCause, 'batted-ball');
  assert.equal(needsCause(p, actor, next.action.movements[0]), true);
  for (const advanceCause of ['throw', 'error'] as const) {
    next = reviewMovement(s, p, next, actor.runner.id, { advanceCause });
    assert.equal(needsCause(p, actor, next.action.movements[0]), true);
    assert.equal(next.action.movements[0].to, 'out'); assert.equal(next.action.movements[0].outAt, 3);
    assert.equal(next.action.outcome, '2B'); assert.equal(reviewError(s, p, next), null);
    const preview = reviewPreview(s, p, next, eventId)!; assert.equal(preview.outs, 1); assert.equal(preview.hitBases, 2);
  }
});

test('logical focus resolution selects remounted edited-runner control, ignores detached nodes and has connected fallbacks', () => {
  const old = { control: 'destination-out', runnerId: 'r1', connected: false, name: 'removed node' };
  const other = { control: 'destination-out', runnerId: 'r2', connected: true, name: 'other runner' };
  const replacement = { control: 'destination-out', runnerId: 'r1', connected: true, name: 'newly mounted Out' };
  const details = { control: 'details', runnerId: 'r1', connected: true, name: 'actor fallback' };
  const cancel = { control: 'cancel', connected: true, name: 'connected global fallback' };
  const target = { control: 'destination-out', runnerId: 'r1' };
  assert.equal(resolveFocusTarget(target, [old, other, replacement, details, cancel]), replacement);
  assert.equal(resolveFocusTarget(target, [old, other, details, cancel]), details);
  assert.equal(resolveFocusTarget(target, [old, other, cancel]), cancel);
  assert.equal(resolveFocusTarget(target, [old]), undefined);
  const change = { control: 'change', connected: true, name: 'header' };
  assert.equal(resolveFocusTarget({ control: 'change' }, [other, cancel, change]), change);
});

test('preceding retouch appeal automatically nullifies following crossing without forcing a false After answer', () => {
  const s = bases(6, 1), { p, d, eventId } = review(s, 'airout'), r2 = s.view.bases[2]!.id, r3 = s.view.bases[3]!.id;
  let next = reviewDestination(s, p, d, r2, 'home'); next = reviewDestination(s, p, next, r3, 'out');
  next = reviewMovement(s, p, next, r3, { outKind: 'appeal', outAt: 3 });
  assert.equal(fixedAppealNullification(p, next.action), true); assert.equal(timingKey(s, p, next.action), undefined);
  assert.equal(reviewError(s, p, next), null); assert.equal(reviewTiming(s, p, next, 1), next);
  const preview = reviewPreview(s, p, next, eventId)!; assert.equal(preview.crossed, 1); assert.equal(preview.credited, 0);
  assert.match(preview.summary, /preceding runner tag-up appeal nullifies following runs/);
  assert.equal(execute(s, next.action, eventId).view.score.us, 0);
});

test('answered third-out tag changed to fixed preceding appeal clears stale credit and physical observation, Save-ready at zero', () => {
  const s = bases(6, 1), { p, d, eventId } = review(s, 'airout'), r2 = s.view.bases[2]!.id, r3 = s.view.bases[3]!.id;
  let next = reviewDestination(s, p, d, r2, 'home'); next = reviewDestination(s, p, next, r3, 'out'); next = reviewTiming(s, p, next, 1);
  assert.deepEqual(next.action.thirdOut!.countedRunIds, [r2]); assert.deepEqual(next.action.observedBeforeThirdOutIds, [r2]);
  const originalMovements = next.action.movements;
  next = reviewMovement(s, p, next, r3, { outKind: 'appeal', outAt: 3 });
  assert.equal(fixedAppealNullification(p, next.action), true); assert.deepEqual(next.action.thirdOut!.countedRunIds, []);
  assert.equal(next.action.observedBeforeThirdOutIds, undefined); assert.equal(next.timingAcknowledgment, undefined);
  assert.deepEqual(next.action.movements.filter(m => m.runnerId !== r3), originalMovements.filter(m => m.runnerId !== r3));
  assert.equal(reviewError(s, p, next), null); assert.equal(reviewPreview(s, p, next, eventId)!.credited, 0);
  assert.equal(execute(s, next.action, eventId).view.score.us, 0);
});

test('both physical crossings before mixed retouch appeal are recorded honestly while only leading run is eligible', () => {
  const s = bases(7, 1), { p, d, eventId } = review(s, 'airout'), r1 = s.view.bases[1]!.id, r2 = s.view.bases[2]!.id, r3 = s.view.bases[3]!.id;
  let next = reviewDestination(s, p, d, r3, 'home'); next = reviewDestination(s, p, next, r1, 'home'); next = reviewDestination(s, p, next, r2, 'out');
  next = reviewMovement(s, p, next, r2, { outKind: 'appeal', outAt: 2 });
  assert.match(reviewError(s, p, next)!, /actual crossing timing/);
  next = reviewTiming(s, p, next, 2);
  assert.deepEqual(next.action.observedBeforeThirdOutIds, [r3, r1]); assert.deepEqual(next.action.thirdOut!.countedRunIds, [r3]);
  assert.equal(reviewError(s, p, next), null); assert.equal(reviewPreview(s, p, next, eventId)!.credited, 1);
  const saved = execute(s, next.action, eventId), imported = importBackup(backupJson(saved)); assert.ok(imported.ok);
  if (imported.ok) assert.deepEqual(imported.state.events.at(-1)!.action, next.action);
  for (const invalid of [[r1], [r3, r3], [r3, r1, r2], 'before']) {
    const bad = transition(s, { ...next.action, observedBeforeThirdOutIds: invalid as never, eventId, expectedVersion: s.version, at }); assert.equal(bad.ok, false);
  }
  const mismatch = transition(s, { ...next.action, observedBeforeThirdOutIds: [], eventId, expectedVersion: s.version, at }); assert.equal(mismatch.ok, false);
  const changed = reviewDestination(s, p, next, r1, 2); assert.equal(changed.action.observedBeforeThirdOutIds, undefined); assert.equal(changed.timingAcknowledgment, undefined);
});

test('accepted end-half failure retains original half snapshot, blocks next-half events and retries same end exactly once', async () => {
  let s = setup(); for (let n = 0; n < 3; n++) s = play(s, 'K'); const h = saveHarness(s), eventId = id();
  h.setPersist(async () => { throw Error('End half write failed'); });
  assert.equal(await h.controller.submit(h.context, { type: 'endHalf', reason: 'three-outs' }, eventId, s.version, at), false);
  assert.equal(h.controller.pending!.before.view.half, 'top'); assert.equal(h.current.view.half, 'bottom');
  assert.equal(h.controller.pending!.state, h.current); assert.equal(h.current.events.length, s.events.length + 1);
  assert.equal(await h.controller.submit(h.context, { type: 'quickScore', runs: 1 }, id(), h.current.version, at), false);
  assert.equal(h.attempts, 1); const accepted = h.current;
  h.setPersist(async () => true); assert.equal(await h.controller.retry(h.context), true);
  assert.equal(h.savedStates[0], h.savedStates[1]); assert.equal(h.current, accepted); assert.equal(h.current.events.length, s.events.length + 1);
});

function saveHarness(s: GameState) {
  let current = s, stale = false, busy = false, error = '', attempts = 0;
  const savedStates: GameState[] = [], lock = new OperationLock(), controller = new SaveController();
  let persist: (state: GameState) => Promise<boolean> = async () => true;
  const context = { lock, getCurrent: () => current, isStale: () => stale, accept: (state: GameState) => { current = state; },
    persist: async (state: GameState) => { attempts++; savedStates.push(state); return persist(state); }, error: (message: string) => { error = message; }, busy: (value: boolean) => { busy = value; } };
  return { controller, context, savedStates, get current() { return current; }, get stale() { return stale; }, get busy() { return busy; }, get attempts() { return attempts; }, get error() { return error; }, setPersist(fn: typeof persist) { persist = fn; }, setStale() { stale = true; }, replace(state: GameState) { current = state; } };
}

test('accept-before-persist failure retains original review/base snapshot, locks edits and cancels, and retry writes same event once', async () => {
  const s = bases(1), r = review(s, 'FC'), snapshot = structuredClone(r.d), h = saveHarness(s);
  h.setPersist(async () => { throw Error('Quota save failed'); });
  assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false);
  assert.equal(h.current.events.length, s.events.length + 1); assert.equal(h.controller.pending!.before, s); assert.equal(h.controller.pending!.state, h.current);
  assert.deepEqual(r.d, snapshot); assert.deepEqual(h.controller.pending!.before.view.bases, s.view.bases);
  assert.deepEqual(reviewControls({ busy: h.busy, accepted: !!h.controller.pending, stale: h.stale }), { canEdit: false, canCancel: false, canRetry: true, backupNeeded: true });
  assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false); assert.equal(h.attempts, 1);
  const accepted = h.current; h.setPersist(async () => true); assert.equal(await h.controller.retry(h.context), true);
  assert.equal(h.current, accepted); assert.equal(h.savedStates[0], h.savedStates[1]); assert.equal(h.current.events.length, s.events.length + 1); assert.equal(h.controller.pending, null);
  assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false); assert.equal(h.attempts, 2); assert.deepEqual(r.d, snapshot);
});

test('rapid second Save rejects while persistence is unresolved; successful first Save appends exactly once', async () => {
  const s = bases(4), r = review(s, 'SF'), h = saveHarness(s);
  let finish: (value: boolean) => void = () => {}; h.setPersist(() => new Promise<boolean>(resolve => { finish = resolve; }));
  const first = h.controller.submit(h.context, r.d.action, r.eventId, s.version, at); assert.equal(h.busy, true); assert.equal(h.context.lock.locked, true);
  assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false); assert.equal(h.attempts, 1);
  finish(true); assert.equal(await first, true); assert.equal(h.current.events.length, s.events.length + 1); assert.equal(h.busy, false); assert.equal(h.context.lock.locked, false);
});

test('rapid second Save also rejects when first durable write ultimately rejects', async () => {
  const s = bases(1), r = review(s, 'FC'), h = saveHarness(s); let reject: (reason: Error) => void = () => {};
  h.setPersist(() => new Promise<boolean>((_resolve, rejectPromise) => { reject = rejectPromise; }));
  const first = h.controller.submit(h.context, r.d.action, r.eventId, s.version, at);
  assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false); reject(Error('Transaction aborted')); assert.equal(await first, false);
  assert.equal(h.current.events.length, s.events.length + 1); assert.equal(h.attempts, 1); assert.ok(h.controller.pending); assert.equal(h.busy, false);
});

test('stale CAS failure blocks retry/new events/edit, retains backup; expectedVersion conflict never accepts event', async () => {
  const s = bases(1), r = review(s, 'FC'), h = saveHarness(s);
  h.setPersist(async () => { h.setStale(); throw new StaleStorageError(); });
  assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false);
  assert.equal(await h.controller.retry(h.context), false); assert.equal(h.attempts, 1); assert.ok(h.controller.pending);
  const controls = reviewControls({ busy: false, accepted: true, stale: true }); assert.equal(controls.canEdit, false); assert.equal(controls.canRetry, false); assert.equal(controls.backupNeeded, true);
  const backup = importBackup(backupJson(h.current)); assert.ok(backup.ok); if (backup.ok) assert.equal(backup.state.events.length, s.events.length + 1);
  const clean = saveHarness(s); assert.equal(await clean.controller.submit(clean.context, r.d.action, r.eventId, s.version - 1, at), false); assert.equal(clean.current, s); assert.equal(clean.attempts, 0); assert.equal(clean.controller.pending, null);
});

test('retry rejects a replaced in-memory state, no duplicate transition or overwrite; shared operation lock is respected', async () => {
  const s = bases(1), r = review(s, 'FC'), h = saveHarness(s), token = h.context.lock.acquire()!;
  assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false); assert.equal(h.context.lock.owns(token), true); h.context.lock.release(token);
  h.setPersist(async () => false); assert.equal(await h.controller.submit(h.context, r.d.action, r.eventId, s.version, at), false);
  h.replace(s); assert.equal(await h.controller.retry(h.context), false); assert.equal(h.attempts, 1); assert.match(h.error, /game changed/);
});
