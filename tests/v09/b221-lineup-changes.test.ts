// B-221 (decision entry pending, see backlog B-221): in-game lineup changes for late players.
// A slot that has not had a turn yet may move DOWN (one spot or to the bottom); a turn is a plate appearance, a skip or an
// auto-out. A bench player may join as a new slot at the bottom until the lineup turns over (the last slot has had a turn).
// The batting order lives in view.order (in-game order); config.lineup stays the frozen starting order.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentBatter, isOurHalf, replay, transition } from '../../src/domain/engine.ts';
import { courtesyCandidates } from '../../src/domain/courtesy.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { canAddLateArrival, canMoveDown } from '../../src/domain/lineup.ts';
import { rollPreviousLineup } from '../../src/domain/rollingLineup.ts';
import type { Action, GameState } from '../../src/domain/types.ts';
import { AT, endHalf, exec, game, nextId, outs, play, quick, rejects } from '../v05/helpers.ts';

const P = (...n: number[]) => n.map(i => `p${i}`);
const order = (s: GameState) => s.view.order.map(slot => s.view.membership[slot.slotId]);
const move = (s: GameState, slotId: string, position: number, eventId?: string) => exec(s, { type: 'lineupMove', slotId, position }, eventId);
const add = (s: GameState, playerId: string, slotId = `late-${playerId}`, note?: string, eventId?: string) =>
  exec(s, { type: 'lineupAdd', slotId, playerId, ...(note ? { note } : {}) }, eventId);
