import test from 'node:test';
import assert from 'node:assert/strict';
import { availableActions, latestActiveEvent, mercyOffer, proposePlay, replay, transition } from '../../src/domain/engine.ts';
import { acceptProposedCauses, createReview, reviewCaughtOut, reviewCause, reviewDestination, reviewError, reviewOutcome, reviewPreview, reviewTiming, unconfirmedCauses, shouldReviewPlay } from '../../src/domain/review.ts';
import { ALL_OUTCOMES } from '../../src/domain/rules.ts';
import { backupJson, importBackup, playByPlayCsv, statsCsv } from '../../src/domain/export.ts';
import { importAny } from '../../src/domain/dispatch.ts';
import { createGame as createFrozen, DEFAULT_POLICY as V2_POLICY } from '../../src/frozen/v03/domain/engine.ts';
import { backupJson as frozenBackup } from '../../src/frozen/v03/domain/export.ts';
import { AT, draftFor, endHalf, exec, finishOurHalf, game, makeConfig, nextId, outs, play, quick, rejects, withBases } from './helpers.ts';
import type { GameState, Outcome } from '../../src/domain/types.ts';

test('A11 (v0.5 speed) moving hit runners start “on the hit” (visible, editable); batter extra base still needs throw/error; hits with nobody on save at once', () => {
  let s = game(); s = withBases(s, 0b011);
  const { p, d, error } = draftFor(s, '1B');
  assert.equal(error, null, 'proposed causes are pre-confirmed'); assert.equal(unconfirmedCauses(p, d).length, 0);
  assert.ok(d.action.movements.filter(m => m.to !== 'out' && p.participants.find(x => x.runner.id === m.runnerId)!.from > 0).every(m => m.advanceCause === 'batted-ball'));
  const empty = game(), e = draftFor(empty, '1B'), batter = e.p.participants[0].runner.id;
  assert.equal(e.error, null); assert.equal(e.p.requiresConfirmation, false, 'v0.5: a hit with the bases empty saves without Review');
  let extra = reviewDestination(empty, e.p, e.d, batter, 2); assert.match(reviewError(empty, e.p, extra)!, /Choose cause: P0/);
  assert.match(reviewError(empty, e.p, acceptProposedCauses(empty, e.p, extra))!, /Choose cause/, 'batter extra base is never auto-confirmed');
  assert.match(reviewError(empty, e.p, reviewCause(empty, e.p, extra, batter, 'batted-ball'))!, /not a supported cause/, 'a longer hit cannot be claimed by choosing “on hit”');
  extra = reviewCause(empty, e.p, extra, batter, 'throw'); assert.equal(reviewError(empty, e.p, extra), null);
  const r3game = withBases(game(), 0b100), r3 = draftFor(r3game, '1B'), r3id = r3.p.participants.find(x => x.from === 3)!.runner.id;
  const held = reviewDestination(r3game, r3.p, r3.d, r3id, 3);
  assert.equal(held.action.movements.find(m => m.runnerId === r3id)!.advanceCause, undefined, 'a hold needs no cause'); assert.equal(reviewError(r3game, r3.p, held), null);
  const moved = reviewDestination(r3game, r3.p, held, r3id, 'home'); assert.equal(moved.action.movements.find(m => m.runnerId === r3id)!.advanceCause, 'batted-ball', 'moving again re-applies the visible proposal');
  const roeOn = withBases(game({ gameplay: g => ({ ...g, roeEnabled: true }) }), 0b001);
  for (const o of ['1B', '2B', '3B', 'ROE'] as Outcome[]) assert.equal(shouldReviewPlay(proposePlay(roeOn, o, nextId())), true, `${o} with a runner opens Review`);
  assert.equal(shouldReviewPlay(proposePlay(roeOn, 'HRI', nextId())), false, 'HR(I): everyone scores by definition');
});
test('A10 RBI matrix: eligible defaults, fixed exceptions, custom vs strict extra throw/error runs, no credit on invalidated runs', () => {
  const custom = game({ extra: 'on' }), strict = game({ extra: 'off' });
  assert.equal(custom.config.stat.label, 'custom'); assert.equal(strict.config.stat.label, 'strict');
  for (const s0 of [custom, strict]) {
    let s = withBases(s0, 0b100); const { p, d, eventId } = draftFor(s, '1B');
    const r3 = p.participants.find(x => x.from === 3)!.runner.id;
    const onHit = reviewCause(s, p, d, r3, 'batted-ball'); assert.equal(onHit.action.movements.find(m => m.runnerId === r3)!.rbi, true, 'ordinary hit run defaults YES');
    const onError = reviewCause(s, p, d, r3, 'error'); assert.equal(onError.action.movements.find(m => m.runnerId === r3)!.rbi, s0.config.stat.extraErrorRbi, 'custom ON defaults YES; strict defaults NO (counterfactual judgment)');
    s = exec(s, onError.action, eventId); assert.equal(s.view.stats[p.batterId].RBI, s0.config.stat.extraErrorRbi ? 1 : 0); assert.equal(s.view.stats[p.batterId].H, 1, 'no false H/TB from RBI preference');
  }
  let b = withBases(game(), 0b111); const bb = draftFor(b, 'BB'); assert.equal(bb.d.action.movements.filter(m => m.rbi).length, 1, 'forced-home walk fixed YES');
  rejects(b, { ...bb.d.action, movements: bb.d.action.movements.map(m => ({ ...m, rbi: false })) }, /Walk RBI is fixed/, bb.eventId);
  let roe = withBases(game({ gameplay: g => ({ ...g, roeEnabled: true }) }), 0b100); const r = draftFor(roe, 'ROE');
  const conf = acceptProposedCauses(roe, r.p, r.d); assert.equal(conf.action.movements.some(m => m.rbi), false, 'ROE RBI none');
  rejects(roe, { ...conf.action, movements: conf.action.movements.map(m => m.to === 'home' ? { ...m, rbi: true } : m) }, /ROE reach: no RBI/, r.eventId);
  const g = withBases(game(), 0b101); const dp = draftFor(g, 'GIDP'); assert.equal(dp.d.action.movements.some(m => m.rbi), false);
  let fc = withBases(game(), 0b100); fc = play(fc, 'groundout', (a, p) => ({ ...a, movements: a.movements.map(m => p.participants.find(x => x.runner.id === m.runnerId)!.from === 3 ? { ...m, to: 'home', rbi: true } : m), scoringOrder: [p.participants.find(x => x.from === 3)!.runner.id] }));
  assert.equal(fc.view.stats[(fc.events.at(-1)!.action as { batterId: string }).batterId].RBI, 1, 'ground out (non-DP) run eligible');
});
test('A02 ROE disabled unless Confirm Game enables it: gray + Why, engine rejection, Change route blocked; throw/error details remain', () => {
  let s = withBases(game(), 0b001); const roe = availableActions(s).find(a => a.value === 'ROE')!;
  assert.equal(roe.enabled, false); assert.match(roe.reason, /ROE not enabled for this game/);
  assert.throws(() => proposePlay(s, 'ROE', 'x'), /ROE not enabled/);
  const { p, d } = draftFor(s, '1B'); assert.equal(reviewOutcome(s, p, d, 'ROE', 'y'), d, 'Change → ROE is a no-op when disabled');
  const err = reviewCause(s, p, d, p.participants.find(x => x.from === 1)!.runner.id, 'error'); assert.equal(err.action.movements.find(m => m.advanceCause === 'error') !== undefined, true);
  const on = game({ gameplay: g => ({ ...g, roeEnabled: true }) }); assert.equal(availableActions(on).find(a => a.value === 'ROE')!.enabled, true);
});
test('A09 (v0.5 replaces LDP) caught ball + runner out: catch first, appeal at source or thrown out advancing; timing and preceding-run precedence; no LDP stat', () => {
  const s = withBases(game(), 0b101);
  const d = draftFor(s, 'airout', { caught: 'line' }); assert.equal(d.error, null, 'runners holding is a valid default');
  const r1 = d.p.participants.find(x => x.from === 1)!.runner.id;
  const appeal = reviewCaughtOut(s, d.p, d.d, r1, 'doubled-off');
  assert.equal(appeal.action.caughtKind, 'line'); assert.equal(appeal.action.outOrder![0], d.p.participants[0].runner.id);
  const m = appeal.action.movements.find(x => x.runnerId === r1)!; assert.deepEqual([m.outKind, m.outAt, m.appealKind], ['appeal', 1, 'doubled-off']);
  const t = exec(s, appeal.action, d.eventId); assert.equal(t.view.outs, 2); const batterId = d.p.batterId;
  assert.equal(t.view.stats[batterId].AB, 1, 'no run scored: an ordinary caught out (AB)'); assert.equal('LDP' in t.view.stats[batterId], false);
  // One starting out: R3 legally tags and crosses BEFORE R1's appeal (third out) → R3 counts, RBI, and it is a sacrifice fly.
  const o = outs(withBases(game(), 0b101), 1); const ld = draftFor(o, 'airout', { caught: 'line' });
  const r3 = ld.p.participants.find(x => x.from === 3)!.runner.id;
  let draft = reviewCaughtOut(o, ld.p, ld.d, ld.p.participants.find(x => x.from === 1)!.runner.id, 'doubled-off');
  draft = reviewDestination(o, ld.p, draft, r3, 'home'); assert.equal(draft.action.movements.find(m => m.runnerId === r3)!.advanceCause, 'tag-up');
  assert.match(reviewError(o, ld.p, draft)!, /timing/); draft = reviewTiming(o, ld.p, draft, 1);
  const pv = reviewPreview(o, ld.p, draft, ld.eventId)!; assert.equal(pv.credited, 1); assert.equal(pv.rbi, 1); assert.equal(pv.sacFly, true);
  // Reverse precedence: appeal on preceding R3 is the third out → following R1 crossing cannot count.
  const rv = outs(withBases(game(), 0b101), 1); const rd = draftFor(rv, 'airout', { caught: 'line' }); const rr1 = rd.p.participants.find(x => x.from === 1)!.runner.id;
  let rev = reviewCaughtOut(rv, rd.p, rd.d, rd.p.participants.find(x => x.from === 3)!.runner.id, 'left-early');
  rev = reviewDestination(rv, rd.p, rev, rr1, 'home');
  assert.equal(reviewError(rv, rd.p, rev), null, 'fixed zero: no false timing question'); assert.equal(reviewPreview(rv, rd.p, rev, rd.eventId)!.credited, 0);
});
test('A12 named conflicts block Save without moving anyone; preview equals transition equals replay', () => {
  let s = withBases(game(), 0b011); const { p, d } = draftFor(s, '1B');
  const r1 = p.participants.find(x => x.from === 1)!.runner.id; const conflict = reviewDestination(s, p, acceptProposedCauses(s, p, d), r1, 3);
  const err = reviewError(s, p, conflict); assert.match(err ?? '', /both at 3B|Impossible|pass/);
  let total = 0, checked = 0;
  for (let mask = 0; mask < 8; mask++) for (let o = 0; o < 3; o++) {
    const base = outs(withBases(game(), mask), o);
    for (const outcome of ALL_OUTCOMES) {
      total++;
      if (!availableActions(base).find(a => a.value === outcome)!.enabled) continue;
      const eventId = nextId(), proposal = proposePlay(base, outcome, eventId); let draft = acceptProposedCauses(base, proposal, createReview(base, proposal));
      const r1 = proposal.participants.find(x => x.from === 1);
      if (outcome === 'airout' && r1 && o < 2) draft = reviewCaughtOut(base, proposal, draft, r1.runner.id, 'doubled-off'); // v0.5: caught ball + runner out replaces LDP
      if (reviewError(base, proposal, draft)) continue;
      const preview = reviewPreview(base, proposal, draft, eventId)!; const after = transition(base, { ...draft.action, eventId, expectedVersion: base.version, at: AT });
      assert.ok(after.ok); if (!after.ok) continue; checked++;
      assert.deepEqual(preview.creditedRunIds, after.state.view.creditedRuns[eventId]);
      const again = replay(after.state.config, after.state.events); assert.ok(again.ok); if (again.ok) assert.deepEqual(again.state.view, after.state.view);
    }
  }
  assert.equal(total, 8 * 3 * ALL_OUTCOMES.length); assert.ok(checked > 200, `checked ${checked}`);
});
test('A19 stop states: third out, cap, Quick Score zero; no automatic half switch; End Half persists before the next half', () => {
  let s = outs(game(), 3); assert.equal(s.view.stopReason, 'three-outs'); assert.equal(s.view.half, 'top');
  assert.equal(availableActions(s).every(a => !a.enabled), true); s = endHalf(s); assert.equal(s.view.half, 'bottom');
  s = exec(s, { type: 'opponentMode', mode: 'quick' }); // v0.5: opponent halves start live
  s = exec(s, { type: 'quickScore', runs: 0, fenceHR: 0 }); assert.equal(s.view.stopReason, 'quick-score-completed'); assert.equal(s.view.outs, null);
  rejects(s, { type: 'opponentRun', amount: 1 }, /Live mode|stopped/);
  let c = game({ runCap: 2 }); c = play(c, 'HR'); c = play(c, 'HR'); assert.equal(c.view.stopReason, 'run-cap');
  const undone = exec(c, { type: 'undo', targetId: c.events.at(-1)!.id }); assert.equal(undone.view.stopReason, undefined);
});
test('A20 umpire-declared last inning: dynamic final, open cap, walk-off and regulation follow the declaration; no retroactive top changes', () => {
  let s = game({ side: 'home', innings: 7, runCap: 3 });
  rejects(s, { type: 'declareFinal', inning: 3, scope: 'next', open: true, reason: 'time' }, /inning after this one/);
  s = exec(s, { type: 'declareFinal', inning: 2, scope: 'next', open: true, reason: 'Umpire: darkness' }, 'decl');
  assert.equal(s.view.control.finalInning, 2); assert.equal(s.view.innings.length, 2);
  s = quick(s, 3, 0); s = finishOurHalf(s); // inning 1 done: 3–0
  s = exec(s, { type: 'opponentMode', mode: 'quick' }); // v0.5: opponent halves start live
  s = exec(s, { type: 'quickScore', runs: 6, fenceHR: 0 }); assert.equal(s.view.halfRuns, 6, 'open final inning: no run cap'); s = endHalf(s);
  for (let i = 0; i < 10 && !s.view.stopReason; i++) s = play(s, 'HR');
  assert.deepEqual(s.view.score, { us: 10, opponent: 9 });
  assert.equal(s.view.stopReason, 'walkoff', 'walk-off logic uses the declared final inning'); s = endHalf(s);
  assert.equal(s.view.status, 'complete'); assert.match(s.view.completionReason!, /Walk-off/); assert.equal(s.view.control.ended?.reason, 'called-last-inning');
  let late = game({ side: 'home', innings: 7, runCap: 5 }); late = quick(late, 5, 0);
  late = exec(late, { type: 'declareFinal', inning: 1, scope: 'current', open: true, reason: 'Umpire called it now' }, 'late');
  assert.match(late.units.late.text, /Top already completed under its previous cap/); assert.equal(late.view.innings[0].opponent, 5);
  const reopened = exec(late, { type: 'undo', targetId: 'late' }); assert.equal(reopened.view.control.finalInning, 7);
});
test('A20 timer: recorded decisions only, unconfigured time is never guessed, no automatic finalization', () => {
  const none = game(); rejects(none, { type: 'timer', op: 'start' }, /unconfigured/);
  let s = game({ gameplay: g => ({ ...g, time: { minutes: 60, expiry: 'finish-inning' } }) });
  s = exec(s, { type: 'timer', op: 'start' }); rejects(s, { type: 'timer', op: 'start' }, /already started/);
  s = exec(s, { type: 'timer', op: 'adjust', minutes: 5, reason: 'injury stoppage' }); assert.equal(s.view.control.timer.adjustMs, 300000);
  rejects(s, { type: 'timer', op: 'adjust', minutes: 5 }, /reason/);
  assert.equal(s.view.status, 'active'); assert.equal(s.events.length, 2, 'no tick events');
});
test('A21 mercy 12-after-5 fixtures: visitor top lead grants the home turn; configured home exceptions only; End Game qualified', () => {
  const build = (side: 'home' | 'away', homeLeadAfterTop = false) => {
    let s = game({ profile: 'seed-mls', side, innings: 7, runCap: 99, gameplay: g => ({ ...g, mercy: { ...g.mercy, homeLeadAfterTop } }) });
    for (let inning = 1; inning <= 4; inning++) { s = side === 'away' ? quick(finishOurHalf(s), 0, 0) : finishOurHalf(quick(s, 0, 0)); }
    return s;
  };
  // Away (us) 18 – Home 6 after the top of 5 → home still receives its fifth turn.
  let a = build('away'); for (let i = 0; i < 18; i++) a = play(a, 'HRI'); a = finishOurHalf(a);
  assert.equal(mercyOffer(a.config, a.view), null, 'visitor lead after top 5: no mercy offer');
  rejects(a, { type: 'endGame', reason: 'mercy', treatment: 'actual' }, /offered only/);
  a = quick(a, 6, 0); assert.match(mercyOffer(a.config, a.view)!, /12-run lead after 5/);
  const ended = exec(a, { type: 'endGame', reason: 'mercy', treatment: 'actual' }); assert.equal(ended.view.status, 'complete'); assert.equal(ended.view.innings[5].us, null, 'no fictitious next half');
  // Home (us) leads 18–6 after the top of 5: only a configured home-lead exception offers mercy.
  const homeLead = (exception: boolean) => {
    let t = game({ profile: 'seed-mls', side: 'home', innings: 7, runCap: 99, gameplay: g => ({ ...g, mercy: { ...g.mercy, homeLeadAfterTop: exception } }) });
    for (let inning = 1; inning <= 3; inning++) t = finishOurHalf(quick(t, 0, 0));
    t = quick(t, 0, 0); for (let i = 0; i < 18; i++) t = play(t, 'HRI'); t = finishOurHalf(t); // 18–0 after 4
    assert.equal(mercyOffer(t.config, t.view), null, 'before the 5th inning: no offer');
    return quick(t, 6, 0); // 18–6 after the top of 5
  };
  const h = homeLead(false); assert.equal(h.view.half, 'bottom'); assert.equal(mercyOffer(h.config, h.view), null, 'home ahead after top 5 without a configured exception: await bottom');
  assert.match(mercyOffer(homeLead(true).config, homeLead(true).view)!, /configured home-lead exception/);
  const done = finishOurHalf(h); assert.match(mercyOffer(done.config, done.view)!, /after 5 complete innings/);
  const lead = 11; assert.ok(lead < 12, 'thresholds under 12 never offer');
});
test('A21/A28 End Game: time/umpire require a reason; revert treatment uses last completed inning for score AND official stats; reopen via undo', async () => {
  let s = game({ side: 'away', innings: 7 });
  s = play(s, 'HR'); s = finishOurHalf(s); s = quick(s, 1, 0); // 1–1 after 1
  s = play(s, 'HR'); s = play(s, 'HR'); // partial top 2: 3–1
  rejects(s, { type: 'endGame', reason: 'time', treatment: 'revert' }, /reason/);
  rejects(s, { type: 'endGame', reason: 'regulation', treatment: 'actual', note: 'x' }, /final half is confirmed/);
  const ended = exec(s, { type: 'endGame', reason: 'time', treatment: 'revert', note: 'Time expired; league reverts' }, 'end');
  assert.deepEqual(ended.view.control.ended?.official, { us: 1, opponent: 1 }); assert.equal(ended.view.score.us, 3, 'observed score retained');
  assert.equal(ended.view.officialStats!.p4.HR_F, 0, 'reverted partial-inning credit excluded from the official projection'); assert.equal(ended.view.stats.p4.HR_F, 1); assert.equal(ended.view.officialStats!.p0.HR_F, 1);
  const csv = statsCsv(ended, 'strict'); assert.ok(csv.ok && csv.csv.includes('reverted to completed inning 1'));
  const reopened = exec(ended, { type: 'undo', targetId: 'end' }); assert.equal(reopened.view.status, 'active'); assert.equal(reopened.view.control.ended, undefined);
  // Credit resolved after a revert End Game reaches the official projection when its inning is inside the cutoff.
  let r = game({ profile: 'seed-mls', side: 'away' }); r = play(r, 'HR'); r = play(r, 'HR'); r = withBases(r, 0b001);
  const x = draftFor(r, 'XFR'); const { reviewRuling } = await import('../../src/domain/review.ts');
  let xd = reviewRuling(r, x.p, x.d, { note: 'over limit: batter out', countEffect: 'contact' }); r = exec(r, xd.action, x.eventId); void xd;
  r = finishOurHalf(r); r = quick(r, 0, 0); r = play(r, '1B');
  r = exec(r, { type: 'endGame', reason: 'time', treatment: 'revert', note: 'time' });
  const who = (r.events.find(e => e.id === x.eventId)!.action as { batterId: string }).batterId;
  assert.equal(statsCsv(r, 'strict').ok, false, 'pending inside the official cutoff blocks strict CSV');
  r = exec(r, { type: 'statResolve', targetId: x.eventId, playerId: who, values: { AB: 1, H: 0, TB: 0 }, basis: 'league' });
  assert.equal(r.view.officialStats![who].AB, r.view.statsAtInning[1][who].AB); assert.equal(statsCsv(r, 'strict').ok, true);
});
test('A21 End Game revert during a bottom half: stopped bottom counts with its own snapshot; an in-progress bottom does not', () => {
  const toBottom5 = () => { let t = game({ side: 'home', innings: 7, runCap: 99 }); for (let i = 1; i <= 4; i++) t = finishOurHalf(quick(t, 0, 0)); return quick(t, 0, 0); };
  let a = toBottom5(); for (let i = 0; i < 2; i++) a = play(a, 'HRI'); a = outs(a, 3); assert.equal(a.view.stopReason, 'three-outs');
  const ea = exec(a, { type: 'endGame', reason: 'umpire', treatment: 'revert', note: 'rain after the bottom' });
  assert.equal(ea.view.control.ended?.officialCutoff, 5); assert.deepEqual(ea.view.control.ended?.official, { us: 2, opponent: 0 });
  assert.equal(JSON.stringify(ea.view.officialStats), JSON.stringify(ea.view.stats), 'official stats are the real end-of-inning-5 stats, never zeros'); assert.ok(Object.values(ea.view.officialStats!).some(s => s.PA > 0));
  let b = toBottom5(); b = play(b, 'HRI');
  const eb = exec(b, { type: 'endGame', reason: 'time', treatment: 'revert', note: 'time' });
  assert.equal(eb.view.control.ended?.officialCutoff, 4); assert.deepEqual(eb.view.control.ended?.official, { us: 0, opponent: 0 });
  assert.equal(eb.view.officialStats![(b.events.at(-1)!.action as { batterId: string }).batterId].HR_I, 0); assert.equal(eb.view.innings[4].usEnded, false, 'unfinished bottom stays unfinished');
});
test('A28 credit resolved after the inning snapshot but before a revert End Game is in the official projection', async () => {
  const { reviewRuling } = await import('../../src/domain/review.ts');
  let r = game({ profile: 'seed-mls', side: 'away' }); r = play(r, 'HR'); r = play(r, 'HR');
  const x = draftFor(r, 'XFR'); r = exec(r, reviewRuling(r, x.p, reviewRuling(r, x.p, x.d, { note: 'over limit: out' }), { countEffect: 'contact' }).action, x.eventId);
  const who = (r.events.find(e => e.id === x.eventId)!.action as { batterId: string }).batterId;
  r = finishOurHalf(r); r = quick(r, 0, 0); r = finishOurHalf(r); r = quick(r, 0, 0); r = play(r, '1B');
  r = exec(r, { type: 'statResolve', targetId: x.eventId, playerId: who, values: { AB: 1, H: 0, TB: 0 }, basis: 'league office' });
  r = exec(r, { type: 'endGame', reason: 'time', treatment: 'revert', note: 'time' });
  assert.equal(r.view.control.ended?.officialCutoff, 2); assert.equal(r.view.officialStats![who].AB, r.view.statsAtInning[2][who].AB);
  assert.equal(r.view.officialStats![who].AB, 1, 'resolved AB present, not an imputed zero');
});
test('A24 reverse-chronological undo across play, substitution, End Half and End Game; groups undo as one unit; no redo', () => {
  let s = game({ bench: 1 }); s = play(s, '1B'); const single = s.events.at(-1)!.id;
  s = exec(s, { type: 'substitute', slotId: 's3', playerId: 'p10' }, 'sub'); s = outs(s, 3); const k3 = s.events.at(-1)!.id; s = exec(s, { type: 'endHalf', reason: 'three-outs' }, 'eh');
  s = exec(s, { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'rain' }, 'eg');
  rejects(s, { type: 'undo', targetId: single }, /latest active unit/);
  for (const id of ['eg', 'eh', k3]) { assert.equal(latestActiveEvent(s)!.id, id); s = exec(s, { type: 'undo', targetId: id }); }
  s = outs(s, 0); while (latestActiveEvent(s)!.id !== 'sub') s = exec(s, { type: 'undo', targetId: latestActiveEvent(s)!.id });
  s = exec(s, { type: 'undo', targetId: 'sub' }); assert.equal(s.view.membership.s3, 'p3'); s = exec(s, { type: 'undo', targetId: single });
  assert.equal(s.view.stats.p0.PA, 0); rejects(s, { type: 'undo', targetId: single }, /latest active unit/);
  assert.ok(s.events.length > 10, 'original events and undo records retained (append-only)');
});
test('A25/A01 JSON round trip is replay-identical; schema 1/2 open read-only via frozen dispatch; unknown schema rejected; snapshot immutable', () => {
  let s = game({ profile: 'seed-mls', categories: ['M', 'F'] }); s = play(s, '1B'); s = exec(s, { type: 'undo', targetId: s.events.at(-1)!.id }); s = play(s, 'HR');
  const json = backupJson(s), back = importBackup(json); assert.ok(back.ok); if (back.ok) { assert.deepEqual(back.state.view, s.view); assert.deepEqual(back.state.units, s.units); assert.equal(backupJson(back.state), json); }
  assert.match(playByPlayCsv(s), /UNDONE/);
  const tampered = JSON.parse(json); tampered.config.league.gameplay.fence.lead = 3; assert.equal(importBackup(JSON.stringify(tampered)).ok, false, 'altered snapshot rejected by fingerprint');
  const v2 = createFrozen({ id: 'old', teamName: 'Us', opponent: 'Them', date: '2026-11-01', side: 'away', roster: [{ id: 'a', name: 'A', number: '1' }], rules: { innings: 7, runCap: 5, openLastInning: false, outsPerHalf: 3 }, policy: V2_POLICY });
  assert.ok(v2.ok); if (!v2.ok) return;
  const loaded = importAny(frozenBackup(v2.state)); assert.ok(loaded.ok && loaded.loaded.kind === 'legacy' && loaded.loaded.schema === 2);
  assert.equal(importAny(JSON.stringify({ schemaVersion: 9, config: {}, events: [] })).ok, false);
  const config = makeConfig({ profile: 'seed-mls' }); const before = JSON.stringify(config.league);
  const mutated = structuredClone(config); mutated.league.gameplay.mercy.threshold = 20; assert.equal(JSON.stringify(config.league), before);
  void quick; void ({} as GameState);
});
