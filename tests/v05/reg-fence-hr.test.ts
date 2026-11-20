import test from 'node:test';
import assert from 'node:assert/strict';
import { availableActions, proposePlay, rates, pendingFieldsFor } from '../../src/domain/engine.ts';
import { fenceGate, nextFenceEligibility } from '../../src/domain/fence.ts';
import { createReview, reviewError, reviewOverride, reviewRuling, reviewPreview } from '../../src/domain/review.ts';
import { statsCsv } from '../../src/domain/export.ts';
import { AT, draftFor, endHalf, exec, finishOurHalf, game, nextId, outs, play, quick, rejects, withBases } from './helpers.ts';
import type { GameState, Outcome } from '../../src/domain/types.ts';

const enabled = (s: GameState, o: Outcome) => availableActions(s).find(a => a.value === o)!;

test('A04 2+1 matching table: exact symmetric predicate results from design §4.1', () => {
  const rows: [number, number, string, string][] = [[0, 0, 'A', 'A'], [1, 0, 'A', 'A'], [2, 0, 'B', 'A'], [2, 1, 'B', 'A'], [1, 2, 'A', 'B'], [2, 2, 'A', 'A'], [3, 2, 'B', 'A'], [2, 3, 'A', 'B'], [3, 3, 'A', 'A'], [4, 3, 'B', 'A'], [3, 4, 'A', 'B'], [4, 4, 'A', 'A']];
  const allowed = (r: string) => r === 'ALLOWED_INITIAL' || r === 'ALLOWED_MATCH_PHASE' ? 'A' : 'B';
  for (const [own, opp, ownNext, oppNext] of rows) {
    assert.equal(allowed(nextFenceEligibility(own, opp, 2, 1)), ownNext, `own ${own}/${opp}`);
    assert.equal(allowed(nextFenceEligibility(opp, own, 2, 1)), oppNext, `opp ${own}/${opp}`);
  }
  assert.equal(nextFenceEligibility(2, 0, 2, 3), 'WAIT_FOR_BOTH_INITIAL_COUNTS', 'initial gate holds even when K > N');
  assert.equal(nextFenceEligibility(0, 0, 2, 3), 'ALLOWED_INITIAL'); assert.equal(nextFenceEligibility(1, 0, 2, 3), 'ALLOWED_INITIAL');
  assert.equal(nextFenceEligibility(null, 0, 2, 1), 'NEEDS_REVIEW'); assert.equal(nextFenceEligibility(0, null, 2, 1), 'NEEDS_REVIEW');
});
test('A04 MLS draft in the engine: two each, wait, then lead by one; HR(F) gray never blocks other actions', () => {
  let s = game({ profile: 'seed-mls' });
  s = play(s, 'HR'); s = play(s, 'HR');
  assert.equal(fenceGate(s.config, s.view).status, 'wait'); assert.equal(enabled(s, 'HR').enabled, false); assert.match(enabled(s, 'HR').reason, /both teams must reach 2/);
  for (const o of ['1B', 'HRI', 'BB', 'K', 'groundout'] as Outcome[]) assert.equal(enabled(s, o).enabled, true, o);
  rejects(s, { ...createReview(s, proposePlay(s, '1B', 'tmp')).action, outcome: 'HR' } as never, /both teams must reach 2|Impossible|fence/i);
  s = finishOurHalf(s); s = quick(s, 2, 2);
  assert.equal(fenceGate(s.config, s.view).status, 'match'); s = play(s, 'HR');
  assert.equal(fenceGate(s.config, s.view).status, 'blocked'); assert.match(fenceGate(s.config, s.view).reason, /4–2|more than 1 ahead/);
});
test('A03 no-fence SNL is N/A (not zero); HR(I) remains; fixed C blocks at C; unlimited never gates', () => {
  let s = game({ profile: 'seed-snl' });
  const g = fenceGate(s.config, s.view); assert.equal(g.status, 'na'); assert.doesNotMatch(g.short + g.reason, /0 allowed/); assert.match(g.reason, /HR\(I\)/);
  assert.equal(enabled(s, 'HR').enabled, false); assert.equal(enabled(s, 'HRI').enabled, true); assert.equal(enabled(s, 'XFR').enabled, false);
  assert.deepEqual(s.view.fence, []);
  s = finishOurHalf(s); s = exec(s, { type: 'opponentMode', mode: 'quick' }); /* v0.5: opponent halves start live */ rejects(s, { type: 'quickScore', runs: 1, fenceHR: 0 }, /No fence/); s = quick(s, 1, null);
  let f = game({ gameplay: g => ({ ...g, fence: { ...g.fence, mode: 'fixed', total: 2 } }) });
  f = play(f, 'HR'); f = play(f, 'HR'); assert.equal(enabled(f, 'HR').enabled, false); assert.match(enabled(f, 'HR').reason, /2 of 2/); assert.equal(enabled(f, '1B').enabled, true);
  let u = game(); for (let i = 0; i < 5; i++) u = play(u, 'HR'); assert.equal(enabled(u, 'HR').enabled, true); assert.equal(u.view.stats.p0.HR_F, 1);
});
test('A05 opponent Quick Score: known zero, unknown blocks only matching HR(F), reconciliation is append-only and undoable', () => {
  let s = game({ profile: 'seed-mls' }); s = finishOurHalf(s); s = exec(s, { type: 'opponentMode', mode: 'quick' }); // v0.5: opponent halves start live
  rejects(s, { type: 'quickScore', runs: 1, fenceHR: 2 }, /no greater than their runs/);
  s = quick(s, 3, null);
  assert.equal(fenceGate(s.config, s.view).status, 'review'); assert.equal(enabled(s, 'HR').enabled, false); assert.equal(enabled(s, '1B').enabled, true);
  const unit = Object.values(s.units).find(u => u.kind === 'quickScore')!; assert.match(unit.text, /NOT RECORDED/); assert.match(unit.text, /outs UNTRACKED/);
  rejects(s, { type: 'fenceReconcile', side: 'opponent', inning: 1, half: 'bottom', count: 4, note: 'umpire card' }, /0 to 3/);
  const reconciled = exec(s, { type: 'fenceReconcile', side: 'opponent', inning: 1, half: 'bottom', count: 1, note: 'umpire card' }, 'rec-1');
  assert.equal(fenceGate(reconciled.config, reconciled.view).status, 'initial');
  const undone = exec(reconciled, { type: 'undo', targetId: 'rec-1' });
  assert.equal(fenceGate(undone.config, undone.view).status, 'review');
  let z = game({ profile: 'seed-mls' }); z = finishOurHalf(z); z = exec(z, { type: 'opponentMode', mode: 'quick' }); z = exec(z, { type: 'quickScore', runs: 0, fenceHR: 0 });
  assert.equal(z.view.stopReason, 'quick-score-completed'); assert.equal(z.view.outs, null);
});
test('A06 (v0.5 replaces v0.4 “+Fence HR records no run”): a live opponent fence HR carries its runs in one event; undo restores both', () => {
  let s = game({ profile: 'seed-mls' }); s = finishOurHalf(s);
  assert.equal(s.view.opponentMode, 'live');
  rejects(s, { type: 'opponentFence' } as never, /Runs on the fence HR/);
  rejects(s, { type: 'opponentFence', runs: 5 }, /Runs on the fence HR/);
  s = exec(s, { type: 'opponentFence', runs: 3 }, 'ofh');
  assert.equal(s.view.score.opponent, 3); assert.equal(s.view.halfRuns, 3); assert.equal(s.view.fence.find(f => f.side === 'opponent')!.credited, 1);
  const undone = exec(s, { type: 'undo', targetId: 'ofh' }); assert.equal(undone.view.halfRuns, 0); assert.equal(undone.view.fence.find(f => f.side === 'opponent')!.credited, 0);
  for (let i = 0; i < 3; i++) s = exec(s, { type: 'opponentOut' }); s = endHalf(s);
  assert.equal(s.view.fence.find(f => f.side === 'opponent')!.credited, 1);
});
test('A07/A28 over-limit fence ruling: truthful outs, pending stats, explicit count effect, credit-only resolution and undo', () => {
  let s = game({ profile: 'seed-mls' }); s = withBases(s, 0b001); s = play(s, 'HR'); s = play(s, 'HR');
  const d = draftFor(s, 'XFR'); assert.match(d.error!, /umpire’s decision/);
  let draft = reviewRuling(s, d.p, d.d, { note: 'Over limit: batter out, runner returns' }); assert.match(reviewError(s, d.p, draft)!, /count effect/);
  draft = reviewRuling(s, d.p, draft, { countEffect: 'unresolved' }); assert.equal(reviewError(s, d.p, draft), null);
  const preview = reviewPreview(s, d.p, draft, d.eventId)!; assert.equal(preview.outs, 1); assert.equal(preview.pendingStats, true);
  s = exec(s, draft.action, d.eventId);
  const batter = s.events.at(-1)!.action.type === 'play' ? (s.events.at(-1)!.action as { batterId: string }).batterId : '';
  assert.equal(s.view.stats[batter].PA, 1); assert.equal(s.view.stats[batter].AB, 0); assert.equal(s.view.stats[batter].H, 0);
  assert.deepEqual(s.view.pending.map(p => [...p.fields]), [['AB', 'H', 'TB']]);
  assert.equal(fenceGate(s.config, s.view).status, 'review', 'unresolved count is unknown, not zero');
  assert.deepEqual(rates(s.view.stats[batter], pendingFieldsFor(s.view, batter)), { AVG: null, OBP: null, SLG: null, OPS: null });
  const strict = statsCsv(s, 'strict'); assert.equal(strict.ok, false);
  const provisional = statsCsv(s, 'provisional'); assert.ok(provisional.ok && provisional.csv.includes('PROVISIONAL — INCOMPLETE') && provisional.csv.includes('PENDING AB/H/TB'));
  rejects(s, { type: 'statResolve', targetId: d.eventId, playerId: batter, values: { AB: 1, H: 0 }, basis: 'league office' }, /exactly the pending fields/);
  rejects(s, { type: 'statResolve', targetId: d.eventId, playerId: batter, values: { AB: 1, H: 0, TB: 2 }, basis: 'league office' }, /TB must be 0/);
  const resolved = exec(s, { type: 'statResolve', targetId: d.eventId, playerId: batter, values: { AB: 1, H: 0, TB: 0 }, basis: 'league office: counts as an out' }, 'res');
  assert.equal(resolved.view.stats[batter].AB, 1); assert.equal(resolved.view.pending.length, 0); assert.deepEqual(resolved.view.bases, s.view.bases); assert.equal(resolved.view.outs, s.view.outs); assert.equal(resolved.view.cursor, s.view.cursor);
  assert.equal(fenceGate(resolved.config, resolved.view).status, 'review', 'credit resolution does not resolve HR allowance knowledge');
  assert.equal(statsCsv(resolved, 'strict').ok, true);
  const back = exec(resolved, { type: 'undo', targetId: 'res' }); assert.equal(back.view.pending.length, 1);
});
test('A07 umpire-confirmed legal fence HR when the budget cannot adjudicate; never for no-fence', () => {
  let s = game({ profile: 'seed-match-equal' });
  assert.equal(enabled(s, 'HR').enabled, false); assert.match(enabled(s, 'HR').reason, /not defined/);
  const eventId = nextId(), p = proposePlay(s, 'HR', eventId, { umpireOverride: true }); let d = createReview(s, p);
  assert.match(reviewError(s, p, d)!, /umpire’s confirmation/);
  d = reviewOverride(s, p, d, 'Plate umpire ruled the ball legal'); assert.equal(reviewError(s, p, d), null);
  s = exec(s, d.action, eventId); assert.equal(s.view.stats.p0.HR_F, 1); assert.match(s.units[eventId].text, /umpire-confirmed/);
  const snl = game({ profile: 'seed-snl' }); assert.throws(() => proposePlay(snl, 'HR', 'x', { umpireOverride: true }), /No fence/);
});
test('A08 HR(I): live review, earned four bases, no fence budget; walk-off and cap fixtures', () => {
  let s = game({ profile: 'seed-mls' }); s = withBases(s, 0b011);
  const d = draftFor(s, 'HRI'); assert.equal(d.error, null, 'v0.5: runners scoring on HR(I) are pre-marked “on the hit”'); assert.equal(d.p.requiresConfirmation, false, 'v0.5: HR(I) saves without Review');
  s = play(s, 'HRI'); const id = s.events.at(-1)!.id;
  assert.equal(s.view.stats.p2.HR_I, 1); assert.equal(s.view.stats.p2.TB, 4); assert.equal(s.view.stats.p2.RBI, 3); assert.equal(s.view.fence[0].allowance, 0);
  assert.match(s.units[id].text, /inside-the-park HR/);
  // Walk-off fixture: tied 10–10, final bottom, runners 1B+3B, batter physically crosses.
  let w = game({ side: 'home', innings: 1 }); w = exec(w, { type: 'opponentMode', mode: 'quick' }); w = exec(w, { type: 'quickScore', runs: 10, fenceHR: 0 }); w = endHalf(w);
  for (let i = 0; i < 10; i++) w = play(w, 'HR'); // 10–10
  w = withBases(w, 0b101); assert.deepEqual(w.view.score, { us: 10, opponent: 10 });
  const hri = play(w, 'HRI'); assert.deepEqual(hri.view.score, { us: 11, opponent: 10 }); const batter = (hri.events.at(-1)!.action as { batterId: string }).batterId;
  const delta = (a: GameState, k: 'TB' | 'H' | 'HR_I' | 'HR_F') => a.view.stats[batter][k] - w.view.stats[batter][k];
  assert.equal(delta(hri, 'TB'), 1, 'winning runner from 3B needed one base: credited single'); assert.equal(delta(hri, 'HR_I'), 0); assert.equal(delta(hri, 'H'), 1);
  const single = play(w, '1B', a => ({ ...a, movements: a.movements.map(m => m) })); assert.deepEqual(single.view.score, { us: 11, opponent: 10 });
  const fence = play(w, 'HR'); assert.deepEqual(fence.view.score, { us: 13, opponent: 10 }); assert.equal(delta(fence, 'HR_F'), 1); assert.equal(delta(fence, 'TB'), 4);
  // Half-cap fixture: cap 7, six counted, four legal HR(F) crossings.
  const capGame = (capException: boolean) => { let c = game({ runCap: 7, gameplay: g => ({ ...g, fence: { ...g.fence, capException } }) }); for (let i = 0; i < 6; i++) c = play(c, 'HR'); c = withBases(c, 0b111); return play(c, 'HR'); };
  assert.equal(capGame(false).view.halfRuns, 7); assert.equal(capGame(true).view.halfRuns, 10);
});
test('A08 single plus error scoring stays a single; HR(I) cannot be four-base error fiction', () => {
  let s = game(); s = play(s, '1B', a => ({ ...a, movements: a.movements.map(m => ({ ...m, to: 'home', advanceCause: 'error', rbi: false })), scoringOrder: a.movements.map(m => m.runnerId) }));
  assert.equal(s.view.stats.p0.H, 1); assert.equal(s.view.stats.p0.TB, 1); assert.equal(s.view.stats.p0.HR_I, 0); assert.equal(s.view.score.us, 1);
  const t = game(); const p = proposePlay(t, 'HRI', 'hri-x'); const d = createReview(t, p);
  rejects(t, { ...d.action, movements: d.action.movements.map(m => ({ ...m, advanceCause: 'error' as const })) }, /not an earned HR\(I\)|not a supported cause/, 'hri-x');
  void AT; void outs;
});
