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
  const record = (id: string, at: string, savedAt: string, date = '2026-11-18', deviceTeamId?: string) => {
    const created = createGame({ ...game().config, id, date });
    assert.ok(created.ok);
    const s = end(play(created.state, 'K'));
    const timed = { ...s, events: s.events.map(event => ({ ...event, at })) };
    return libraryRecord(timed, backupJson(timed), savedAt, deviceTeamId);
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
  // D-87 (WP-4): a game with no team binding and no device team is never the source, even with the team's name (it was before).
  assert.equal(previousFinal([first], team, first.date, new Map()), null);
  assert.equal(previousFinal(records, team, '2026-11-17', new Map()), null);
});
test('WP-4 (D-87, D-99): the source is the team’s game by team ID, ordered by date, then scheduled-game time, then game ID', () => {
  const record = (id: string, date: string, opts: { at?: string; deviceTeamId?: string; teamName?: string } = {}) => {
    const created = createGame({ ...game().config, id, date, teamName: opts.teamName ?? game().config.teamName });
    assert.ok(created.ok);
    const s = end(play(created.state, 'K'));
    const timed = opts.at ? { ...s, events: s.events.map(event => ({ ...event, at: opts.at! })) } : s;
    return libraryRecord(timed, backupJson(timed), AT, opts.deviceTeamId);
  };
  const plan = (startedGameId: string, time: string) => ({ id: `plan-${startedGameId}`, opponent: 'Owls', date: '2026-11-18', time, side: 'away' as const,
    profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [], status: 'started' as const, startedGameId });
  const bindings = new Map([['b-early', 'ours'], ['a-late', 'ours'], ['c-none', 'ours'], ['imported', 'ours'], ['older', 'ours']]);
  const early = record('b-early', '2026-11-18'), late = record('a-late', '2026-11-18'), none = record('c-none', '2026-11-18');
  // An imported game whose events were recorded days later: its event times are never read (D-99).
  const imported = record('imported', '2026-11-17', { at: '2026-11-25T12:00:00.000Z' });
  const older = record('older', '2026-11-16', { at: '2026-11-16T12:00:00.000Z' });
  // Doubleheader with times: the later scheduled time is the previous game, whatever the IDs.
  const timed = { teamId: 'ours', name: 'Us', scheduledGames: [plan('b-early', '12:00'), plan('a-late', '18:30')] };
  assert.equal(previousFinal([early, late, none, imported], timed, '2026-11-18', bindings)?.config.id, 'a-late');
  // A game without a time comes after the timed games of its date.
  const oneTimed = { teamId: 'ours', name: 'Us', scheduledGames: [plan('c-none', ''), plan('b-early', '09:00')] };
  assert.equal(previousFinal([none, early], oneTimed, '2026-11-18', bindings)?.config.id, 'b-early');
  // Doubleheader without times: the game ID decides, so every device picks the same game.
  const untimed = { teamId: 'ours', name: 'Us', scheduledGames: [] };
  assert.equal(previousFinal([none, early, late], untimed, '2026-11-18', bindings)?.config.id, 'a-late');
  assert.equal(previousFinal([older, imported], untimed, '2026-11-18', bindings)?.config.id, 'imported');
  // A Device_Team's game counts by the device team chosen at Start; a same-name game of another device team never does.
  const mine = record('device-mine', '2026-11-10', { deviceTeamId: 'device-team' });
  const sameName = record('device-other', '2026-11-12', { deviceTeamId: 'another-device-team' });
  const deviceTeam = { teamId: 'device-team', name: game().config.teamName, scheduledGames: [] };
  assert.equal(previousFinal([mine, sameName], deviceTeam, '2026-11-18', new Map())?.config.id, 'device-mine');
  // A cloud binding takes precedence over the device team recorded at Start.
  const rebound = record('rebound', '2026-11-14', { deviceTeamId: 'device-team' });
  assert.equal(previousFinal([mine, rebound], deviceTeam, '2026-11-18', new Map([['rebound', 'ours']]))?.config.id, 'device-mine');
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
test('#68 review: the team record decides the source: an accepted copy stands in, a removed Final is still one, a reopened game is not', () => {
  const finalGame = (id: string, date: string) => {
    const created = createGame({ ...game().config, id, date });
    assert.ok(created.ok);
    return end(play(created.state, 'K'));
  };
  const older = finalGame('older', '2026-11-10'), latest = finalGame('latest', '2026-11-17');
  const records = [libraryRecord(older, backupJson(older), AT), libraryRecord(latest, backupJson(latest), AT)];
  const bindings = new Map([['older', 'ours'], ['latest', 'ours']]);
  const team = { teamId: 'ours', name: 'Us', scheduledGames: [] };
  // The latest Final was removed from this device; its accepted copy is in the sync cache (D-105).
  assert.equal(previousFinal(records.slice(0, 1), team, '2026-11-18', bindings)?.config.id, 'older', 'the library alone suggests an older game');
  assert.equal(previousFinal(records.slice(0, 1), team, '2026-11-18', bindings, { copies: new Map([['latest', latest]]) })?.config.id, 'latest');
  // The accepted copy stands in for this device's copy of the same game.
  const accepted = finalGame('latest', '2026-11-17');
  assert.deepEqual(previousFinal(records, team, '2026-11-18', bindings, { copies: new Map([['latest', accepted]]) })?.events.map(e => e.id), accepted.events.map(e => e.id));
  // A game the team has reopened is live in the record, so it is not the source even though this device's copy is Final (D-104).
  assert.equal(previousFinal(records, team, '2026-11-18', bindings, { lifecycleOf: id => id === 'latest' ? 'live' : 'final' })?.config.id, 'older');
  assert.equal(previousFinal(records, team, '2026-11-18', bindings, { lifecycleOf: id => id === 'latest' ? 'discarded' : null })?.config.id, 'older');
  // A copy dated after the new game, or not Final, is never the source.
  assert.equal(previousFinal([], team, '2026-11-16', bindings, { copies: new Map([['latest', latest]]) }), null);
});
