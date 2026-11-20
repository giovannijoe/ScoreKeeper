// v0.5 confirm-screen audit (docs/v0.5-confirm-audit.md): exhaustive checks over every base / out state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { needsConfirmation, proposePlay, transition } from '../../src/domain/engine.ts';
import { confirmationAction } from '../../src/domain/controller.ts';
import { createReview, reviewError, shouldReviewPlay } from '../../src/domain/review.ts';
import { AT, game, nextId, outs, withBases } from './helpers.ts';
import type { CaughtKind, GameState, Outcome } from '../../src/domain/types.ts';

const PLAYS: [Outcome, CaughtKind?][] = [['K'], ['BB'], ['HR'], ['HRI'], ['1B'], ['2B'], ['3B'], ['airout', 'fly'], ['airout', 'line'], ['airout', 'pop'], ['groundout'], ['GIDP'], ['FC'], ['IFF']];
function states(): { s: GameState; mask: number; out: number }[] {
  const list: { s: GameState; mask: number; out: number }[] = [];
  for (let mask = 0; mask < 8; mask++) for (let out = 0; out < 3; out++) list.push({ s: outs(withBases(game(), mask), out), mask, out });
  return list;
}

test('Never a confirm screen: K, BB, HR(F), HR(I) in every base/out state — and the auto-saved play is always valid', () => {
  for (const { s, mask, out } of states()) for (const o of ['K', 'BB', 'HR', 'HRI'] as Outcome[]) {
    const id = nextId(), p = proposePlay(s, o, id);
    assert.equal(shouldReviewPlay(p), false, `${o} bases ${mask} outs ${out}`);
    const r = transition(s, { ...confirmationAction(p), eventId: id, expectedVersion: s.version, at: AT });
    assert.ok(r.ok, `${o} bases ${mask} outs ${out}: ${!r.ok ? r.error.message : ''}`);
  }
});
test('Outs and hits ask only when a runner decision exists: bases empty or two out → saved at once (and valid)', () => {
  for (const { s, mask, out } of states()) for (const [o, caught] of PLAYS) {
    const id = nextId(); let p;
    try { p = proposePlay(s, o, id, caught ? { caught } : {}); } catch { continue; } // ineligible here (e.g. GIDP with nobody on)
    const expected = ['FC', 'IFF'].includes(o) ? true : ['K', 'BB', 'HR', 'HRI'].includes(o) ? false
      : o === 'airout' || o === 'groundout' ? mask !== 0 && out < 2 : o === 'GIDP' ? (mask & 0b110) !== 0 : mask !== 0;
    assert.equal(p.requiresConfirmation, expected, `${o}${caught ? `/${caught}` : ''} bases ${mask} outs ${out}`);
    assert.equal(needsConfirmation(s, o, caught ? { caught } : {}), expected);
    if (!p.requiresConfirmation) {
      const r = transition(s, { ...confirmationAction(p), eventId: id, expectedVersion: s.version, at: AT });
      assert.ok(r.ok, `${o} bases ${mask} outs ${out}: ${!r.ok ? r.error.message : ''}`);
    }
  }
});
test('When Review does open for hits, outs in play and ground DPs, the proposed default saves with one tap (no forced extra choices)', () => {
  for (const { s, mask, out } of states()) for (const [o, caught] of PLAYS) {
    if (['FC', 'IFF'].includes(o)) continue;
    let p; try { p = proposePlay(s, o, nextId(), caught ? { caught } : {}); } catch { continue; }
    if (!p.requiresConfirmation) continue;
    assert.equal(reviewError(s, p, createReview(s, p)), null, `${o}${caught ? `/${caught}` : ''} bases ${mask} outs ${out}`);
  }
});
test('Productive ground out default: forced runners move up with fewer than two out; a forced run scores with an RBI', () => {
  const s = withBases(game(), 0b111), id = nextId(), p = proposePlay(s, 'groundout', id);
  const r = transition(s, { ...createReview(s, p).action, eventId: id, expectedVersion: s.version, at: AT });
  assert.ok(r.ok); if (!r.ok) return;
  assert.equal(r.state.view.halfRuns, 1); assert.equal(r.state.view.stats[p.batterId].RBI, 1); assert.equal(r.state.view.outs, 1);
  assert.deepEqual(Object.keys(r.state.view.bases).sort(), ['2', '3']);
});