const accepted = (s: GameState, action: Action) => transition(s, { ...action, eventId: nextId('probe'), expectedVersion: s.version, at: AT }).ok;
const end = (s: GameState) => exec(s, { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' });
const policy = (p: 'skip' | 'auto-out', repeat: 'each-turn' | 'once' = 'each-turn') =>
  game({ gameplay: g => ({ ...g, absence: { policy: p, repeat, stat: 'pending' } }) });
const reentry = (r: 'allowed' | 'not-allowed' | 'unconfirmed') => game({ gameplay: g => ({ ...g, reentry: r }) });
/** Record n strikeouts for our team, confirming each half (the opponent scores 0). Returns who batted, in order. */
function strikeouts(s: GameState, n: number): { s: GameState; batters: string[] } {
  const batters: string[] = [];
  for (let i = 0; i < n; i++) {
    if (!isOurHalf(s.config, s.view)) s = quick(s, 0);
    batters.push(currentBatter(s));
    s = play(s, 'K');
    if (s.view.stopReason) s = endHalf(s);
  }
  return { s, batters };
}

test('a game without lineup changes bats in the setup order', () => {
  const s = game();
  assert.deepEqual(s.view.order, s.config.lineup);
  assert.deepEqual(strikeouts(s, 12).batters, P(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1));
});

test('the due batter who has not batted moves to the bottom: the next slot is due, he bats last, and later passes keep the new order', () => {
  let s = outs(game(), 2);
  assert.equal(currentBatter(s), 'p2');
  const before = s;
  s = move(s, 's2', 10);
  assert.deepEqual(order(s), P(0, 1, 3, 4, 5, 6, 7, 8, 9, 2));
  assert.equal(currentBatter(s), 'p3');
  assert.equal(s.view.cursor, before.view.cursor, 'the position of the due batter does not change');
  assert.deepEqual(s.config.lineup, before.config.lineup, 'the frozen starting order is never rewritten');
  const run = strikeouts(s, 18);
  assert.deepEqual(run.batters, P(3, 4, 5, 6, 7, 8, 9, 2, 0, 1, 3, 4, 5, 6, 7, 8, 9, 2));
  assert.equal(run.s.view.stats.p2.PA, 2);
});

test('move down one swaps only with the next slot, and can repeat while the slot has not batted', () => {
  let s = move(game(), 's0', 2);
  assert.deepEqual(order(s).slice(0, 3), P(1, 0, 2));
  assert.equal(currentBatter(s), 'p1');
  s = move(s, 's0', 3);
  assert.deepEqual(order(s).slice(0, 4), P(1, 2, 0, 3));
  assert.deepEqual(strikeouts(s, 3).batters, P(1, 2, 0));
});

test('a later slot moves down while the due batter stays due', () => {
  const s = move(outs(game(), 1), 's5', 10);
  assert.deepEqual(order(s), P(0, 1, 2, 3, 4, 6, 7, 8, 9, 5));
  assert.equal(currentBatter(s), 'p1');
  assert.equal(s.view.cursor, 1);
});

test('a late player marked unavailable can still move down, and the unavailable mark stays with his slot', () => {
  let s = exec(outs(game(), 1), { type: 'availability', slotId: 's2', available: false, reason: 'late' });
  s = move(s, 's2', 10);
  assert.equal(s.view.availability.s2?.available, false);
  assert.deepEqual(order(s).slice(-1), P(2));
  s = exec(s, { type: 'availability', slotId: 's2', available: true });
  assert.deepEqual(strikeouts(s, 9).batters, P(1, 3, 4, 5, 6, 7, 8, 9, 2));
});

test('a slot that has had any turn cannot move: a plate appearance, a skip or an auto-out', () => {
  rejects(play(game(), 'K'), { type: 'lineupMove', slotId: 's0', position: 2 });
  let skip = exec(policy('skip'), { type: 'availability', slotId: 's0', available: false });
  skip = exec(skip, { type: 'slotSkip', slotId: 's0' });
  rejects(skip, { type: 'lineupMove', slotId: 's0', position: 2 });
  let auto = exec(policy('auto-out', 'once'), { type: 'availability', slotId: 's0', available: false });
  auto = exec(auto, { type: 'absentOut', slotId: 's0' });
  rejects(auto, { type: 'lineupMove', slotId: 's0', position: 2 });
  assert.ok(accepted(auto, { type: 'lineupMove', slotId: 's1', position: 3 }), 'the next slot has not batted yet');
});

test('no slot can move once the lineup has turned over', () => {
  const nine = strikeouts(game(), 9).s;
  assert.equal(currentBatter(nine), 'p9');
  rejects(nine, { type: 'lineupMove', slotId: 's9', position: 10 }, undefined);
  const ten = strikeouts(game(), 10).s;
  for (const slot of ten.view.order) rejects(ten, { type: 'lineupMove', slotId: slot.slotId, position: 10 });
});

test('invalid move targets are refused and change nothing', () => {
  const s = game();
  for (const position of [4, 2, 0, 11, 2.5, -1]) rejects(s, { type: 'lineupMove', slotId: 's3', position });
  // Audit (PR #119): only one place down or the bottom (D-86); two down, or a missing position, never changes the order.
  for (const position of [6, 7, 9]) rejects(s, { type: 'lineupMove', slotId: 's3', position });
  rejects(s, { type: 'lineupMove', slotId: 's0', position: 3 });
  rejects(s, { type: 'lineupMove', slotId: 's3' } as unknown as Action);
  rejects(s, { type: 'lineupMove', slotId: 's3', position: null } as unknown as Action);
  assert.deepEqual(move(s, 's3', 5).view.order.map(x => x.slotId).slice(3, 5), ['s4', 's3']);
  rejects(s, { type: 'lineupMove', slotId: 'nope', position: 10 });
  rejects(end(s), { type: 'lineupMove', slotId: 's3', position: 10 });
});

test('a late arrival from the bench joins at the bottom and bats after the last slot', () => {
  let s = outs(game(), 1);
  s = add(s, 'p10');
  assert.deepEqual(order(s), P(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10));
  assert.equal(currentBatter(s), 'p1');
  assert.deepEqual(s.config.roster.map(p => p.id), P(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11), 'the game roster is unchanged');
  const run = strikeouts(s, 11);
  assert.deepEqual(run.batters, P(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0));
  assert.equal(run.s.view.stats.p10.PA, 1);
});

test('a late arrival can join while the last slot has not batted, never after the lineup turns over', () => {
  const nine = add(strikeouts(game(), 9).s, 'p10');
  assert.equal(currentBatter(nine), 'p9');
  assert.deepEqual(order(nine).slice(-2), P(9, 10));
  rejects(strikeouts(game(), 10).s, { type: 'lineupAdd', slotId: 'late', playerId: 'p10' });
});

test('a late arrival must be a game-roster player who is not batting, not on base, and gets a new slot id', () => {
  const s = game();
  rejects(s, { type: 'lineupAdd', slotId: 'late', playerId: 'p3' });
  rejects(s, { type: 'lineupAdd', slotId: 'late', playerId: 'p99' });
  rejects(s, { type: 'lineupAdd', slotId: 's3', playerId: 'p10' });
  rejects(add(s, 'p10', 'late'), { type: 'lineupAdd', slotId: 'late', playerId: 'p11' });
  rejects(end(s), { type: 'lineupAdd', slotId: 'late', playerId: 'p10' });
  let cr = play(game({ gameplay: g => ({ ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false } }) }), '1B');
  cr = exec(cr, { type: 'courtesyRunner', runnerId: cr.view.bases[1]!.id, playerId: 'p10' });
  rejects(cr, { type: 'lineupAdd', slotId: 'late', playerId: 'p10' });
  assert.ok(accepted(cr, { type: 'lineupAdd', slotId: 'late', playerId: 'p11' }));
});

test('the batting order holds at most 30 slots', () => {
  const s = add(game({ players: 29, bench: 2 }), 'p29');
  assert.equal(s.view.order.length, 30);
  rejects(s, { type: 'lineupAdd', slotId: 'late-2', playerId: 'p30' });
});

test('a substituted-out player added as a late arrival follows the game re-entry rule', () => {
  const sub = (s: GameState) => exec(s, { type: 'substitute', slotId: 's0', playerId: 'p10' });
  rejects(sub(reentry('not-allowed')), { type: 'lineupAdd', slotId: 'late', playerId: 'p0' });
  rejects(sub(reentry('unconfirmed')), { type: 'lineupAdd', slotId: 'late', playerId: 'p0' });
  assert.deepEqual(order(add(sub(reentry('unconfirmed')), 'p0', 'late', 'Umpire allowed it')).slice(-1), P(0));
  assert.deepEqual(order(add(sub(reentry('allowed')), 'p0')).slice(-1), P(0));
});

test('an added slot works like any other slot', () => {
  let s = add(game(), 'p10');
  s = exec(s, { type: 'substitute', slotId: 'late-p10', playerId: 'p11' });
  assert.deepEqual(order(s).slice(-1), P(11));
  s = exec(s, { type: 'availability', slotId: 'late-p10', available: false, reason: 'late' });
  assert.equal(s.view.availability['late-p10']?.available, false);
  const two = move(add(add(game(), 'p10'), 'p11'), 'late-p10', 12);
  assert.deepEqual(order(two).slice(-2), P(11, 10));
});

test('undo restores the previous order and due batter exactly; a later undo keeps the change', () => {
  const base = outs(game(), 2);
  const moved = move(base, 's2', 10, 'b221-move');
  const undone = exec(moved, { type: 'undo', targetId: 'b221-move' });
  assert.deepEqual(undone.view.order, base.view.order);
  assert.equal(currentBatter(undone), 'p2');
  assert.equal(undone.view.cursor, base.view.cursor);
  const added = add(base, 'p10', 'late', undefined, 'b221-add');
  const unadded = exec(added, { type: 'undo', targetId: 'b221-add' });
  assert.deepEqual(unadded.view.order, base.view.order);
  assert.equal(unadded.view.membership.late, undefined);
  const later = play(moved, 'K');
  const back = exec(later, { type: 'undo', targetId: later.events.at(-1)!.id });
  assert.deepEqual(back.view.order, moved.view.order);
  assert.equal(currentBatter(back), 'p3');
});

test('a lineup change records no plate appearance, out, run or statistic', () => {
  const before = play(game(), '1B');
  const after = add(move(before, 's3', 10), 'p10');
  assert.deepEqual(after.view.stats, before.view.stats);
  assert.deepEqual(after.view.score, before.view.score);
  assert.equal(after.view.outs, before.view.outs);
  assert.deepEqual(after.view.bases, before.view.bases);
  assert.deepEqual(after.view.plateAppearances, before.view.plateAppearances);
});

test('replay and a backup round trip keep the changed order and the due batter', () => {
  const s = add(move(outs(game(), 2), 's2', 10), 'p10');
  const replayed = replay(s.config, s.events);
  assert.ok(replayed.ok);
  assert.deepEqual(replayed.state.view.order, s.view.order);
  const loaded = importBackup(backupJson(s));
  assert.ok(loaded.ok);
  assert.deepEqual(loaded.state.view.order, s.view.order);
  assert.equal(currentBatter(loaded.state), currentBatter(s));
});

test('a pending coed walk option expires only when the change alters the next eligible turn', () => {
  const coed = () => play(game({ categories: ['M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'F', 'M'],
    gameplay: g => ({ ...g, coed: { enabled: true, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] } }) }), 'BB');
  const s = coed();
  assert.equal(s.view.entitlement?.playerId, 'p1');
  assert.equal(move(s, 's5', 10).view.entitlement?.status, 'pending');
  assert.equal(add(s, 'p10').view.entitlement?.status, 'pending');
  const moved = move(s, 's1', 10);
  assert.equal(moved.view.entitlement, undefined);
  assert.equal(moved.view.lastEntitlement?.status, 'expired');
  // Audit (PR #119): a skip-mode absent slot between the walk and the woman who chooses. A later move or a late arrival leaves
  // her the next eligible batter, so her choice stays.
  const skipCoed = () => {
    let x = game({ categories: ['M', 'M', 'F', 'M', 'F', 'M', 'F', 'M', 'F', 'F', 'F', 'M'],
      gameplay: g => ({ ...g, absence: { policy: 'skip', repeat: 'each-turn', stat: 'pending' }, coed: { enabled: true, trigger: 'male-before-female', femaleOptionOuts: [0, 1, 2] } }) });
    x = exec(x, { type: 'availability', slotId: 's1', available: false, reason: 'late' });
    return play(x, 'BB');
  };
  const walked = skipCoed();
  assert.equal(walked.view.entitlement?.playerId, 'p2', 'the walk looked through the absent slot');
  assert.equal(move(walked, 's5', 10).view.entitlement?.status, 'pending', 'a later move keeps her choice');
  assert.equal(add(walked, 'p10').view.entitlement?.status, 'pending', 'a late arrival keeps her choice');
  assert.equal(move(walked, 's2', 4).view.entitlement, undefined, 'moving her own slot changes the next turn: the choice expires');
});

test('the next game rolls the final in-game order, including a moved slot and a late arrival', () => {
  let s = add(move(game({ players: 4, bench: 2 }), 's0', 4), 'p4');
  assert.deepEqual(order(s), P(1, 2, 3, 0, 4));
  s = outs(s, 2);
  assert.deepEqual(rollPreviousLineup(end(s), P(0, 1, 2, 3, 4)), P(3, 0, 4, 1, 2));
});

test('courtesy-runner candidates follow the in-game batting order', () => {
  let s = move(game({ gameplay: g => ({ ...g, courtesy: { policy: 'unlimited', sameBatterOnce: false } }) }), 's1', 10);
  s = play(s, '1B');
  assert.deepEqual(courtesyCandidates(s.config, s.view, s.view.bases[1]!.id).map(c => c.playerId), P(3, 4, 5, 6, 7, 8, 9, 1, 10, 11));
});

test('canMoveDown and canAddLateArrival agree with the engine', () => {
  const states = [game(), outs(game(), 3), strikeouts(game(), 9).s, strikeouts(game(), 10).s, add(outs(game(), 1), 'p10'),
    exec(reentry('allowed'), { type: 'substitute', slotId: 's0', playerId: 'p10' })];
  for (const s of states) {
    for (const slot of s.view.order) {
      const bottom = s.view.order.length;
      assert.equal(canMoveDown(s.config, s.view, slot.slotId), accepted(s, { type: 'lineupMove', slotId: slot.slotId, position: bottom }),
        `canMoveDown(${slot.slotId}) at version ${s.version}`);
    }
    for (const p of s.config.roster) {
      assert.equal(canAddLateArrival(s.config, s.view, p.id), accepted(s, { type: 'lineupAdd', slotId: nextId('slot'), playerId: p.id, note: 'Umpire check' }),
        `canAddLateArrival(${p.id}) at version ${s.version}`);
    }
  }
});
