import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../src/domain/engine.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { libraryRecord } from '../../src/domain/library.ts';
import { previewName, previousFinal, rollPreview, rollPreviousLineup, rotateLineup } from '../../src/domain/rollingLineup.ts';
import type { GameState } from '../../src/domain/types.ts';
import { AT, draftFor, exec, finishOurHalf, game, outs, play, quick } from '../v05/helpers.ts';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';

const end = (s: GameState) => exec(s, { type: 'endGame', reason: 'umpire', treatment: 'actual', note: 'Rain' });
const ids = ['p0', 'p1', 'p2', 'p3'];

test('every leadoff rotates the entire order without moving the source or losing a player', () => {
  for (let i = 0; i < ids.length; i++) {
    const rotated = rotateLineup(Object.freeze([...ids]), i);
    assert.equal(rotated[0], ids[i]);
    assert.deepEqual(rotateLineup(rotated, ids.length - i), ids);
  }
  assert.deepEqual(rotateLineup(['only'], 0), ['only']);
});

test('roll from the due slot, filter absent players, append newcomers and preserve the old game', () => {
  const s = end(outs(game({ players: 4 }), 2)), before = backupJson(s);
  assert.deepEqual(rollPreviousLineup(s, ids), ['p2', 'p3', 'p0', 'p1']);
  assert.deepEqual(rollPreviousLineup(s, ['new', 'p1', 'p3', 'next', 'p0']), ['p3', 'p0', 'p1', 'new', 'next']);
  assert.equal(rollPreviousLineup(s, ['new']), null);
  assert.equal(rollPreviousLineup(s, []), null);
  assert.equal(backupJson(s), before);
});

test('substitutes occupy their slot and a previous absence cannot lead or remove a returning player', () => {
  const s = exec(game({ players: 4 }), { type: 'substitute', slotId: 's0', playerId: 'p4' });
  assert.deepEqual(rollPreviousLineup(end(s), ['p1', 'p4', 'p2']), ['p4', 'p1', 'p2']);
  assert.deepEqual(rollPreviousLineup(end(s), ids), ids);
  const absent = exec(s, { type: 'availability', slotId: 's0', available: false });
  assert.deepEqual(rollPreviousLineup(end(absent), ['p4', 'p2', 'p1']), ['p1', 'p2', 'p4']);
});

test('an inning-ending runner out leaves the unfinished batter due through finalization and replay', () => {
  let s = play(outs(game({ players: 4, innings: 1 }), 2), '1B');
  s = exec(s, { type: 'runnerOut', runnerId: s.view.bases[1]!.id });
  s = quick(finishOurHalf(s), 0);
  const loaded = importBackup(backupJson(s));
  assert.ok(loaded.ok);
  assert.equal(loaded.state.view.stats.p3.PA, 0);
  assert.deepEqual(rollPreviousLineup(loaded.state, ids), ['p3', 'p0', 'p1', 'p2']);
});

test('undo, unfinished review and local reload keep the next turn and new-game PA belongs to the rotated player', async () => {
  installFakeIndexedDb();
  const disk = await import('../../src/storage/persistence.ts');
  let s = quick(finishOurHalf(game({ players: 4 })), 0);
  s = play(s, 'K');
  assert.deepEqual(rollPreviousLineup(end(s), ids), ids);
  s = exec(s, { type: 'undo', targetId: s.events.at(-1)!.id });
  draftFor(s, '1B');
  assert.equal(rollPreviousLineup(s, ids), null);
  s = end(s);
  await disk.saveGame(s, 0);
  const saved = (await disk.loadGame()).state!;
  const order = rollPreviousLineup(saved, ids);
  assert.deepEqual(order, ['p3', 'p0', 'p1', 'p2']);
  const next = createGame({ ...saved.config, id: 'second', lineup: order.map(playerId => ({ slotId: 'slot-' + playerId, playerId })) });
  assert.ok(next.ok);
  const scored = play(next.state, '1B');
  assert.equal(scored.view.stats.p3.PA, 1);
  assert.equal(scored.view.stats.p3.H, 1);
  assert.equal(scored.view.stats.p0.PA, 0);
  assert.equal(saved.view.stats.p3.PA, 0);
  assert.equal(backupJson(saved), backupJson(s));
});

test('previous final respects team bindings, dates, reversed sync order and reopened games', () => {
  const team = { name: ' Us ', teamId: 'ours' };
  const record = (id: string, at: string, savedAt: string, date = '2026-11-18') => {
    const created = createGame({ ...game().config, id, date });
    assert.ok(created.ok);
    const s = end(play(created.state, 'K'));
    const timed = { ...s, events: s.events.map(event => ({ ...event, at })) };
    return libraryRecord(timed, backupJson(timed), savedAt);
  };
  const first = record('first', AT, '2026-11-21T00:00:00Z');
  const second = record('second', '2026-11-18T23:30:00Z', AT);
  const other = record('other', '2026-11-18T23:59:00Z', AT);
  const future = record('future', AT, AT, '2026-11-20');
  const s = end(game()), reopened = exec(s, { type: 'undo', targetId: s.events.at(-1)!.id });
  const records = [first, future, other, second, libraryRecord(reopened, backupJson(reopened), AT)];
  const bindings = new Map([['second', 'ours'], ['other', 'theirs']]);
  assert.equal(previousFinal(records, team, first.date, bindings)?.config.id, 'second');
  assert.equal(previousFinal(records, { ...team, name: 'Renamed' }, first.date, bindings)?.config.id, 'second');
  assert.equal(previousFinal([first], team, first.date, new Map())?.config.id, 'first');
  assert.equal(previousFinal(records, team, '2026-11-17', new Map()), null);
});

test('#76 preview: the source final order names who is carried, dropped and added before applying', () => {
  const s = exec(game({ players: 4 }), { type: 'substitute', slotId: 's0', playerId: 'p4' });
  const preview = rollPreview(end(s), ['p1', 'p4', 'p2', 'new']);
  assert.deepEqual(preview, { order: ['p4', 'p1', 'p2', 'new'], carried: ['p4', 'p1', 'p2'], dropped: ['p3'], added: ['new'] });
  assert.deepEqual(rollPreviousLineup(end(s), ['p1', 'p4', 'p2', 'new']), preview?.order);
  // Audit (PR #119): a dropped player missing from today's roster is named from the source game, never by an internal id.
  const today = [{ id: 'p1', name: 'Ben' }];
  assert.equal(previewName('p3', today, end(s)), end(s).config.roster.find(p => p.id === 'p3')!.name);
  assert.equal(previewName('p1', today, end(s)), 'Ben');
  assert.notEqual(previewName('p3', today, end(s)), 'p3');
});
