import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../../src/domain/engine.ts';
import { SEED_PROFILES } from '../../src/domain/profiles.ts';
import type { Team } from '../../src/domain/teams.ts';
import * as disk from '../../src/storage/persistence.ts';
import { configHash } from '../../src/sync/canonical.ts';
import { SyncEngine } from '../../src/sync/engine.ts';
import type { LocalData } from '../../src/sync/engine.ts';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { GatewayError } from '../../src/sync/gateway.ts';
import { SyncStore } from '../../src/sync/syncStore.ts';
import { makeConfig, play } from '../v05/helpers.ts';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';

const at = '2026-11-29T12:00:00.000Z';
const team = (teamId: string): Team => ({ teamId, name: 'Pioneers', createdAt: at, updatedAt: at, players: [{ id: 'player-1', name: 'Ann', number: '7', active: true }] });
const allow = () => true;
const failure = (kind: GatewayError['kind']) => (e: unknown) => e instanceof GatewayError && e.kind === kind;

function setup() {
  const clock = { now: 0 };
  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const cloud = new FakeCloud(), store = new SyncStore();
  const owner = cloud.addUser('owner@example.test'), other = cloud.addUser('other@example.test');
  const device = (userId: string, deviceId = 'device-one', deviceStore = store) => {
    const gateway = cloud.gateway(userId, deviceId);
    const local: LocalData = {
      activeGame: async () => (await disk.loadGame()).state, libraryGames: async () => [], importGames: async () => {}, replaceGame: async () => {},
      teams: async () => (await disk.accountTeamCopies(userId)).map(c => c.team), saveTeam: disk.saveTeam,
      profiles: async () => [...SEED_PROFILES], addProfile: async () => assert.fail('Team profiles must not enter device-wide storage.'),
      teamCopies: () => disk.accountTeamCopies(userId), saveCloudTeam: (t, expected) => disk.writeScopedTeam(t, { kind: 'cloud', userId, expected, allow }),
      beginTeamShare: t => deviceStore.knownTeamIds().then(ids => disk.writeScopedTeam(t, { kind: 'share', userId, allow }, ids)),
      completeTeamCreate: id => disk.completeTeamCreate(userId, id), gameAssignments: () => disk.gameTeamAssignments(userId),
      canOpenGame: async id => { const binding = await disk.gameTeamBinding(id); return !binding || binding.userId === userId; },
    };
    const ctx = { gateway, store: deviceStore, userId, now: () => at };
    return { engine: new SyncEngine({ ctx, local, now: () => clock.now }), gateway, ctx };
  };
  return { cloud, store, owner, other, device, clock };
}

test('offline create is account-bound and durable; lost create answer reuses the ID after rename and attaches the offline game unchanged', async () => {
  const w = setup(), id = 'pioneers';
  const a = w.device(w.owner.id), b = w.device(w.other.id);
  const legacy = team('legacy-local'), imported = team('imported');
  await disk.saveTeam(legacy); await disk.importDeviceTeams([imported], new Set(), allow);
  const t = team(id);
  w.cloud.offline = true;
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow }));
  const created = createGame({ ...makeConfig(), id: 'new-game' }); assert.ok(created.ok);
  const game = play(created.state, 'K');
  await disk.saveGame(game, 0, { userId: w.owner.id, teamId: t.teamId });
  await a.engine.syncNow();
  assert.equal(a.engine.snapshot().teams[0].status, 'offline');
  assert.equal(a.engine.snapshot().games[0].unsynced, 1);
  disk.resetDatabaseHandle();
  assert.equal((await disk.accountTeamCopies(w.owner.id))[0].createName, t.name);
  assert.deepEqual(await disk.gameTeamAssignments(w.other.id), new Map());
  assert.deepEqual((await disk.visibleTeams(null, new Set())).map(t => t.teamId).sort(), ['imported', 'legacy-local']);

  w.cloud.offline = false;
  await b.engine.syncNow(); assert.equal(w.cloud.teams.size, 0); assert.equal(w.cloud.games.size, 0);
  assert.equal(await b.engine.shareTeam(t).then(s => s?.includes('Nothing was sent')), true);
  const reopened = w.device(w.owner.id);
  const realCreate = reopened.gateway.createTeam.bind(reopened.gateway);
  reopened.gateway.createTeam = (...args) => { w.cloud.loseNextResponse = true; reopened.gateway.createTeam = realCreate; return realCreate(...args); };
  await reopened.engine.syncNow();
  assert.equal(w.cloud.teams.size, 1, 'server committed create despite lost response');
  assert.equal(w.cloud.games.size, 0, 'game waits for team create to finish');
  const revised = { ...t, name: 'Pioneers renamed', players: [{ ...t.players[0], number: '99' }] };
  assert.ok(await disk.writeScopedTeam(revised, { kind: 'edit', userId: w.owner.id, expected: t, allow }));
  const retry = w.device(w.owner.id);
  await retry.engine.syncNow(); await retry.engine.syncNow();
  assert.equal(retry.engine.snapshot().teams[0].status, 'cloud-saved');
  assert.equal((await disk.accountTeamCopies(w.owner.id))[0].createName, undefined);
  assert.equal(w.cloud.teams.size, 1); assert.equal(w.cloud.teams.get(id)?.name, revised.name);
  const record = (await retry.gateway.teamRecords(id)).players;
  assert.deepEqual(record.map(p => [p.player_id, p.number]), [['player-1', '99']]);
  assert.equal(w.cloud.games.size, 1); const uploaded = w.cloud.games.get(game.config.id)!;
  assert.equal(uploaded.team_id, id); assert.equal(uploaded.config_hash, configHash(game.config));
  assert.equal(uploaded.scorer_device_id, 'device-one'); assert.equal(uploaded.authority_epoch, 1);
  assert.deepEqual(uploaded.events.map(e => e.event_id), game.events.map(e => e.id));
  assert.equal((await retry.gateway.teamRecords(id)).profiles.length, 0, 'no device profiles are automatically published');
  assert.equal((await disk.listLibrary(w.other.id)).length, 0);
  assert.equal((await disk.listLibrary(w.owner.id)).length, 1);
  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const otherDevice = w.device(w.owner.id, 'tablet', new SyncStore('scorekeeper-tablet'));
  await otherDevice.engine.syncNow(); assert.equal(otherDevice.engine.snapshot().teams[0].status, 'cloud-saved');
  assert.equal(otherDevice.engine.gameRow(game.config.id)?.scorer_device_id, 'device-one');
});

