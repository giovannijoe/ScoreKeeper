// #148 (NEW-14, D-111, Requirement 39): one Take over confirmation built from the last accepted
// game_events.received_at. games.updated_at changes on authority actions, so it is never used.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { configHash } from '../../src/sync/canonical.ts';
import { createGame } from '../../src/domain/engine.ts';
import { confirmTakeOver, takeOverConfirmation, takeOverMessage } from '../../src/sync/takeOver.ts';
import { makeConfig, play } from '../v05/helpers.ts';

const KNOWN = "The scoring device's last play reached the team at 6:05 PM. Plays it recorded after that will not be added. They stay on that device, where they can be downloaded. Take over scoring on this device?";
const WITHOUT_TIME = "Plays it recorded after that will not be added. They stay on that device, where they can be downloaded. Take over scoring on this device?";
const ACCEPTED = '2026-12-31T18:05:00.000Z';

function scoredGame() {
  const r = createGame({ ...makeConfig(), id: 'take-over-game' });
  if (!r.ok) throw Error(r.error.message);
  return play(play(r.state, '1B'), 'K');
}

async function world() {
  const cloud = new FakeCloud();
  const owner = cloud.addUser('take-over-owner@example.com');
  const gateway = cloud.gateway(owner.id, 'owner-phone');
  assert.ok((await gateway.createTeam('take-over-team', 'Take Over Team')).ok);
  const game = scoredGame();
  assert.ok((await gateway.createGame('take-over-team', game.config)).ok);
  cloud.now = () => Date.parse(ACCEPTED);
  assert.ok((await gateway.appendEvents(game.config.id, 0, configHash(game.config), 1, game.events, null)).ok);
  return { cloud, owner, gateway, game };
}

test('the known-time message starts with the last accepted play sentence and keeps the full later-plays explanation', () => {
  assert.equal(takeOverMessage(ACCEPTED, () => '6:05 PM'), KNOWN);
  assert.equal(takeOverMessage(null), WITHOUT_TIME);
});

test('unknown and invalid times omit only the time sentence, without calling the formatter', () => {
  let calls = 0;
  const formatter = (iso: string) => { calls++; return `time(${iso})`; };
  assert.equal(takeOverMessage(null, formatter), WITHOUT_TIME);
  assert.equal(takeOverMessage('not-a-timestamp', formatter), WITHOUT_TIME);
  assert.equal(calls, 0, 'an invalid received_at is never rendered as a time');
});

test('lastAcceptedPlayAt returns the last accepted event received_at from FakeCloud', async () => {
  const { gateway, game } = await world();
  assert.equal(await gateway.lastAcceptedPlayAt(game.config.id), ACCEPTED);
  const rows = await gateway.gameEvents(game.config.id, 0);
  assert.equal(await gateway.lastAcceptedPlayAt(game.config.id), rows[rows.length - 1].received_at);
});

test('an offline or failed read still shows the later-plays explanation and the take-over question', async () => {
  const { cloud, gateway, game } = await world();
  cloud.offline = true;
  assert.equal(await takeOverConfirmation(gateway, game.config.id, () => '6:05 PM'), WITHOUT_TIME);
  assert.equal(await takeOverConfirmation(null, game.config.id, () => '6:05 PM'), WITHOUT_TIME);
  cloud.offline = false;
  assert.equal(await takeOverConfirmation(gateway, 'missing-game', () => '6:05 PM'), WITHOUT_TIME);
  let asked = '';
  const confirmed = await confirmTakeOver(gateway, game.config.id, message => { asked = message; return false; }, () => '6:05 PM');
  assert.equal(confirmed, false);
  assert.equal(asked, KNOWN);
});

test('a take-over changes games.updated_at but not the last accepted play time or its rendered message', async () => {
  const { cloud, owner, gateway, game } = await world();
  const updatedAtBefore = cloud.games.get(game.config.id)!.updated_at;
  const messageBefore = await takeOverConfirmation(gateway, game.config.id, () => '6:05 PM');
  assert.equal(messageBefore, KNOWN);
  cloud.now = () => Date.parse('2026-12-31T19:30:00.000Z');
  const otherDevice = cloud.gateway(owner.id, 'owner-tablet');
  const took = await otherDevice.takeOverScoring(game.config.id, 1);
  assert.ok(took.ok);
  const after = cloud.games.get(game.config.id)!;
  assert.notEqual(after.updated_at, updatedAtBefore, 'the authority action updates the game row');
  assert.equal(after.updated_at, '2026-12-31T19:30:00.000Z');
  assert.equal(await gateway.lastAcceptedPlayAt(game.config.id), ACCEPTED);
  assert.equal(await takeOverConfirmation(gateway, game.config.id, () => '6:05 PM'), messageBefore);
});