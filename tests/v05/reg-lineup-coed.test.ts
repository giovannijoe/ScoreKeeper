import test from 'node:test';
import assert from 'node:assert/strict';
import { availableActions, proposePlay } from '../../src/domain/engine.ts';
import { awardDestinations } from '../../src/domain/rules.ts';
import { bbAward } from '../../src/domain/coed.ts';
import { currentBatterId, upcoming } from '../../src/domain/lineup.ts';
import { confirmationAction } from '../../src/domain/controller.ts';
import { createReview } from '../../src/domain/review.ts';
import { createGame } from '../../src/domain/engine.ts';
import { makeConfig } from './helpers.ts';
import { exec, finishOurHalf, game, nextId, play, quick, rejects, withBases } from './helpers.ts';
import type { GameState, Participant } from '../../src/domain/types.ts';

const coed = (extra: Partial<{ trigger: 'male-before-female' | 'any-male'; outs: number[]; absence: 'skip' | 'auto-out' | 'unresolved' }> = {}, categories: ('M' | 'F' | undefined)[] = ['M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F']) =>
  game({ categories, gameplay: g => ({ ...g, coed: { enabled: true, trigger: extra.trigger ?? 'male-before-female', femaleOptionOuts: extra.outs ?? [0, 1, 2] }, absence: { ...g.absence, policy: extra.absence ?? 'skip' } }) });

