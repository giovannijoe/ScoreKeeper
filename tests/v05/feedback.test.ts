// v0.5 acceptance tests: one test per item of Giovanni's v0.4 field feedback (2026-11-19).
import test from 'node:test';
import assert from 'node:assert/strict';
import { availableActions, proposePlay } from '../../src/domain/engine.ts';
import { fenceGate, fenceHeadroom } from '../../src/domain/fence.ts';
import { caughtOutOptions, createReview, reviewCaught, reviewCaughtOut, reviewDestination, reviewError, reviewPreview, reviewTiming } from '../../src/domain/review.ts';
import { ALL_OUTCOMES } from '../../src/domain/rules.ts';
import { statsCsv, STAT_FIELDS } from '../../src/domain/export.ts';
import { COED_PRESETS } from '../../src/domain/profiles.ts';
import { createGame } from '../../src/domain/engine.ts';
import { draftFor, endHalf, exec, finishOurHalf, game, makeConfig, nextId, opponentOuts, outs, play, quick, rejects, runnerOn, withBases } from './helpers.ts';
import type { GameState } from '../../src/domain/types.ts';

/** 1st and 3rd, then a caught ball: runner from 3rd tags and scores, runner from 1st retired as described. */
function caughtWithOut(s: GameState, choice: 'thrown-out' | 'doubled-off' | 'left-early', caught: 'fly' | 'line' | 'pop' = 'line', timing?: number) {
  const d = draftFor(s, 'airout', { caught });
  let x = reviewDestination(s, d.p, d.d, runnerOn(d.p, 3), 'home');
  x = reviewCaughtOut(s, d.p, x, runnerOn(d.p, 1), choice);
  if (timing !== undefined) x = reviewTiming(s, d.p, x, timing);
  return { ...d, x, error: reviewError(s, d.p, x) };
}