test('same-device role downgrade, unknown membership and wrong team reject writes without deleting drafts or legacy copies', async () => {
  const w = setup(), a = w.device(w.owner.id), b = w.device(w.other.id), t = team('team-a');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow })); await a.engine.syncNow();
  const invitation = await a.gateway.createInvitation(t.teamId, w.other.email, 'scorer'); assert.ok(invitation.ok);
  assert.ok((await b.gateway.acceptInvitation(invitation.code)).ok); await b.engine.syncNow();
  const base = (await disk.accountTeamCopies(w.other.id))[0].team;
  assert.equal(b.engine.canEditShared(t.teamId), true);
  assert.equal(b.engine.canEditShared('team-b'), false);
  const g = createGame({ ...makeConfig(), id: 'owner-game' }); assert.ok(g.ok);
  await disk.saveGame(g.state, 0, { userId: w.owner.id, teamId: t.teamId });
  await a.engine.syncNow(); await b.engine.syncNow();
  const callsBefore = w.cloud.calls;
  const claim = await b.engine.becomeScorer('owner-game', 'claim');
  assert.ok('reason' in claim && claim.reason.includes('different account'));
  assert.equal(w.cloud.calls, callsBefore, 'authority cannot move when this browser cannot store the other account’s scorebook');
  const edit = { ...base, name: 'Saved by Scorer' };
  assert.ok(await disk.writeScopedTeam(edit, { kind: 'edit', userId: w.other.id, expected: base, allow: () => b.engine.canEditShared(t.teamId) }));
  await b.engine.syncNow(); assert.equal(w.cloud.teams.get(t.teamId)?.name, edit.name);
  w.cloud.offline = true;
  w.clock.now += 4 * 60 * 60 * 1000;
  assert.equal(await b.engine.verifyRosterEdit(t.teamId), true, 'a Scorer may stage roster changes after a long outage');
  disk.resetDatabaseHandle();
  const reopened = w.device(w.other.id, 'device-one', new SyncStore());
  await reopened.engine.syncNow();
  assert.equal(reopened.engine.role(t.teamId), null, 'offline storage never grants a remote role');
  assert.equal(reopened.engine.snapshot().teams[0].status, 'unverified');
  assert.equal(reopened.engine.canEditShared(t.teamId), true, 'the editor is available on a cold offline reopen');
  assert.equal(await reopened.engine.verifyRosterEdit(t.teamId), true);
  assert.equal(await reopened.engine.verifyTeamScoring(t.teamId), false, 'offline roster rights do not grant scoring authority');
  const queued = { ...edit, name: 'Saved offline' };
  assert.ok(await disk.writeScopedTeam(queued, { kind: 'edit', userId: w.other.id, expected: edit, allow: () => reopened.engine.canEditShared(t.teamId) }));
  await reopened.engine.syncNow();
  assert.equal(reopened.engine.snapshot().teams[0].status, 'offline');
  assert.equal(w.cloud.teams.get(t.teamId)?.name, edit.name);
  w.cloud.offline = false;
  await reopened.engine.syncNow();
  assert.equal(reopened.engine.snapshot().teams[0].status, 'cloud-saved');
  assert.equal(w.cloud.teams.get(t.teamId)?.name, queued.name, 'reconnect uploads after confirming the role again');

  w.cloud.offline = true;
  assert.equal(await reopened.engine.verifyRosterEdit(t.teamId), true);
  const refused = { ...queued, name: 'Keep this unshared' };
  assert.ok(await disk.writeScopedTeam(refused, { kind: 'edit', userId: w.other.id, expected: queued, allow: () => reopened.engine.canEditShared(t.teamId) }));
  w.cloud.offline = false;
  assert.ok((await a.gateway.changeRole(t.teamId, w.other.id, 'viewer')).ok);
  assert.equal(await b.engine.verifyRosterEdit(t.teamId), false, 'online edit rechecks the role');
  assert.equal(await disk.writeScopedTeam({ ...refused, name: 'Viewer edit' }, { kind: 'edit', userId: w.other.id, expected: refused, allow: () => b.engine.canEditShared(t.teamId) }), false);
  await b.engine.syncNow();
  assert.equal(b.engine.snapshot().teams.find(x => x.teamId === t.teamId)?.status, 'blocked');
  assert.equal(w.cloud.teams.get(t.teamId)?.name, queued.name);
  assert.equal((await disk.accountTeamCopies(w.other.id))[0].team.name, refused.name);
  w.cloud.offline = true;
  assert.equal(await reopened.engine.verifyRosterEdit(t.teamId), false, 'another tab’s confirmed downgrade wins even during an outage');
  const afterDowngrade = w.device(w.other.id, 'device-one', new SyncStore());
  await afterDowngrade.engine.syncNow();
  assert.equal(afterDowngrade.engine.snapshot().teams[0].status, 'blocked');
  assert.match(afterDowngrade.engine.snapshot().teams[0].problem ?? '', /role/);
  w.cloud.offline = false;
  await assert.rejects(b.gateway.savePlayers(t.teamId, []), failure('forbidden'));
  await assert.rejects(b.gateway.savePreset(t.teamId, 'take', 0, 'Preset', [], []), failure('forbidden'));
  await assert.rejects(b.gateway.updateTeam('team-b', 1, 'Other team', [], null), failure('forbidden'));
  const ids = await w.store.knownTeamIds();
  await disk.saveTeam({ ...t, name: 'Unattributed old copy' });
  assert.deepEqual(await disk.visibleTeams(null, ids), []);
  await assert.rejects(disk.importDeviceTeams([team('innocent'), t], ids, allow), /Nothing imported/);
  assert.equal((await disk.listTeams()).some(x => x.teamId === 'innocent'), false);
  assert.equal((await disk.listTeams())[0].name, 'Unattributed old copy', 'legacy copy preserved unchanged in storage');
});