test('A16 eight occupancies: BB2 resolver table from design §8.2 (dead ball, forced movement only)', () => {
  const runner = (from: 1 | 2 | 3): Participant => ({ runner: { id: `r${from}`, playerId: `x${from}` }, from, label: `R${from}` });
  const batter: Participant = { runner: { id: 'b', playerId: 'm' }, from: 0, label: 'M' };
  const expected: Record<number, [string, number, number]> = {
    0b000: ['b:2', 0, 0], 0b001: ['b:2 r1:3', 0, 0], 0b010: ['b:2 r2:3', 0, 0], 0b100: ['b:2 r3:3', 0, 0],
    0b011: ['b:2 r1:3 r2:home', 1, 0], 0b101: ['b:2 r1:3 r3:home', 1, 0], 0b110: ['b:2 r2:3 r3:home', 1, 0], 0b111: ['b:2 r1:3 r2:home r3:home', 2, 1],
  };
  for (let mask = 0; mask < 8; mask++) {
    const list = [batter, ...([1, 2, 3] as const).filter(b => mask & (1 << (b - 1))).map(runner)];
    const two = awardDestinations(list, 2), one = awardDestinations(list, 1);
    const text = list.map(p => `${p.runner.id}:${two.get(p.runner.id)}`).join(' ');
    assert.equal(text, expected[mask][0], `mask ${mask}`);
    assert.equal([...two.values()].filter(v => v === 'home').length, expected[mask][1]);
    assert.equal([...one.values()].filter(v => v === 'home').length, expected[mask][2], 'normal one-base forced chain unchanged');
    // Following female BB1 after BB2: 1B is always empty, so nobody else moves.
    const after = list.map(p => ({ ...p, from: two.get(p.runner.id) })).filter(p => typeof p.from === 'number').map(p => ({ ...p, from: p.from as 1 | 2 | 3 }));
    const f: Participant = { runner: { id: 'f', playerId: 'f' }, from: 0, label: 'F' };
    const follow = awardDestinations([f, ...after], 1);
    assert.equal(follow.get('f'), 1); for (const p of after) assert.equal(follow.get(p.runner.id), p.from, 'others hold; 0 extra runs');
  }
});
test('A17 configured trigger only: male-before-female, any-male, unknown categories and intervening absent slots', () => {
  let s = coed(); assert.equal(bbAward(s.config, s.view).award, 2);
  s = play(s, 'BB', (a) => a); assert.equal(s.view.stats.p0.BB2, 1); assert.equal(s.view.stats.p0.BB, 1); assert.equal(s.view.stats.p0.AB, 0); assert.equal(s.view.stats.p0.H, 0);
  assert.equal(s.view.bases[2]?.playerId, 'p0'); assert.equal(s.view.entitlement?.playerId, 'p1');
  const plain = game({ categories: ['M', 'F'] }); assert.equal(bbAward(plain.config, plain.view).award, 1, 'coed disabled by default');
  // v0.5: a coed game cannot start with an unmarked player (M/F is required on the lineup card), so “unknown category” cannot occur.
  const cfg = makeConfig({ coed: true }); assert.equal(createGame({ ...cfg, roster: cfg.roster.map((p, i) => i === 0 ? { id: p.id, name: p.name, number: p.number } : p) }).ok, false);
  const mm = coed({}, ['M', 'M']); assert.equal(bbAward(mm.config, mm.view).award, 1);
  const any = coed({ trigger: 'any-male' }, ['M', 'M']); assert.equal(bbAward(any.config, any.view).award, 2);
  let skip = coed({ absence: 'skip' }, ['M', 'F', 'F']); skip = exec(skip, { type: 'availability', slotId: 's1', available: false, reason: 'late' });
  assert.equal(bbAward(skip.config, skip.view).award, 2, 'skip-mode absent slot is looked through to the next eligible F');
  let auto = coed({ absence: 'auto-out' }, ['M', 'F', 'F']); auto = exec(auto, { type: 'availability', slotId: 's1', available: false });
  assert.equal(bbAward(auto.config, auto.view).award, 1, 'a due auto-out slot is an intervening turn');
  const twoOuts = coed({ outs: [2] }); const t = play(twoOuts, 'BB'); assert.equal(t.view.entitlement, undefined, 'option only at configured outs');
  rejects(s, { ...confirmationAction(proposePlay(game(), 'BB', 'z')), batterId: 'p1', award: 2 } as never, /batter|normal one-base|Unknown/);
});
test('A18 combined route: BB2 + authorized female walk is one atomic group (two ordered PAs, cursor twice) and undoes together', () => {
  const s = coed(); const maleId = nextId(); const male = confirmationAction(proposePlay(s, 'BB', maleId));
  const after = exec(s, male, maleId);
  const femaleId = nextId(); const female = confirmationAction(proposePlay(after, 'BB', femaleId, { elected: true }));
  assert.equal(female.elected, true); assert.equal(female.award, 1);
  const g = exec(s, { type: 'group', label: 'Coed walk pair', children: [{ id: maleId, action: male }, { id: femaleId, action: female }] }, 'grp');
  assert.equal(g.view.cursor, 2); assert.equal(g.view.stats.p0.PA, 1); assert.equal(g.view.stats.p1.PA, 1); assert.equal(g.view.stats.p1.BB, 1);
  assert.equal(g.view.activity.p1.electedBB, 1); assert.equal(g.view.entitlement, undefined); assert.equal(g.view.lastEntitlement?.status, 'consumed');
  assert.equal(g.view.bases[1]?.playerId, 'p1'); assert.equal(g.view.bases[2]?.playerId, 'p0');
  const undone = exec(g, { type: 'undo', targetId: 'grp' }); assert.equal(undone.view.cursor, 0); assert.equal(undone.view.stats.p0.PA, 0); assert.equal(undone.view.stats.p1.PA, 0);
  rejects(undone, male, /already been used/, maleId);
  const bat = exec(s, { type: 'group', label: 'BB2 + bat choice', children: [{ id: maleId, action: male }, { id: nextId(), action: { type: 'coedChoice', choice: 'bat' } }] });
  assert.equal(bat.view.cursor, 1); assert.equal(bat.view.stats.p1.PA, 0); assert.equal(bat.view.lastEntitlement?.detail, 'chose to bat');
});
test('A18/A29 no second PA after a terminal first award; separate route entitlement persists, consumed, expires, undo restores', () => {
  let s = coed(); s = withBases(s, 0b111); // loaded, cursor now at slot 3 (F)
  s = play(s, 'K'); // slot 3 K, cursor slot 4 (M) — next slot 5 F
  let w = play(s, 'BB'); assert.equal(w.view.entitlement?.playerId, 'p5');
  assert.equal(w.view.score.us, 2, 'loaded BB2 forces two runs');
  const elected = availableActions(w).find(a => a.value === 'BB')!; assert.equal(elected.enabled, true);
  const bat = exec(w, { type: 'coedChoice', choice: 'bat' }, 'choice'); assert.equal(bat.view.cursor, w.view.cursor); assert.equal(bat.view.stats.p5.PA, 0);
  rejects(bat, { type: 'coedChoice', choice: 'bat' }, /No pending coed option/);
  const restored = exec(bat, { type: 'undo', targetId: 'choice' }); assert.equal(restored.view.entitlement?.status, 'pending');
  const walk = play(w, 'BB', a => a, { elected: true }); assert.equal(walk.view.lastEntitlement?.status, 'consumed'); assert.equal(walk.view.stats.p5.BB, 1);
  const sub = exec(w, { type: 'substitute', slotId: 's5', playerId: 'p10' }); assert.equal(sub.view.entitlement, undefined); assert.match(sub.view.lastEntitlement!.detail, /no implicit transfer/);
  const batted = play(w, '1B'); assert.equal(batted.view.lastEntitlement?.status, 'expired');
  // Terminal first award: home walk-off with the bases loaded → no entitlement, no second PA.
  let h = game({ side: 'home', innings: 1, categories: ['M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F'], gameplay: g => ({ ...g, coed: { enabled: true, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] } }) });
  h = exec(h, { type: 'opponentMode', mode: 'quick' }); h = exec(h, { type: 'quickScore', runs: 1, fenceHR: 0 }); h = exec(h, { type: 'endHalf', reason: 'quick-score-completed' });
  h = withBases(h, 0b111); h = play(h, 'K'); h = play(h, 'BB');
  assert.equal(h.view.stopReason, 'walkoff'); assert.equal(h.view.entitlement, undefined); assert.equal(h.view.score.us, 2, 'winning run clamp: only one of two forced runs needed');
});
test('A29 skip-mode absent slot between M and F: option survives the recorded skip; an auto-out slot is intervening', () => {
  let s = coed({ absence: 'skip' }, ['M', 'F', 'F', 'M']); s = exec(s, { type: 'availability', slotId: 's1', available: false });
  s = play(s, 'BB'); assert.equal(s.view.entitlement?.playerId, 'p2', 'next eligible F after the skipped slot');
  const pre = coed({ absence: 'skip' }, ['M', 'F', 'F', 'M']); const preSkip = exec(pre, { type: 'availability', slotId: 's1', available: false });
  // v0.5: the walk saves at once (no Review, no combined route); her choice is the separate coed card.
  assert.equal(proposePlay(preSkip, 'BB', 'cx').requiresConfirmation, false); assert.equal(proposePlay(pre, 'BB', 'cy').requiresConfirmation, false);
  s = exec(s, { type: 'slotSkip', slotId: 's1' }); assert.equal(s.view.entitlement?.status, 'pending', 'looked-through skip does not expire the option');
  const walk = play(s, 'BB', a => a, { elected: true }); assert.equal(walk.view.lastEntitlement?.status, 'consumed');
  let u = coed({ absence: 'unresolved' }, ['M', 'F', 'F']); u = play(u, 'BB'); assert.equal(u.view.entitlement?.playerId, 'p1');
  u = exec(u, { type: 'availability', slotId: 's1', available: false }); assert.equal(u.view.entitlement, undefined, 'availability change of her slot expires the option');
});
test('A13 stable slots: future-effective substitution keeps runner identity and history; duplicate identity and re-entry rules', () => {
  let s = game({ bench: 3 }); s = play(s, '1B'); // p0 on 1B, slot 1 due
  rejects(s, { type: 'substitute', slotId: 's1', playerId: 'p0' }, /runner on base|another batting slot/);
  rejects(s, { type: 'substitute', slotId: 's1', playerId: 'p2' }, /another batting slot/);
  s = exec(s, { type: 'substitute', slotId: 's0', playerId: 'p10' }, 'sub0');
  assert.equal(s.view.bases[1]?.playerId, 'p0', 'runner identity unchanged'); assert.equal(s.view.stats.p0.H, 1, 'past stats unchanged');
  assert.equal(s.view.membership.s0, 'p10'); assert.equal(s.units.sub0.text.includes('future turns'), true);
  rejects(s, { type: 'substitute', slotId: 's3', playerId: 'p0' }, /runner on base/);
  s = play(s, 'K'); s = play(s, 'K'); s = play(s, 'K');
  s = exec(s, { type: 'endHalf', reason: 'three-outs' }); s = quick(s, 0, 0);
  rejects(s, { type: 'substitute', slotId: 's5', playerId: 'p0' }, /record the umpire check/);
  const re = exec(s, { type: 'substitute', slotId: 's5', playerId: 'p0', note: 'Umpire allowed re-entry' }); assert.equal(re.view.membership.s5, 'p0');
  const strict = game({ bench: 2, gameplay: g => ({ ...g, reentry: 'not-allowed' }) });
  let st = exec(strict, { type: 'substitute', slotId: 's0', playerId: 'p10' }); rejects(st, { type: 'substitute', slotId: 's1', playerId: 'p0', note: 'x' }, /not allowed/);
  st = exec(st, { type: 'substitute', slotId: 's1', playerId: 'p11' }); assert.equal(currentBatterId(st.config, st.view), 'p10');
});
test('A14/A15 skip mode, auto-out mode, one-time penalty, all-unavailable blocker and the Now/on-deck/in-hole strip', () => {
  let s = game({ players: 4, bench: 0, gameplay: g => ({ ...g, absence: { policy: 'skip', repeat: 'each-turn', stat: 'pending' } }) });
  s = exec(s, { type: 'availability', slotId: 's1', available: false, reason: 'late' });
  assert.equal(s.view.outs, 0, 'early marking adds no out');
  assert.deepEqual(upcoming(s.config, s.view).map(u => [u.order, u.marker]), [[1, ''], [2, 'ABSENT · skip'], [3, '']]);
  s = play(s, 'K'); assert.equal(availableActions(s).find(a => a.value === '1B')!.enabled, false);
  rejects(s, { type: 'absentOut', slotId: 's1' }, /skips absent slots/);
  s = exec(s, { type: 'slotSkip', slotId: 's1' }); assert.equal(s.view.cursor, 2); assert.equal(s.view.stats.p1.PA, 0); assert.equal(s.view.outs, 1); assert.equal(s.view.activity.p1.skips, 1);
  let a = game({ players: 4, bench: 0, gameplay: g => ({ ...g, absence: { policy: 'auto-out', repeat: 'once', stat: 'pending' } }) });
  a = exec(a, { type: 'availability', slotId: 's0', available: false });
  rejects(a, { type: 'slotSkip', slotId: 's0' }, /confirm the auto-out/);
  a = exec(a, { type: 'absentOut', slotId: 's0' }); assert.equal(a.view.outs, 1); assert.deepEqual(a.view.pending.map(p => [...p.fields]), [['PA', 'AB']]);
  a = play(a, 'K'); a = play(a, 'K'); assert.equal(a.view.stopReason, 'three-outs'); a = exec(a, { type: 'endHalf', reason: 'three-outs' }); a = quick(a, 0, 0);
  assert.equal(currentBatterId(a.config, a.view), 'p3', 'cursor carried to the correct following slot');
  a = play(a, 'K'); rejects(a, { type: 'absentOut', slotId: 's0' }, /One-time auto-out already applied/); a = exec(a, { type: 'slotSkip', slotId: 's0' }); assert.equal(a.view.outs, 1);
  let third = game({ players: 3, bench: 0, gameplay: g => ({ ...g, absence: { policy: 'auto-out', repeat: 'each-turn', stat: 'team-only' } }) });
  third = play(third, 'K'); third = play(third, 'K'); third = exec(third, { type: 'availability', slotId: 's2', available: false });
  third = exec(third, { type: 'absentOut', slotId: 's2' }); assert.equal(third.view.stopReason, 'three-outs'); assert.equal(third.view.pending.length, 0, 'team-only profile: known PA 0 / AB 0');
  assert.equal(third.view.stats.p2.PA, 0);
  let all = game({ players: 2, bench: 0, gameplay: g => ({ ...g, absence: { policy: 'skip', repeat: 'each-turn', stat: 'pending' } }) });
  all = exec(all, { type: 'availability', slotId: 's0', available: false }); all = exec(all, { type: 'availability', slotId: 's1', available: false });
  rejects(all, { type: 'slotSkip', slotId: 's0' }, /Every lineup slot is unavailable/);
  let u = game({ players: 3, bench: 0 }); u = exec(u, { type: 'availability', slotId: 's0', available: false });
  rejects(u, { type: 'slotSkip', slotId: 's0' }, /umpire/); u = exec(u, { type: 'slotSkip', slotId: 's0', note: 'Umpire: skip' }); assert.equal(u.view.cursor, 1);
  let opp = game({ side: 'home', players: 3, bench: 0 }); opp = exec(opp, { type: 'availability', slotId: 's0', available: false });
  assert.equal(opp.view.outs, 0, 'opponent state unaffected by our lineup control (v0.5: live tracking starts at 0 outs)'); rejects(opp, { type: 'slotSkip', slotId: 's0', note: 'x' }, /only for our team/);
});
test('Current batter already on base is blocked with a lineup reason, not a silent skip', () => {
  let s = game({ players: 1, bench: 1 }); s = play(s, '1B');
  const r = availableActions(s).find(a => a.value === '1B')!; assert.equal(r.enabled, false); assert.match(r.reason, /already on base/);
  assert.throws(() => proposePlay(s, '1B', 'x'), /already on base/);
  void createReview; void finishOurHalf; void ({} as GameState);
});