test('F1 sac fly: 1st & 3rd, line out, run scores, runner from 1st thrown out advancing → SF + RBI, no AB (also doubled off / left early)', () => {
  for (const choice of ['thrown-out', 'doubled-off', 'left-early'] as const) {
    const s = withBases(game(), 0b101), c = caughtWithOut(s, choice);
    assert.equal(c.error, null, `${choice}: ${c.error}`);
    assert.equal(reviewPreview(s, c.p, c.x, c.eventId)!.sacFly, true);
    const after = exec(s, c.x.action, c.eventId), st = after.view.stats[c.p.batterId];
    assert.deepEqual([st.PA, st.AB, st.SF, st.RBI, st.H], [1, 0, 1, 1, 0], choice);
    assert.equal(after.view.outs, 2); assert.equal(after.view.halfRuns, 1);
    const text = after.units[c.eventId].text;
    assert.match(text, /line out — sacrifice fly/);
    assert.match(text, choice === 'thrown-out' ? /thrown out advancing to 2B/ : choice === 'doubled-off' ? /doubled off at 1B/ : /left early — out on appeal at 1B/);
  }
});
test('F1 third-out timing: with one out the run counts only if it crossed before the runner was retired (time play); otherwise no SF and an AB', () => {
  const s = outs(withBases(game(), 0b101), 1);
  const before = caughtWithOut(s, 'thrown-out', 'fly', 1); assert.equal(before.error, null);
  const a = exec(s, before.x.action, before.eventId).view.stats[before.p.batterId]; assert.deepEqual([a.AB, a.SF, a.RBI], [0, 1, 1]);
  const after = caughtWithOut(s, 'doubled-off', 'fly', 0); assert.equal(after.error, null);
  const b = exec(s, after.x.action, after.eventId); assert.deepEqual([b.view.stats[after.p.batterId].AB, b.view.stats[after.p.batterId].SF, b.view.halfRuns], [1, 0, 0]);
  const unanswered = caughtWithOut(s, 'thrown-out', 'fly'); assert.match(unanswered.error!, /timing/i, 'timing must be answered for a third-out time play');
});
test('F1 infield catch and pop-ups are never sac flies; two-out catch ends the half with no runner choices', () => {
  const s = withBases(game(), 0b100), d = draftFor(s, 'airout', { caught: 'pop' });
  assert.equal(d.d.action.caughtBy, 'infield');
  const scored = reviewDestination(s, d.p, d.d, runnerOn(d.p, 3), 'home'), st = exec(s, scored.action, d.eventId).view.stats[d.p.batterId];
  assert.deepEqual([st.AB, st.SF, st.RBI], [1, 0, 1], 'infield catch: AB + RBI, not SF');
  const fly = draftFor(s, 'airout', { caught: 'fly' }), moved = reviewDestination(s, fly.p, fly.d, runnerOn(fly.p, 3), 'home');
  const inf = reviewCaught(s, fly.p, moved, { caughtBy: 'infield' }); assert.equal(reviewPreview(s, fly.p, inf, fly.eventId)!.sacFly, false);
  const two = outs(withBases(game(), 0b101), 2), t = proposePlay(two, 'airout', nextId(), { caught: 'line' });
  assert.equal(t.requiresConfirmation, false); assert.deepEqual(caughtOutOptions(two, t, createReview(two, t), runnerOn(t, 1)).every(o => !o.enabled), true);
});
test('F2/F8 fence HR limit is enforced for the opponent too: at 2–2 (MLS 2+1) the opponent may go to 3–2, never 4–2; each fence HR adds its runs', () => {
  let s = game({ profile: 'seed-mls', side: 'home' });
  // Opponent bats first (we are home). Get to 2–2 fence HRs.
  s = exec(s, { type: 'opponentFence', runs: 1 }); s = exec(s, { type: 'opponentFence', runs: 2 });
  assert.equal(s.view.halfRuns, 3, 'solo + 2-run = 3 runs tabulated');
  assert.equal(fenceGate(s.config, s.view, 'opponent').status, 'wait', 'opponent at 2 waits for us to reach 2');
  rejects(s, { type: 'opponentFence', runs: 1 }, /both teams must reach 2/);
  s = opponentOuts(s);
  s = play(s, 'HR'); s = play(s, 'HR'); assert.equal(fenceGate(s.config, s.view, 'us').status, 'match');
  s = play(s, 'HR'); assert.equal(fenceGate(s.config, s.view, 'us').enabled, false, 'we went +1 (3–2); the next would be +2');
  s = finishOurHalf(s);
  // Opponent 2, us 3: opponent may hit to 4 (one ahead)…
  assert.equal(fenceHeadroom(s.config, s.view, 'opponent'), 2);
  s = exec(s, { type: 'opponentFence', runs: 4 }); assert.equal(s.view.halfRuns, 4, 'grand slam = 4 runs');
  s = exec(s, { type: 'opponentFence', runs: 1 }); assert.equal(fenceGate(s.config, s.view, 'opponent').enabled, false);
  rejects(s, { type: 'opponentFence', runs: 1 }, /more than 1 ahead/);
  // Over-limit ball: an out (only when actually over the limit), or an umpire-allowed HR with a note.
  const out = exec(s, { type: 'opponentOut', reason: 'over-limit-hr' }); assert.equal(out.view.outs, 1); assert.equal(out.view.halfRuns, 5);
  rejects(s, { type: 'opponentFence', runs: 1, umpireOverride: '' }, /Umpire/);
  const allowed = exec(s, { type: 'opponentFence', runs: 1, umpireOverride: 'Umpire allowed after conference' }); assert.equal(allowed.view.halfRuns, 6);
  const early = game({ profile: 'seed-mls', side: 'home' }); rejects(early, { type: 'opponentOut', reason: 'over-limit-hr' }, /within the limit/);
});
test('F2 Quick Score cannot record more opponent fence HRs than the limit allows', () => {
  let s = game({ profile: 'seed-mls', side: 'home' });
  s = exec(s, { type: 'opponentMode', mode: 'quick' });
  assert.equal(fenceHeadroom(s.config, s.view, 'opponent'), 2);
  rejects(s, { type: 'quickScore', runs: 5, fenceHR: 3 }, /Over the fence-HR limit/);
  s = endHalf(exec(s, { type: 'quickScore', runs: 5, fenceHR: 2 })); assert.equal(s.view.score.opponent, 5);
});
test('F3 coed: one switch, M/F required on the card, three rulebook presets; taking first base = BB, 0 AB', () => {
  assert.equal(createGame({ ...makeConfig({ coed: true }), roster: makeConfig({ coed: true }).roster.map((p, i) => i === 3 ? { ...p, category: undefined } : p) }).ok, false, 'coed needs M or F for every player');
  const cats = ['M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F'] as const;
  for (const [preset, expect] of [['choose', true], ['must-bat', false], ['two-outs', false]] as const) {
    let s = game({ coed: true, categories: [...cats], gameplay: g => ({ ...g, coed: { ...g.coed, enabled: true, femaleOptionOuts: [...COED_PRESETS[preset].outs] } }) });
    const p = proposePlay(s, 'BB', nextId()); assert.equal(p.award, 2); assert.equal(p.requiresConfirmation, false, 'a walk never needs a confirm screen');
    s = play(s, 'BB'); assert.equal(s.view.bases[2]?.playerId, 'p0', 'the man takes second');
    assert.equal(!!s.view.entitlement, expect, preset);
    if (expect) {
      const w = proposePlay(s, 'BB', nextId(), { elected: true }); assert.equal(w.requiresConfirmation, false);
      s = play(s, 'BB', undefined, { elected: true }); const f = s.view.stats.p1;
      assert.deepEqual([f.PA, f.AB, f.BB, f.H], [1, 0, 1, 0]); assert.equal(s.view.activity.p1.electedBB, 1); assert.equal(s.view.bases[1]?.playerId, 'p1');
    }
  }
  let two = outs(game({ coed: true, categories: ['M', 'M', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F'], gameplay: g => ({ ...g, coed: { ...g.coed, enabled: true, femaleOptionOuts: [2] } }) }), 2);
  two = play(two, 'BB'); assert.equal(!!two.view.entitlement, true, 'USA Softball preset: option only with two out');
});
test('F4 stats sheet: doubles and triples recorded; LDP gone everywhere', () => {
  let s = game(); s = play(s, '2B'); s = play(s, '3B', (a, p) => ({ ...a, movements: a.movements.map(m => m.runnerId === runnerOn(p, 2) ? { ...m, to: 'home', advanceCause: 'batted-ball', rbi: true } : m), scoringOrder: [runnerOn(p, 2)] }));
  assert.equal(s.view.stats.p0['2B'], 1); assert.equal(s.view.stats.p1['3B'], 1); assert.equal(s.view.stats.p1.TB, 3);
  assert.ok(STAT_FIELDS.includes('2B') && STAT_FIELDS.includes('3B')); assert.ok(!(STAT_FIELDS as readonly string[]).includes('LDP'));
  assert.ok(!(ALL_OUTCOMES as readonly string[]).includes('LDP') && !(ALL_OUTCOMES as readonly string[]).includes('SF'), 'no LDP or SF buttons: both are derived from the play');
  const csv = statsCsv(s); assert.ok(csv.ok && /"2B","3B"/.test(csv.csv) && !/LDP/.test(csv.csv));
});
test('F6/F7 opponent half defaults to live tracking; Quick Score is one tap at the start only', () => {
  let s = game(); s = finishOurHalf(s);
  assert.equal(s.view.opponentMode, 'live'); assert.equal(s.view.outs, 0);
  s = exec(s, { type: 'opponentRun', amount: 2 }); rejects(s, { type: 'opponentMode', mode: 'quick' }, /start of an opponent half/);
  s = opponentOuts(s); assert.equal(s.view.score.opponent, 2);
  s = finishOurHalf(s); s = quick(s, 1, 0); assert.equal(s.view.score.opponent, 3);
});
test('F9 last inning can be called with no reason (one tap from the score header)', () => {
  let s = game(); s = exec(s, { type: 'declareFinal', inning: 1, scope: 'current', open: false });
  assert.equal(s.view.control.finalInning, 1); assert.match(s.units[s.events.at(-1)!.id].text, /Last inning called: inning 1 is the last\./);
  s = finishOurHalf(s); s = opponentOuts(s); assert.equal(s.view.status, 'complete');
});
test('availableActions never offers SF or LDP and keeps every v0.4 eligibility reason for the rest', () => {
  const s = withBases(game(), 0b001), values = availableActions(s).map(a => a.value);
  assert.deepEqual(values.filter(v => !['IFF', 'XFR'].includes(v)), ['1B', '2B', '3B', 'HR', 'HRI', 'BB', 'airout', 'groundout', 'K', 'GIDP', 'FC', 'ROE']);
});
test('Review fixes: Edit starts from the play as saved (no silent loss); undo + replacement replays identically', async () => {
  const { reviewFromSaved, reviewError: err } = await import('../../src/domain/review.ts');
  const { transition } = await import('../../src/domain/engine.ts');
  const s = outs(withBases(game(), 0b101), 1);
  const c = caughtWithOut(s, 'doubled-off', 'pop', 1);
  const saved = exec(s, reviewCaught(s, c.p, c.x, { caughtBy: 'outfield' }).action, c.eventId);
  assert.equal(saved.view.stats[c.p.batterId].SF, 1);
  const before = transition(saved, { type: 'undo', targetId: c.eventId, eventId: nextId(), expectedVersion: saved.version, at: '2026-11-20T00:00:00Z' });
  assert.ok(before.ok); if (!before.ok) return;
  const editId = nextId(), p = proposePlay(before.state, 'airout', editId, { caught: 'pop' });
  const savedAction = saved.events.find(e => e.id === c.eventId)!.action as import('../../src/domain/types.ts').PlayAction;
  const d = reviewFromSaved(before.state, p, savedAction, c.eventId, editId);
  assert.equal(err(before.state, p, d), null, 'the saved facts (outfield catch, run, doubled off, timing) are all still there');
  assert.equal(d.action.caughtBy, 'outfield'); assert.equal(d.action.movements.find(m => m.appealKind === 'doubled-off') !== undefined, true);
  const replaced = exec(before.state, d.action, editId);
  assert.deepEqual(replaced.view.stats, saved.view.stats); assert.deepEqual(replaced.view.score, saved.view.score);
});
test('Review fix: opponent +runs obey the winning-run rule in their walk-off half', () => {
  let s = game({ innings: 1 }); s = finishOurHalf(s); // 0–0, opponent (home) bats the bottom of the final inning
  s = exec(s, { type: 'opponentRun', amount: 3 });
  assert.equal(s.view.score.opponent, 1, 'only the winning run counts'); assert.equal(s.view.stopReason, 'walkoff'); assert.match(s.units[s.events.at(-1)!.id].text, /2 not counted: winning-run rule/);
});