test('another account cannot reuse an editor role; a successful omission revokes local staging and retains former-owner work', async () => {
  const w = setup(), a = w.device(w.owner.id), b = w.device(w.other.id), t = team('bound-team');
  const outsider = w.cloud.addUser('outsider@example.test');
  const otherTeam = team('unrelated-team');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow }));
  assert.ok(await disk.writeScopedTeam(otherTeam, { kind: 'create', userId: w.owner.id, allow }));
  await a.engine.syncNow();
  const invite = await a.gateway.createInvitation(t.teamId, w.other.email, 'owner'); assert.ok(invite.ok);
  assert.ok((await b.gateway.acceptInvitation(invite.code)).ok); await b.engine.syncNow();

  w.cloud.offline = true;
  assert.equal(await w.device(outsider.id).engine.verifyRosterEdit(t.teamId), false, 'same browser and team ID are not enough');
  assert.equal(await b.engine.verifyRosterEdit(otherTeam.teamId), false, 'owning one team does not grant local edits for another');
  assert.equal(await b.engine.verifyRosterEdit(t.teamId), true);
  const base = (await disk.accountTeamCopies(w.other.id))[0].team, queued = { ...base, name: 'Former owner draft' };
  assert.ok(await disk.writeScopedTeam(queued, { kind: 'edit', userId: w.other.id, expected: base, allow: () => b.engine.canEditShared(t.teamId) }));
  w.cloud.offline = false;
  assert.ok((await a.gateway.removeMember(t.teamId, w.other.id)).ok); await b.engine.syncNow();
  assert.equal(b.engine.snapshot().teams.find(x => x.teamId === t.teamId)?.status, 'blocked');
  assert.equal(w.cloud.teams.get(t.teamId)?.name, t.name);
  assert.equal((await disk.accountTeamCopies(w.other.id))[0].team.name, queued.name);
  assert.equal((await disk.accountTeamCopies(w.owner.id)).find(x => x.team.teamId === t.teamId)?.team.name, t.name);
  await w.store.clearCache(w.other.id);
  w.cloud.offline = true;
  const afterRemoval = w.device(w.other.id, 'device-one', new SyncStore());
  assert.equal(await afterRemoval.engine.verifyRosterEdit(t.teamId), false);
});
