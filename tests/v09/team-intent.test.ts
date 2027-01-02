import test from 'node:test';
import assert from 'node:assert/strict';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { libraryExportJson } from '../../src/domain/library.ts';
import { teamsExportJson } from '../../src/domain/teams.ts';
import { cloudLibrary, conflictExportJson, discardTarget, localGameWriteGuard, mayReadGame, readGameScope, readRosterShelf, saveCloudGame } from '../../src/storage/scopedAccess.ts';
import { createGame } from '../../src/domain/engine.ts';
import { SEED_PROFILES } from '../../src/domain/profiles.ts';
import type { Team } from '../../src/domain/teams.ts';
import * as disk from '../../src/storage/persistence.ts';
import { configHash } from '../../src/sync/canonical.ts';
import { SyncEngine } from '../../src/sync/engine.ts';
import type { LocalData } from '../../src/sync/engine.ts';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { GatewayError } from '../../src/sync/gateway.ts';
import { readableGameTeam, SyncStore } from '../../src/sync/syncStore.ts';
import { planStartState } from '../../src/domain/preparedGame.ts';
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
  const device = (userId: string, deviceId = 'device-one', deviceStore = store, signInId = `test-sign-in:${userId}`) => {
    const gateway = cloud.gateway(userId, deviceId);
    const local: LocalData = {
      activeGame: async () => { const state = (await disk.loadGame()).state; return state && await mayReadGame(userId, deviceStore, state.config.id, allow) ? state : null; },
      libraryGames: async () => (await disk.listLibrary(await readGameScope(userId, deviceStore))).flatMap(row => { const result = importBackup(row.json); return result.ok ? [result.state] : []; }),
      ...cloudLibrary(userId, deviceStore, allow),
      teams: async () => (await disk.accountTeamCopies(userId)).map(c => c.team), saveTeam: disk.saveTeam,
      profiles: async () => [...SEED_PROFILES], addProfile: async () => assert.fail('Team profiles must not enter device-wide storage.'),
      teamCopies: () => disk.accountTeamCopies(userId), saveCloudTeam: (t, expected) => disk.writeScopedTeam(t, { kind: 'cloud', userId, expected, allow }),
      beginTeamShare: t => deviceStore.knownTeamIds().then(ids => disk.writeScopedTeam(t, { kind: 'share', userId, allow }, ids)),
      completeTeamCreate: id => disk.completeTeamCreate(userId, id), gameAssignments: () => disk.gameTeamAssignments(userId),
      keepTeamOnDevice: async id => { const r = await disk.keepTeamOnDevice(userId, id, await deviceStore.knownTeamIds(), allow); return r.kept ? r.gameIds : null; },
      canOpenGame: (id, teamId) => disk.canInstallCloudGame(id, { userId, teamId }),
      adoptLegacyGames: refs => disk.adoptLegacyGameBindings(refs, allow),
      gameCopy: id => disk.readGameCopy(id),
      replaceGameCopy: async (id, json) => { try { if (json) await disk.captureArchive(json, 4, 'test'); await disk.releaseGameCopy(id, json, allow); return null; } catch (e) { return e instanceof Error ? e.message : 'failed'; } },
    };
    const ctx = { gateway, store: deviceStore, userId, now: () => at };
    return { engine: new SyncEngine({ ctx, local, signInId, now: () => clock.now }), gateway, ctx, local };
  };
  return { cloud, store, owner, other, device, clock };
}

test('#89: recovery cannot replace or remove a library copy that changed since it was checked', async () => {
  const w = setup();
  const binding = { userId: w.owner.id, teamId: 'recovery-team' };
  const original = makeGame('recovery-copy'), continued = play(original, 'K');
  await disk.saveGame(original, 0, binding);
  const expected = (await disk.readGameCopy(original.config.id))!.json;
  await disk.saveGame(continued, 1, binding);
  await disk.saveGame(makeGame('other-active'), 2);
  const current = (await disk.readGameCopy(original.config.id))!.json;
  await assert.rejects(disk.replaceLibraryGame(original, binding, allow, expected), /changed/);
  await assert.rejects(disk.releaseGameCopy(original.config.id, expected, allow, binding), /changed/);
  await assert.rejects(disk.releaseGameCopy(original.config.id, current, allow, { ...binding, userId: w.other.id }), /account or team/);
  assert.equal((await disk.readGameCopy(original.config.id))?.json, current);
  await disk.replaceLibraryGame(original, binding, allow, current);
  assert.equal((await disk.readGameCopy(original.config.id))?.json, expected);
  await disk.releaseGameCopy(original.config.id, expected, allow, binding);
  assert.equal(await disk.readGameCopy(original.config.id), null);
});

test('NEW-4: removal saves the hide before deletion and rolls it back on a failed write', async () => {
  const w = setup(), a = w.device(w.owner.id);
  const game = play(makeGame('remove-here'), 'K'), id = game.config.id;
  const binding = { userId: w.owner.id, teamId: 'remove-team' };
  await disk.saveGame(game, 0, binding);
  const hide = w.store.hideGame.bind(w.store);
  w.store.hideGame = async () => { throw Error('The hide write failed'); };
  await assert.rejects(a.engine.removeHere(id, async () => assert.fail('Deletion before a durable hide')), /hide write failed/);
  assert.deepEqual((await disk.loadGame()).state?.events, game.events);
  w.store.hideGame = hide;

  // A second database handle already sees the hide before the game transaction starts.
  const restarted = new SyncStore();
  await assert.rejects(a.engine.removeHere(id, async () => {
    assert.ok((await restarted.hiddenGames(w.owner.id)).has(id));
    assert.ok((await disk.readGameCopy(id))?.open);
    return disk.discardGame(id, 0); // another tab has a newer revision
  }), disk.StaleStorageError);
  assert.ok(!(await restarted.hiddenGames(w.owner.id)).has(id), 'normal sync resumes after the failed deletion');
  assert.deepEqual((await disk.loadGame()).state?.events, game.events);

  assert.equal(await a.engine.removeHere(id, () => disk.discardGame(id, 1)), 2);
  disk.resetDatabaseHandle(); // the process can restart before any library refresh or sync notification
  const after = new SyncStore();
  assert.ok((await after.hiddenGames(w.owner.id)).has(id));
  assert.ok(!(await after.hiddenGames(w.other.id)).has(id));
  assert.equal((await disk.loadGame()).state, null);
  assert.equal((await disk.readGameCopy(id))?.json, '', 'the binding remains but the game bytes are gone');
});

/** The actual game binding, IndexedDB transaction and scoped library, including a cold start. */
async function preparedFixture() {
  const w = setup(), userId = w.owner.id, teamId = 'team-prepared', a = w.device(userId);
  const plan = { id: 'plan', opponent: 'Owls', date: '2026-12-30', time: '', side: 'away' as const,
    profileId: 'seed-generic', profileVersion: 1, lineup: ['player-1'], bench: [], notAttending: [], status: 'scheduled' as const };
  assert.ok(await disk.writeScopedTeam({ ...team(teamId), scheduledGames: [plan] }, { kind: 'create', userId, allow }));
  await a.engine.syncNow();
  const row = () => w.cloud.scheduled.get(teamId)!.get(plan.id)!;
  assert.equal(row().status, 'scheduled');
  const game = createGame({ ...makeConfig(), id: 'local', opponent: plan.opponent, date: plan.date, side: plan.side });
  assert.ok(game.ok);
  const initial = game.state, scored = play(play(initial, 'BB'), 'K');
  const binding = { userId, teamId, prepared: { planId: plan.id, link: 'pending' as const } };
  const restart = () => w.device(userId);
  return { ...w, a, userId, teamId, plan, row, initial, scored, binding, restart };
}

test('#94: failed initial transaction, Retry and a lost start response retain one scheduled identity across restart', async () => {
  const w = await preparedFixture();
  await assert.rejects(disk.saveGame(w.initial, 0, w.binding, () => false));
  assert.equal(await disk.gameTeamBinding('local'), undefined);
  assert.equal((await disk.loadGame()).state, null);
  assert.deepEqual(await disk.listLibrary(), []);
  await w.a.engine.syncNow();
  assert.equal(w.cloud.games.size, 0);
  await disk.saveGame(w.initial, 0, w.binding);
  await assert.rejects(disk.saveGame({ ...w.initial, config: { ...w.initial.config, id: 'second' } }, 1, w.binding), /already exists/);
  assert.equal(await disk.gameTeamBinding('second'), undefined);
  await disk.saveGame(w.scored, 1, w.binding);
  const link = w.a.gateway.startScheduledGame.bind(w.a.gateway);
  w.a.gateway.startScheduledGame = (...args) => { w.cloud.loseNextResponse = true; return link(...args); };
  await w.a.engine.syncNow();
  assert.equal(w.row().started_game_id, 'local');
  assert.equal((await disk.gameTeamBinding('local'))?.prepared?.link, 'pending');
  assert.equal(w.cloud.games.get('local')?.version, 0);
  const b = w.restart();
  await b.engine.syncNow();
  await b.engine.syncNow();
  assert.equal(w.row().started_game_id, 'local');
  assert.deepEqual([...w.cloud.games.keys()], ['local']);
  assert.equal((await disk.gameTeamBinding('local'))?.prepared?.link, 'linked');
  assert.deepEqual(w.cloud.games.get('local')!.events.map(e => e.event_id), w.scored.events.map(e => e.id));
  assert.equal((await w.store.getAck(w.userId, 'local'))?.ackVersion, 2);
  assert.equal(b.engine.snapshot().games.find(g => g.gameId === 'local')?.status, 'cloud-saved');
  assert.deepEqual(b.engine.snapshot().conflicts, []);
});

test('#94: a declined team marker write and missing Setup receipt cannot lose the offline start', async () => {
  const w = await preparedFixture();
  await disk.saveGame(w.scored, 0, w.binding);
  let attempted = false;
  w.a.local.saveCloudTeam = async () => { attempted = true; return false; };
  w.cloud.offline = true;
  assert.deepEqual(await w.a.engine.startScheduledGame(w.teamId, w.plan.id, w.scored.config), { kind: 'offline' });
  assert.ok(attempted);
  assert.equal((await w.a.local.teams())[0].scheduledGames![0].pendingStartGameId, undefined);
  assert.deepEqual(await w.device(w.other.id).local.preparedStarts!.list(), []);
  assert.equal(await w.device(w.other.id).local.preparedStarts!.change('local', w.teamId, w.binding.prepared,
    { planId: w.plan.id, link: 'detached' }), false);
  w.cloud.offline = false;
  const b = w.restart();
  await b.engine.syncNow();
  assert.deepEqual([...w.cloud.games.keys()], ['local']);
  assert.equal(w.row().started_game_id, 'local');
  assert.deepEqual(w.cloud.games.get('local')!.events.map(e => e.event_id), w.scored.events.map(e => e.id));
  assert.deepEqual(b.engine.snapshot().conflicts, []);
  assert.deepEqual((await disk.loadGame()).state?.events, w.scored.events);
});

test('#94: upgrade a pending team marker without adopting a device-only Setup receipt or interrupting sync', async () => {
  const w = await preparedFixture();
  const guest = createGame({ ...makeConfig(), id: 'guest' });
  assert.ok(guest.ok);
  await disk.saveGame(guest.state, 0, undefined, allow, 'device-team');
  await disk.saveGame(w.scored, 1, { userId: w.userId, teamId: w.teamId });
  const [team] = await w.a.local.teams();
  assert.ok(await w.a.local.saveCloudTeam!({ ...team, scheduledGames: [{ ...w.plan, pendingStartGameId: 'local' }] }, team));
  w.a.local.legacyStarts = () => [{ gameId: 'guest', teamId: 'device-team', prepared: w.binding.prepared }];
  await w.a.engine.syncNow();
  assert.equal(await disk.gameTeamBinding('guest'), undefined);
  assert.equal(w.row().started_game_id, 'local');
  assert.deepEqual([...w.cloud.games.keys()], ['local']);
  assert.equal((await disk.gameTeamBinding('local'))?.prepared?.link, 'linked');
  assert.equal(w.cloud.games.get('local')?.version, 2);
});

test('#94: contradictory legacy receipts cannot choose a plan or share a game automatically', async () => {
  const w = await preparedFixture();
  await disk.saveGame(w.scored, 0, { userId: w.userId, teamId: w.teamId });
  w.a.local.legacyStarts = () => [w.plan.id, 'different-plan'].map(planId =>
    ({ teamId: w.teamId, gameId: 'local', prepared: { planId, link: 'pending' } }));
  await w.a.engine.syncNow();
  const b = w.restart();
  await b.engine.syncNow();
  assert.equal((await disk.gameTeamBinding('local'))?.prepared?.reason, 'AMBIGUOUS');
  assert.match((await b.engine.resolvePreparedStart('local', 'retry'))!, /conflicting schedule links/);
  assert.deepEqual([...w.cloud.games.keys()], []);
  assert.equal(w.row().started_game_id, null);
  assert.deepEqual((await disk.loadGame()).state?.events, w.scored.events);
});

test('#94: a game saved after a sync round listed starts is checked again before upload', async () => {
  const w = await preparedFixture();
  // Hold this round's listings at the previous snapshot. Per-game reads still see the committed save.
  const starts = w.a.local.preparedStarts!;
  const before = await starts.list();
  starts.list = async () => before;
  await disk.saveGame(w.scored, 0, w.binding);
  await w.a.engine.syncNow();
  assert.deepEqual([...w.cloud.games.keys()], []);
  assert.equal(await w.store.getAck(w.userId, 'local'), null);
  assert.equal(w.row().started_game_id, null);
  await w.restart().engine.syncNow();
  assert.equal(w.row().started_game_id, 'local');
  assert.deepEqual([...w.cloud.games.keys()], ['local']);
  assert.equal(w.cloud.games.get('local')?.version, 2);
});

test('#94: a v1.2.2 refusal takes precedence over an older pending marker and survives losing both', async () => {
  const w = await preparedFixture();
  await disk.saveGame(w.scored, 0, { userId: w.userId, teamId: w.teamId });
  const [team] = await w.a.local.teams();
  assert.ok(await w.a.local.saveCloudTeam!({ ...team, scheduledGames: [{ ...w.plan, pendingStartGameId: 'local' }] }, team));
  const refused = { planId: w.plan.id, link: 'refused' as const, reason: 'INVALID' };
  w.a.local.legacyStarts = () => [{ gameId: 'local', teamId: w.teamId, prepared: refused }];
  await w.a.engine.syncNow();
  assert.equal((await w.a.local.teams())[0].scheduledGames![0].pendingStartGameId, undefined);
  const b = w.restart();
  await b.engine.syncNow();
  assert.deepEqual((await disk.gameTeamBinding('local'))?.prepared, refused);
  assert.equal(b.engine.snapshot().games.find(g => g.gameId === 'local')?.status, 'conflict');
  assert.equal(w.row().started_game_id, null);
  assert.deepEqual([...w.cloud.games.keys()], []);
  assert.deepEqual((await disk.loadGame()).state?.events, w.scored.events);
});

for (const cancel of [false, true]) test('#94: ' + (cancel ? 'cancelled' : 'edited') + ' plan never uploads unlinked, even with an assignment and acknowledgement', async () => {
  const w = await preparedFixture();
  await disk.saveGame(w.scored, 0, w.binding);
  await w.store.assignGame(w.userId, 'local', w.teamId);
  await w.store.advanceAck(w.userId, { gameId: 'local', teamId: w.teamId, ackVersion: 0, ackHash: 'stale', epoch: 1 });
  assert.ok((await w.a.gateway.saveScheduledGame(w.teamId, w.plan.id, w.row().row_version, { ...w.plan, date: '2026-12-31' }, cancel)).ok);
  w.a.local.saveCloudTeam = async () => false;
  await w.a.engine.syncNow();
  const b = w.restart();
  await b.engine.syncNow();
  assert.deepEqual([...w.cloud.games.keys()], []);
  assert.equal(w.row().started_game_id, null);
  const saved = (await disk.gameTeamBinding('local'))?.prepared;
  assert.equal(saved?.link, 'refused');
  assert.equal(saved?.reason, cancel ? 'PLAN_CANCELLED' : 'INVALID');
  assert.equal(b.engine.snapshot().games.find(g => g.gameId === 'local')?.status, 'conflict');
  assert.deepEqual((await disk.loadGame()).state?.events, w.scored.events);
  if (cancel) {
    assert.equal(await b.engine.resolvePreparedStart('local', 'unscheduled'), null);
  } else {
    assert.ok((await b.gateway.saveScheduledGame(w.teamId, w.plan.id, w.row().row_version, w.plan)).ok);
    assert.equal(await b.engine.resolvePreparedStart('local', 'retry'), null);
  }
  await w.restart().engine.syncNow();
  assert.equal(w.row().started_game_id, cancel ? null : 'local');
  assert.deepEqual([...w.cloud.games.keys()], ['local']);
  assert.deepEqual(w.cloud.games.get('local')!.events.map(e => e.event_id), w.scored.events.map(e => e.id));
});

test('#94: a delayed start cannot leak an empty or scored game through concurrent sync when another device wins', async () => {
  const w = await preparedFixture();
  await disk.saveGame(w.initial, 0, w.binding);
  const start = w.a.gateway.startScheduledGame.bind(w.a.gateway);
  let release!: () => void;
  const delayed = new Promise<void>(done => { release = done; });
  let called!: () => void;
  const sent = new Promise<void>(done => { called = done; });
  w.a.gateway.startScheduledGame = async (...args) => { called(); await delayed; return start(...args); };
  const slow = w.a.engine.syncNow();
  await sent;
  const other = w.cloud.gateway(w.userId, 'other-device');
  assert.ok((await other.startScheduledGame(w.teamId, w.plan.id, 'other-device', { ...w.initial.config, id: 'winner' })).ok);
  await disk.saveGame(w.scored, 1, w.binding);
  const tab = w.restart();
  await tab.engine.syncNow();
  assert.deepEqual([...w.cloud.games.keys()], ['winner']);
  release();
  await slow;
  const b = w.restart();
  await b.engine.syncNow();
  assert.equal(w.row().started_game_id, 'winner');
  assert.deepEqual([...w.cloud.games.keys()], ['winner']);
  assert.equal(b.engine.snapshot().conflicts.length, 1);
  const c = b.engine.snapshot().conflicts[0];
  assert.equal(c.case, 'C6');
  assert.equal(c.gameId, 'winner');
  assert.deepEqual(JSON.parse(c.json).events, w.scored.events);
  assert.deepEqual((await disk.loadGame()).state?.events, w.scored.events);
  assert.equal(await w.store.getAck(w.userId, 'local'), null);
});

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
  const invitation = await a.gateway.createInvitation(t.teamId, w.other.email, 'co_captain'); assert.ok(invitation.ok); // v0.9.4: an editor is a Co-Captain
  assert.ok((await b.gateway.acceptInvitation(invitation.code)).ok); await b.engine.syncNow();
  const base = (await disk.accountTeamCopies(w.other.id))[0].team;
  assert.equal(b.engine.canEditShared(t.teamId), true);
  assert.equal(b.engine.canEditShared('team-b'), false);
  const g = createGame({ ...makeConfig(), id: 'owner-game' }); assert.ok(g.ok);
  await disk.saveGame(g.state, 0, { userId: w.owner.id, teamId: t.teamId });
  await a.engine.syncNow(); await b.engine.syncNow();
  const callsBefore = w.cloud.calls;
  const claim = await b.engine.becomeScorer('owner-game', 'claim');
  assert.ok('reason' in claim && claim.reason.includes('separate copy') && claim.foreignCopy === true);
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
  // D-81 (#96), starting only: a role verified earlier in this sign-in session lets the member start a new team game offline,
  // after any wait. The start is provisional; uploads still need the server's live role (scoring authority above is unchanged).
  assert.equal(await reopened.engine.verifyTeamStart(t.teamId), true, 'D-81: the last verified Co-Captain role starts a game offline after four hours');
  assert.equal(reopened.engine.role(t.teamId), null, 'D-81 grants no remote role for uploads');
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
  assert.equal(await reopened.engine.verifyTeamStart(t.teamId), false, 'D-81: a role the server removed ends the start allowance, and a Viewer never has it');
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


test('D-81 (#96): a Scorer starts offline after two minutes under the role verified in this sign-in session; signing out ends it', async () => {
  const w = setup(), a = w.device(w.owner.id), t = team('start-team');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow })); await a.engine.syncNow();
  const invitation = await a.gateway.createInvitation(t.teamId, w.other.email, 'scorer'); assert.ok(invitation.ok);
  const never = w.device(w.other.id, 'device-two', new SyncStore('scorekeeper-never'));
  assert.ok((await never.gateway.acceptInvitation(invitation.code)).ok);
  w.cloud.offline = true;
  assert.equal(await never.engine.verifyTeamStart(t.teamId), false, 'a role never verified on this device does not start a game offline');
  w.cloud.offline = false;
  const b = w.device(w.other.id);
  await b.engine.syncNow();
  assert.equal(await b.engine.verifyTeamStart(t.teamId), true, 'online, the live Scorer role starts a game');
  w.cloud.offline = true;
  w.clock.now += 2 * 60 * 1000;
  assert.equal(await b.engine.verifyTeamScoring(t.teamId), false, 'the fresh-role scoring check still expires after 30 seconds');
  assert.equal(await b.engine.verifyTeamStart(t.teamId), true, 'D-81: two minutes offline, the start is still allowed');
  const cold = w.device(w.other.id);
  assert.equal(await cold.engine.verifyTeamStart(t.teamId), true, 'D-81: a cold offline launch in the same sign-in session starts too');
  assert.equal(await cold.engine.verifyTeamStart('another-team'), false, 'never for a team without a verified role');
  const nextSignIn = w.device(w.other.id, 'device-one', w.store, 'different-sign-in');
  const cached = await w.store.rosterRoles(w.other.id);
  assert.equal(cached.roles.get(t.teamId), 'scorer');
  assert.equal(nextSignIn.engine.startRole(t.teamId, cached), null, 'the new sign-in cannot use an earlier sign-in’s allowance');
  assert.equal(await nextSignIn.engine.verifyTeamStart(t.teamId), false, 'D-81: signing out ends the allowance');
  w.cloud.offline = false;
  await nextSignIn.engine.syncNow();
  assert.equal(await nextSignIn.engine.verifyTeamStart(t.teamId), true, 'signing in again and verifying the role restores it');
  assert.ok((await a.gateway.changeRole(t.teamId, w.other.id, 'viewer')).ok);
  await nextSignIn.engine.syncNow();
  w.cloud.offline = true;
  assert.equal(await nextSignIn.engine.verifyTeamStart(t.teamId), false, 'D-81: a Viewer never gets the allowance');
});

test('#96: a Viewer can recover a refused scheduled start as a file, and scoring access restores the original link', async () => {
  const w = await preparedFixture();
  const invitation = await w.a.gateway.createInvitation(w.teamId, w.other.email, 'scorer');
  assert.ok(invitation.ok);
  const scorer = w.device(w.other.id, 'role-switch');
  assert.ok((await scorer.gateway.acceptInvitation(invitation.code)).ok);
  await scorer.engine.syncNow();
  await disk.saveGame(w.scored, 0, { ...w.binding, userId: w.other.id });
  assert.ok((await w.a.gateway.changeRole(w.teamId, w.other.id, 'viewer')).ok);
  await scorer.engine.syncNow();
  const visible = scorer.engine.snapshot().games.find(g => g.gameId === 'local');
  assert.equal(visible?.scoringAccessLost, true);
  assert.equal(visible?.unsynced, 2);
  assert.deepEqual((await disk.loadGame()).state?.events, w.scored.events);
  assert.deepEqual([...w.cloud.games.keys()], []);
  assert.equal(w.row().started_game_id, null);
  const file = await scorer.engine.unsyncedGameFile('local', w.teamId);
  assert.ok(file);
  const downloaded = importBackup(file);
  assert.ok(downloaded.ok);
  assert.deepEqual(downloaded.state.events, w.scored.events);
  assert.equal(await scorer.engine.unsyncedGameFile('local', 'different-team'), null);
  assert.ok(await scorer.engine.resolvePreparedStart('local', 'unscheduled'), 'a viewer cannot share the game');
  assert.ok(await scorer.engine.resolvePreparedStart('local', 'retry'), 'a viewer cannot retry a team write');

  assert.ok((await w.a.gateway.removeMember(w.teamId, w.other.id)).ok);
  await scorer.engine.syncNow();
  assert.equal(scorer.engine.snapshot().games.some(g => g.gameId === 'local'), false);
  assert.equal(await scorer.engine.unsyncedGameFile('local', w.teamId), null);
  assert.deepEqual((await disk.loadGame()).state?.events, w.scored.events);
  assert.deepEqual([...w.cloud.games.keys()], []);

  const restored = await w.a.gateway.createInvitation(w.teamId, w.other.email, 'scorer');
  assert.ok(restored.ok);
  assert.ok((await scorer.gateway.acceptInvitation(restored.code)).ok);
  const cold = w.device(w.other.id, 'role-switch');
  await cold.engine.syncNow();
  assert.equal(w.row().started_game_id, 'local');
  assert.deepEqual([...w.cloud.games.keys()], ['local']);
  assert.deepEqual(w.cloud.games.get('local')!.events.map(e => e.event_id), w.scored.events.map(e => e.id));
  assert.equal(cold.engine.snapshot().games.find(g => g.gameId === 'local')?.status, 'cloud-saved');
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

const makeGame = (id: string) => {
  const result = createGame({ ...makeConfig(), id });
  assert.ok(result.ok);
  return play(result.state, 'K');
};

async function exportedGames(store: SyncStore, userId: string | null) {
  return JSON.parse(libraryExportJson(await disk.listLibrary(await readGameScope(userId, store)), at)).games.map((g: { gameId: string }) => g.gameId).sort();
}

test('team download and claim persist account/team provenance; game exports leave local-only games available', async () => {
  const w = setup(), a = w.device(w.owner.id), t = team('team-cloud'), game = makeGame('downloaded'), local = makeGame('local-only');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow })); await a.engine.syncNow();
  const invitation = await a.gateway.createInvitation(t.teamId, w.other.email, 'scorer');
  assert.ok(invitation.ok);
  const b = w.device(w.other.id, 'tablet');
  assert.ok((await b.gateway.acceptInvitation(invitation.code)).ok);
  await disk.saveGame(game, 0, { userId: w.owner.id, teamId: t.teamId }); await a.engine.syncNow();
  assert.equal(await a.engine.release(game.config.id), null);

  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const tabletStore = new SyncStore(), tablet = w.device(w.other.id, 'tablet', tabletStore);
  await disk.saveGame(local, 0); await tablet.engine.syncNow();
  const binding = await disk.gameTeamBinding(game.config.id);
  assert.equal(binding?.userId, w.other.id);
  assert.equal(binding?.teamId, t.teamId);
  assert.equal(binding?.upload, false, 'a teammate download is not a scoring assignment');
  assert.deepEqual(await exportedGames(tabletStore, w.other.id), ['downloaded', 'local-only']);
  for (const userId of [w.owner.id, null]) {
    assert.deepEqual(await exportedGames(tabletStore, userId), ['local-only']);
    assert.equal(await mayReadGame(userId, tabletStore, game.config.id, allow), false);
  }
  const latest = await tablet.engine.latest(game.config.id); if (!latest.ok) throw new Error(`not opened: ${latest.reason}`);
  assert.equal(await saveCloudGame(latest.state, 1, latest.source, w.other.id, tabletStore, allow), 2);
  assert.equal((await disk.loadGame()).state?.config.id, game.config.id);
  const claim = await tablet.engine.becomeScorer(game.config.id, 'claim'); assert.ok('state' in claim);
  assert.equal(await saveCloudGame(claim.state, 2, claim.source, w.other.id, tabletStore, allow), 3);
  assert.equal((await disk.gameTeamBinding(game.config.id))?.upload, true);
  assert.deepEqual(await exportedGames(tabletStore, null), ['local-only']);
  assert.equal(await mayReadGame(w.other.id, tabletStore, game.config.id, allow), true);
});

test('v0.9.0 acknowledgements and assignments bind old games on offline reopen without rewriting scorebooks', async () => {
  const w = setup(), a = w.device(w.owner.id), id = 'old-team';
  const local = makeGame('device'), assigned = makeGame('assigned'), acked = makeGame('acked'), ambiguous = makeGame('ambiguous');
  for (const [revision, game] of [local, ambiguous, assigned, acked].entries()) await disk.saveGame(game, revision);
  await w.store.assignGame(w.owner.id, assigned.config.id, id);
  await w.store.advanceAck(w.owner.id, { gameId: acked.config.id, teamId: id, ackVersion: 1, ackHash: 'old-ack', epoch: 1 });
  await w.store.assignGame(w.owner.id, ambiguous.config.id, id);
  await w.store.assignGame(w.other.id, ambiguous.config.id, id);
  assert.deepEqual(await exportedGames(w.store, null), ['device']);
  const before = await disk.loadGame(), all = (await disk.listLibrary()).map(r => r.json);
  w.cloud.offline = true; await a.engine.syncNow();
  assert.equal(a.engine.snapshot().membership.version, 0, 'network failure is not a membership confirmation');
  assert.equal((await disk.gameTeamBinding(assigned.config.id))?.userId, w.owner.id);
  assert.equal((await disk.gameTeamBinding(acked.config.id))?.teamId, id);
  assert.equal(await disk.gameTeamBinding(ambiguous.config.id), undefined, 'conflicting durable references are not guessed');
  assert.deepEqual(await disk.loadGame(), before);
  assert.deepEqual((await disk.listLibrary()).map(r => r.json), all);
  assert.deepEqual(await exportedGames(w.store, w.owner.id), ['device'], 'provenance without confirmed membership grants no read');
  const confirmed = await w.store.beginRosterRoleCheck(w.owner.id);
  await w.store.confirmRosterRoles(w.owner.id, confirmed, [[id, 'scorer']]);
  assert.deepEqual(await exportedGames(w.store, w.owner.id), ['acked', 'assigned', 'device'], 'last-confirmed membership permits offline reads');
  assert.deepEqual(await exportedGames(w.store, w.other.id), ['device']);
  assert.deepEqual(await exportedGames(w.store, null), ['device']);
});

test('confirmed removal hides scoped rosters, games and exports without dropping originating pending edits', async () => {
  const w = setup(), a = w.device(w.owner.id), b = w.device(w.other.id), t = team('removed-team'), local = team('local-team');
  await disk.saveTeam(local);
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow })); await a.engine.syncNow();
  const invite = await a.gateway.createInvitation(t.teamId, w.other.email, 'co_captain'); assert.ok(invite.ok); // v0.9.4: a pending roster edit needs Co-Captain
  assert.ok((await b.gateway.acceptInvitation(invite.code)).ok); await b.engine.syncNow();
  const game = makeGame('scoped-game');
  await disk.saveGame(game, 0, { userId: w.other.id, teamId: t.teamId });
  const original = (await disk.accountTeamCopies(w.other.id))[0].team;
  const pending = { ...original, name: 'Pending roster', players: [{ ...original.players[0], name: 'Pending player' }] };
  w.cloud.offline = true;
  assert.ok(await disk.writeScopedTeam(pending, { kind: 'edit', userId: w.other.id, expected: original, allow: () => b.engine.canEditShared(t.teamId) }));
  await b.engine.syncNow();
  assert.deepEqual((await readRosterShelf(w.other.id, w.store)).teams.map(t => t.teamId).sort(), ['local-team', 'removed-team']);
  assert.deepEqual(await exportedGames(w.store, w.other.id), ['scoped-game']);
  w.cloud.offline = false;
  assert.ok((await a.gateway.removeMember(t.teamId, w.other.id)).ok);
  assert.equal(await b.engine.verifyRosterEdit(t.teamId), false, 'a successful live refresh with omission removes access');
  const shelf = await readRosterShelf(w.other.id, w.store);
  assert.deepEqual(shelf.teams, [local]);
  assert.doesNotMatch(teamsExportJson(shelf.teams, at), /Pending roster|Pending player|removed-team/);
  assert.deepEqual(await exportedGames(w.store, w.other.id), []);
  assert.equal(await mayReadGame(w.other.id, w.store, game.config.id, allow), false);
  assert.equal(await b.engine.localGame(game.config.id), null);
  assert.deepEqual((await disk.accountTeamCopies(w.other.id)).map(c => c.team), [pending]);
  assert.equal(w.cloud.teams.get(t.teamId)?.name, t.name);
  assert.equal(backupJson((await disk.loadGame()).state!), backupJson(game));
  w.cloud.offline = true;
  const reopen = new SyncStore();
  const snapshots: (Awaited<ReturnType<SyncStore['rosterRoles']>> | null)[] = [];
  const watcher = reopen.watchRosterRoles(w.other.id, snapshot => snapshots.push(snapshot));
  try {
    assert.equal(snapshots.length, 0, 'a cold tab has no durable snapshot yet');
    assert.equal(readableGameTeam(undefined, t.teamId), false);
    assert.equal(readableGameTeam({ version: 0, roles: new Map(), seen: new Set() }, t.teamId), false);
    await watcher.reload();
    assert.ok(snapshots[0]?.version && snapshots[0].seen.has(t.teamId));
    assert.equal(readableGameTeam(snapshots[0], t.teamId), false, 'offline reopen loads the confirmed removal');
    assert.equal(await mayReadGame(w.other.id, reopen, game.config.id, allow), false);
  } finally { watcher.close(); }
  assert.deepEqual((await readRosterShelf(w.other.id, reopen)).teams, [local]);
  assert.deepEqual(await exportedGames(reopen, w.other.id), []);
});

test('local scorebook writes survive a pending team gaining authority, but not a downgrade, removal or account switch', async () => {
  const w = setup(), t = team('just-queued'), userId = w.owner.id;
  const binding = { userId, teamId: t.teamId };
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId, allow }));
  let current: string | null = userId;
  let live = await w.store.rosterRoles(userId);
  const prepare = (account: string | null) => localGameWriteGuard(account, w.store, binding, () => current === account, () => live);
  const pending = await prepare(userId);
  assert.equal(pending(), true, 'a freshly queued team can stage its scorebook');
  assert.equal((await prepare(w.other.id))(), false, 'a pending team is not transferable');
  const confirm = async (roles: Parameters<SyncStore['confirmRosterRoles']>[2]) => w.store.confirmRosterRoles(userId, await w.store.beginRosterRoleCheck(userId), roles);
  await confirm([['unrelated', 'viewer'], [t.teamId, 'owner']]);
  await disk.completeTeamCreate(userId, t.teamId);
  const authorized = await prepare(userId);
  assert.equal(authorized(), true, 'durable owner takes precedence over an older rendering snapshot');
  live = await confirm([[t.teamId, 'scorer']]);
  assert.equal(pending(), true);
  const game = makeGame('just-queued-game');
  assert.equal(await disk.saveGame(game, 0, binding, authorized), 1);
  live = await confirm([[t.teamId, 'viewer']]);
  assert.equal(pending(), false, 'a pending receipt cannot renew scoring authority');
  await assert.rejects(disk.saveGame(play(game, 'K'), 1, binding, authorized), /access changed/);
  live = await confirm([]);
  assert.equal(authorized(), false);
  assert.equal((await prepare(userId))(), false);
  assert.equal(await mayReadGame(userId, w.store, game.config.id, allow), false);
  live = await confirm([[t.teamId, 'owner']]);
  current = null;
  await assert.rejects(disk.saveGame(play(game, 'K'), 1, binding, authorized), /access changed/);
  assert.equal((await disk.loadGame()).revision, 1);
});

test('team sync keeps a local scoring receipt from registration through confirmed ownership', async () => {
  const w = setup(), userId = w.owner.id, a = w.device(userId), t = team('handoff');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId, allow }));
  const binding = { userId, teamId: t.teamId }, game = makeGame('handoff-game');
  const prepare = () => localGameWriteGuard(userId, w.store, binding, allow, () => a.engine.snapshot().membership);
  const upload = a.gateway.savePlayers.bind(a.gateway), list = a.gateway.listTeams.bind(a.gateway);
  let savedDuringUpload = false, checkedBeforeConfirmation = false;
  a.gateway.savePlayers = async (...args) => {
    assert.ok((await w.store.knownTeamIds()).has(t.teamId), 'registration has already made the team known');
    assert.equal((await w.store.rosterRoles(userId)).roles.get(t.teamId), undefined);
    const c = await w.store.addConflict({ userId, teamId: t.teamId, gameId: null, case: 'record', createdAt: at, detail: 'Team record collision', json: '{}' });
    assert.equal((await prepare())(), false, 'a known roster conflict blocks receipt-based scoring');
    await w.store.removeConflict(c.id);
    assert.equal(await disk.saveGame(game, 0, binding, await prepare()), 1);
    assert.equal(await mayReadGame(userId, w.store, game.config.id, allow), false, 'the write receipt does not expand export access');
    savedDuringUpload = true;
    return upload(...args);
  };
  a.gateway.listTeams = async () => {
    const rows = await list();
    if (savedDuringUpload && !checkedBeforeConfirmation) {
      assert.equal((await w.store.rosterRoles(userId)).roles.get(t.teamId), undefined);
      assert.equal((await disk.accountTeamCopies(userId))[0].createName, t.name, 'the receipt still exists before role confirmation');
      checkedBeforeConfirmation = true;
    }
    return rows;
  };
  await a.engine.syncNow();
  assert.ok(savedDuringUpload && checkedBeforeConfirmation);
  assert.equal((await w.store.rosterRoles(userId)).roles.get(t.teamId), 'owner');
  assert.equal((await disk.accountTeamCopies(userId))[0].createName, undefined);
  assert.ok(w.cloud.games.has(game.config.id));
  const changes: Parameters<SyncStore['confirmRosterRoles']>[2][] = [[[t.teamId, 'viewer']], []];
  for (const roles of changes) {
    await w.store.confirmRosterRoles(userId, await w.store.beginRosterRoleCheck(userId), roles);
    assert.equal((await prepare())(), false);
  }
});

test('only a membership check started after registration can revoke a receipt before the first owner snapshot', async () => {
  const w = setup(), userId = w.owner.id, a = w.device(userId), t = team('pre-owner-removal');
  const confirmer = new SyncStore();
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId, allow }));
  const binding = { userId, teamId: t.teamId };
  let newest: Awaited<ReturnType<SyncStore['rosterRoles']>> | undefined;
  const prepare = () => localGameWriteGuard(userId, w.store, binding, allow, () => newest);
  assert.equal((await prepare())(), true, 'offline creation needs no membership check');
  const create = a.gateway.createTeam.bind(a.gateway), upload = a.gateway.savePlayers.bind(a.gateway);
  let preRegistrationCheck: number | undefined, exercised = false;
  a.gateway.createTeam = async (...args) => {
    preRegistrationCheck = await confirmer.beginRosterRoleCheck(userId);
    return create(...args);
  };
  a.gateway.savePlayers = async (...args) => {
    assert.ok(preRegistrationCheck !== undefined);
    newest = await confirmer.confirmRosterRoles(userId, preRegistrationCheck, []);
    assert.equal(newest.seen.has(t.teamId), false, 'a check already in flight cannot revoke a new registration');
    const pending = await prepare();
    assert.equal(pending(), true);
    w.cloud.members.get(t.teamId)!.delete(userId);
    const postRegistrationCheck = await confirmer.beginRosterRoleCheck(userId);
    const roles = (await a.gateway.listTeams()).map(row => [row.id, row.role] as [string, typeof row.role]);
    newest = await confirmer.confirmRosterRoles(userId, postRegistrationCheck, roles);
    assert.equal(newest.roles.has(t.teamId), false);
    assert.equal(newest.seen.has(t.teamId), true, 'a newer complete omission durably revokes the receipt');
    assert.equal(pending(), false, 'the transaction guard rejects a newer confirmed omission');
    assert.equal((await prepare())(), false);
    assert.equal((await new SyncStore().rosterRoles(userId)).seen.has(t.teamId), true);
    assert.equal((await new SyncStore().rosterRoles(w.other.id)).seen.has(t.teamId), false);
    await assert.rejects(disk.saveGame(makeGame('revoked-before-owner'), 0, binding, pending), /access changed/);
    exercised = true;
    return upload(...args);
  };
  await a.engine.syncNow();
  assert.equal(exercised, true);
  assert.equal((await disk.loadGame()).state, null);
});

test('a foreign registration or confirmed team ID collision never grants receipt-based scoring', async () => {
  const w = setup(), userId = w.owner.id, a = w.device(userId), b = w.device(w.other.id), t = team('colliding-id');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId, allow }));
  const binding = { userId, teamId: t.teamId };
  const prepare = () => localGameWriteGuard(userId, w.store, binding, allow, () => a.engine.snapshot().membership);
  assert.equal((await prepare())(), true);
  assert.ok((await b.gateway.createTeam(t.teamId, t.name)).ok);
  await a.engine.syncNow();
  assert.equal((await prepare())(), false, 'the server refusal is a durable record conflict');
  for (const conflict of await w.store.listConflicts(userId)) await w.store.removeConflict(conflict.id);
  await w.store.setRecords(w.other.id, t.teamId, new Map([[`team:${t.teamId}` as const, { rowVersion: 1, hash: 'foreign' }]]));
  assert.equal((await prepare())(), false, 'another account’s record makes the ID known, not writable');
});

test('a stale tab cannot download the saved game or roster conflict after confirmed removal', async () => {
  const w = setup(), teamId = 'stale-conflict-team', account = w.owner.id;
  const store = w.store, staleTab = new SyncStore();
  let check = await store.beginRosterRoleCheck(account);
  await store.confirmRosterRoles(account, check, [[teamId, 'scorer']]);
  const stale = await staleTab.rosterRoles(account);
  const gameConflict = await store.addConflict({ userId: account, teamId, gameId: 'no-local-game', case: 'C4', createdAt: at, detail: 'game copy', json: '{"kept":"game"}' });
  const rosterConflict = await store.addConflict({ userId: account, teamId, gameId: null, case: 'record', createdAt: at, detail: 'roster copy', json: '{"kept":"roster"}' });
  assert.equal(await conflictExportJson(account, staleTab, gameConflict, undefined, allow), gameConflict.json);
  // v1.2.1 (#89): a working copy that is not a continuation of the saved conflict copy never replaces it in the download
  // (before, any working copy won, which let a replaced copy stand in for this device's version). Continuations: replacement-guard.test.ts.
  assert.equal(await conflictExportJson(account, staleTab, gameConflict, '{"newer":true}', allow), gameConflict.json);
  assert.equal(await conflictExportJson(w.other.id, staleTab, gameConflict, undefined, allow), null);
  assert.equal(await conflictExportJson(account, staleTab, rosterConflict, undefined, () => false), null);
  check = await store.beginRosterRoleCheck(account);
  await store.confirmRosterRoles(account, check, []);
  assert.equal(readableGameTeam(stale, teamId), true, 'the handler was rendered with a stale membership');
  for (const copy of [gameConflict, rosterConflict]) {
    assert.equal(await conflictExportJson(account, staleTab, copy, undefined, allow), null, 'saved fallback is withheld');
    assert.equal(await conflictExportJson(account, staleTab, copy, '{"newer":true}', allow), null, 'a current copy is also withheld');
  }
  assert.deepEqual(await store.listConflicts(account), [gameConflict, rosterConflict], 'revocation does not delete the conflict copies');
});

test('v0.9.0 cache-only cloud roster remains hidden after upgrade sign-out, while a device-only roster remains visible', async () => {
  const w = setup(), cached = team('cache-only'), device = team('device-only');
  await disk.saveTeam(cached); await disk.saveTeam(device);
  await w.store.putTeamCache(w.owner.id, cached.teamId, {
    team: { id: cached.teamId, name: cached.name, role: 'owner', created_at: at, updated_at: at, row_version: 1, player_order: [], default_lineup: null },
    records: { players: [], presets: [], profiles: [], plans: [] }, games: [], fetchedAt: at,
  });
  assert.equal((await w.store.getRecords(w.owner.id, cached.teamId)).size, 0, 'there are no other durable cloud clues');
  assert.deepEqual((await readRosterShelf(w.owner.id, w.store)).teams, [device]);
  await w.store.clearCache(w.owner.id);
  const reopened = new SyncStore();
  assert.deepEqual(await reopened.listCache(w.owner.id), { teams: [], games: [] });
  assert.deepEqual(await reopened.knownTeamIds(), new Set([cached.teamId]));
  for (const userId of [null, w.other.id]) {
    const shelf = await readRosterShelf(userId, reopened);
    assert.deepEqual(shelf.teams, [device]);
    assert.doesNotMatch(teamsExportJson(shelf.teams, at), /cache-only/);
  }
  assert.deepEqual((await disk.listTeams()).sort((a, b) => a.teamId.localeCompare(b.teamId)), [cached, device], 'no roster bytes were deleted or rewritten');
});

test('v0.9.1: a copy of the game that is not linked to this account is replaced only on an explicit request, archived first, and never when it belongs to another team', async () => {
  const w = setup(), a = w.device(w.owner.id), b = w.device(w.other.id), t = team('team-a');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow })); await a.engine.syncNow();
  const invitation = await a.gateway.createInvitation(t.teamId, w.other.email, 'scorer'); assert.ok(invitation.ok);
  assert.ok((await b.gateway.acceptInvitation(invitation.code)).ok);
  const created = createGame({ ...makeConfig(), id: 'shared-game' }); assert.ok(created.ok);
  const game = play(created.state, 'K');
  await disk.saveGame(game, 0, { userId: w.owner.id, teamId: t.teamId });
  const filler = createGame({ ...makeConfig(), id: 'filler-game' }); assert.ok(filler.ok);
  await disk.saveGame(filler.state, 1); // the shared game moves to this browser's library; another game is open
  await a.engine.syncNow(); assert.equal(await a.engine.release(game.config.id), null); await b.engine.syncNow();
  const callsBefore = w.cloud.calls;
  const blocked = await b.engine.becomeScorer(game.config.id, 'claim');
  assert.ok('reason' in blocked && blocked.foreignCopy === true);
  assert.equal(w.cloud.calls, callsBefore, 'nothing moves without an explicit request');
  const copy = await b.engine.gameCopy(game.config.id);
  assert.deepEqual([copy?.events, copy?.open, copy?.teamId], [game.events.length, false, t.teamId]);
  assert.equal((await disk.listArchive()).length, 0);
  const stale = await b.engine.becomeScorer(game.config.id, 'claim', { replaceForeignCopy: true, expectedJson: copy!.json + ' ' });
  assert.ok('reason' in stale && /changed/.test(stale.reason), 'a copy that is not the one the person confirmed is kept');
  assert.equal((await disk.readGameCopy(game.config.id))?.json, copy!.json);
  const ok = await b.engine.becomeScorer(game.config.id, 'claim', { replaceForeignCopy: true, expectedJson: copy!.json });
  assert.ok('state' in ok, 'reason' in ok ? ok.reason : '');
  assert.equal(ok.state.events.length, game.events.length);
  const archived = await disk.listArchive();
  assert.ok(archived.some(x => x.json === copy!.json), 'the replaced copy is kept byte for byte');
  assert.equal(await disk.readGameCopy(game.config.id), null);
  assert.equal(w.cloud.games.get(game.config.id)?.scorer_user_id, w.other.id);

  // Another team's copy under the same ID is never removed.
  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const elsewhere = createGame({ ...makeConfig(), id: 'shared-game' }); assert.ok(elsewhere.ok);
  await disk.saveGame(elsewhere.state, 0, { userId: w.owner.id, teamId: 'another-team' });
  await disk.saveGame(filler.state, 1);
  const wrong = await b.engine.becomeScorer(game.config.id, 'take-over', { replaceForeignCopy: true });
  assert.ok('reason' in wrong && /another team/.test(wrong.reason), JSON.stringify(wrong));
  assert.equal((await disk.readGameCopy(game.config.id))?.teamId, 'another-team');
  assert.equal((await disk.listArchive()).length, 0, 'a refused replacement archives and removes nothing');
});

test('v0.9.1: the copy open in the active slot and a changed copy are never replaced', async () => {
  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const created = createGame({ ...makeConfig(), id: 'open-game' }); assert.ok(created.ok);
  await disk.saveGame(created.state, 0);
  const open = await disk.readGameCopy('open-game');
  assert.equal(open?.open, true);
  await assert.rejects(disk.releaseGameCopy('open-game', open!.json), /open on this device/);
  const other = createGame({ ...makeConfig(), id: 'library-game' }); assert.ok(other.ok);
  await disk.saveGame(other.state, 1); // the first game moves to the library, the second is open
  const shelved = await disk.readGameCopy('open-game');
  assert.equal(shelved?.open, false);
  await assert.rejects(disk.releaseGameCopy('open-game', shelved!.json + ' '), /changed/);
  await disk.releaseGameCopy('open-game', shelved!.json);
  assert.equal(await disk.readGameCopy('open-game'), null);
  assert.equal((await disk.readGameCopy('library-game'))?.open, true, 'the open game is untouched');
});

// v1.2.5 (WP-3b, D-77, #47): the same rule against the real game library (src/storage/persistence.ts).
test('D-77: removing a discarded copy needs the checked bytes and this team\'s binding, never touches the open game, and keeps the binding', async () => {
  setup();
  const binding = { userId: 'u-d77', teamId: 'team-d77' };
  const game = play(makeGame('d77-copy'), 'K');
  await disk.saveGame(game, 0, binding); await disk.saveGame(makeGame('d77-open'), 1);   // the copy moves to the library
  const json = (await disk.readGameCopy(game.config.id))!.json;
  await assert.rejects(disk.removeDiscardedCopy(game.config.id, json + ' ', binding, allow), /changed/);
  await assert.rejects(disk.removeDiscardedCopy(game.config.id, json, { ...binding, teamId: 'another-team' }, allow), /account or team/);
  await assert.rejects(disk.removeDiscardedCopy(game.config.id, json, binding, () => false), /access changed/);
  await assert.rejects(disk.removeDiscardedCopy('d77-open', (await disk.readGameCopy('d77-open'))!.json, binding, allow), /open on this device/);
  assert.equal((await disk.readGameCopy(game.config.id))?.json, json, 'every refusal kept the copy');
  await disk.removeDiscardedCopy(game.config.id, json, binding, allow);
  assert.equal((await disk.readGameCopy(game.config.id))?.json, '', 'the copy is gone');
  assert.equal((await disk.gameTeamBinding(game.config.id))?.teamId, binding.teamId, 'its team binding stays for a restore');
  assert.equal((await disk.loadGame()).state?.config.id, 'd77-open');
});
test('D-77 review: closing a discarded open game never removes a play or a game another tab saved after the check', async () => {
  setup();
  const binding = { userId: 'u-d77', teamId: 'team-d77' };
  const game = play(makeGame('d77-close'), 'K');
  await disk.saveGame(game, 0, binding);
  const checked = (await disk.readGameCopy(game.config.id))!.json;
  // Another tab saves a play after sync checked the copy: the slot's revision and bytes moved on.
  const newer = play(game, 'K'); await disk.saveGame(newer, 1, binding);
  await assert.rejects(disk.closeDiscardedSlot(game.config.id, 1, checked, binding, allow), /changed/);
  assert.deepEqual((await disk.loadGame()).state?.events, newer.events, 'the newer play is kept');
  // Another tab then opens a different game: the discarded game is no longer active, and its newer library copy stays.
  await disk.saveGame(makeGame('d77-elsewhere'), 2);
  const shelved = (await disk.readGameCopy(game.config.id))!.json;
  await assert.rejects(disk.closeDiscardedSlot(game.config.id, 3, shelved, binding, allow), /changed/);
  assert.equal((await disk.readGameCopy(game.config.id))?.json, shelved, 'the library copy with the newer play stays');
  assert.equal((await disk.loadGame()).state?.config.id, 'd77-elsewhere');
  // The slot as checked closes: emptied with a higher revision, the library copy removed, the binding kept.
  await disk.saveGame(newer, 3, binding);
  const open = (await disk.readGameCopy(game.config.id))!.json;
  await assert.rejects(disk.closeDiscardedSlot(game.config.id, 3, open, binding, allow), (e: unknown) => e instanceof disk.StaleStorageError);
  await assert.rejects(disk.closeDiscardedSlot(game.config.id, 4, open, { ...binding, teamId: 'other-team' }, allow), /account or team/);
  assert.equal(await disk.closeDiscardedSlot(game.config.id, 4, open, binding, allow), 5);
  assert.deepEqual(await disk.loadGame(), { state: null, revision: 5 });
  assert.equal((await disk.readGameCopy(game.config.id))?.json, '');
  assert.equal((await disk.gameTeamBinding(game.config.id))?.teamId, binding.teamId);
});
test('#82: the same Captain can discard a live game with no plays from a second device without a download', async () => {
  const w = setup(), userId = w.owner.id, a = w.device(userId), t = team('team-empty'), id = 'empty-live';
  const empty = createGame({ ...makeConfig(), id }); assert.ok(empty.ok);
  await disk.writeScopedTeam(t, { kind: 'create', userId, allow }); await a.engine.syncNow();
  await disk.saveGame(empty.state, 0, { userId, teamId: t.teamId }); await a.engine.syncNow();
  assert.equal(w.cloud.games.get(id)?.version, 0);

  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const store = new SyncStore(), b = w.device(userId, 'tablet', store);
  await b.engine.syncNow();
  const row = b.engine.gameRow(id); assert.ok(row);
  assert.ok((await b.engine.peekGame(id)).ok);
  assert.equal(await disk.readGameCopy(id), null);
  const scope = await readGameScope(userId, store), binding = await disk.gameTeamBinding(id);
  assert.equal(disk.canReadGame(scope, id, binding), false, 'the cache ID stays protected for local reads');
  assert.equal(await discardTarget(scope, id, binding, row.team_id), 'cloud-only');
  assert.equal(await discardTarget(scope, id, binding, null), null, 'no device removal');
  assert.equal(await discardTarget(scope, id, binding, 'other-team'), null);
  assert.equal(await discardTarget(await readGameScope(null, store), id, binding, row.team_id), null);
  assert.equal(await b.engine.discardForTeam(id), null);
  await b.engine.syncNow();
  assert.equal(b.engine.snapshot().index?.get(id)?.lifecycle, 'discarded');
  assert.equal(await disk.readGameCopy(id), null);
  assert.equal((await store.hiddenGames(userId)).has(id), false);
});

test('#82: a team discard cannot bypass a saved copy’s account or team binding', async () => {
  const w = setup(), userId = w.owner.id, teamId = 'discard-team', id = 'protected-game';
  await w.store.confirmRosterRoles(userId, await w.store.beginRosterRoleCheck(userId), [[teamId, 'owner']]);
  const scope = await readGameScope(userId, w.store);
  await disk.saveGame(makeGame(id), 0);
  assert.equal(await discardTarget(scope, id, undefined, teamId), null, 'unbound local copy');
  assert.equal(await discardTarget(scope, id, undefined, null), 'local', 'device-only discard');
  assert.equal(await discardTarget(scope, id, { userId: w.other.id, teamId }, teamId), null);
  assert.equal(await discardTarget(scope, id, { userId, teamId }, 'other-team'), null);
  assert.equal(await discardTarget(scope, id, { userId, teamId }, teamId), 'local');
});

test('D-77: a downloaded copy leaves the real library after a team discard and comes back with a restore; a device-only game stays', async () => {
  const w = setup(), a = w.device(w.owner.id), t = team('team-d77-sync'), game = play(makeGame('d77-shared'), 'K');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: w.owner.id, allow })); await a.engine.syncNow();
  const invitation = await a.gateway.createInvitation(t.teamId, w.other.email, 'viewer'); assert.ok(invitation.ok);
  assert.ok((await w.device(w.other.id, 'tablet').gateway.acceptInvitation(invitation.code)).ok);
  await disk.saveGame(game, 0, { userId: w.owner.id, teamId: t.teamId }); await a.engine.syncNow();
  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const tabletStore = new SyncStore(), tablet = w.device(w.other.id, 'tablet', tabletStore), userId = w.other.id;
  tablet.local.gameTeams = async () => {
    const { rows, bindings } = await disk.readLibraryShelf(await readGameScope(userId, tabletStore));
    return new Map(rows.flatMap(r => { const teamId = bindings.get(r.gameId); return teamId ? [[r.gameId, { teamId, kind: 'cloud' as const }]] : []; }));
  };
  tablet.local.removeDiscardedCopy = (id, json, teamId) => disk.removeDiscardedCopy(id, json, { userId, teamId }, allow);
  await disk.saveGame(makeGame('d77-device'), 0); await disk.saveGame(makeGame('d77-device-open'), 1);
  await tablet.engine.syncNow();
  const library = async () => (await disk.listLibrary(await readGameScope(userId, tabletStore))).map(r => r.gameId).sort();
  assert.deepEqual(await library(), ['d77-device', 'd77-device-open', 'd77-shared']);
  assert.equal(w.cloud.games.get(game.config.id)?.version, game.events.length, 'every play was uploaded');
  assert.ok((await a.gateway.discardGame(game.config.id, game.events.length)).ok);
  await tablet.engine.syncNow();
  assert.deepEqual(await library(), ['d77-device', 'd77-device-open'], 'the team\'s discarded game left; device-only games stayed');
  assert.ok((await a.gateway.undiscardGame(game.config.id)).ok);
  await tablet.engine.syncNow();
  assert.deepEqual(await library(), ['d77-device', 'd77-device-open', 'd77-shared'], 'the restore brought it back');
  assert.equal((await disk.gameTeamBinding(game.config.id))?.upload, false, 'still a follower\'s copy');
});

// D-107 (#144): a new team the Server refuses because the account may not create cloud teams stays on this device, with its games.
const startedGame = (id: string) => { const created = createGame({ ...makeConfig(), id }); assert.ok(created.ok); return play(created.state, 'K'); };
test('D-107: a Standard User\'s team made offline and refused (NOT_TEAM_ADMIN) becomes a Device_Team; its game keeps every play', async () => {
  const w = setup(), plain = w.cloud.addUser('plain@example.test', { teamAdmin: false }), p = w.device(plain.id);
  const t = team('refused-team');
  w.cloud.offline = true;
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: plain.id, allow }));
  const game = startedGame('refused-game');
  await disk.saveGame(game, 0, { userId: plain.id, teamId: t.teamId });
  await p.engine.assign(game.config.id, t.teamId);
  const before = (await disk.readGameCopy(game.config.id))!.json;
  await p.engine.syncNow();
  assert.equal(p.engine.snapshot().games.length, 1, 'offline, the game waits for the team');
  w.cloud.offline = false;
  await p.engine.syncNow();
  assert.equal(w.cloud.teams.size, 0, 'nothing was created'); assert.equal(w.cloud.games.size, 0, 'nothing was uploaded');
  assert.deepEqual(await disk.accountTeamCopies(plain.id), [], 'no account copy is left to retry');
  const device = (await disk.visibleTeams(plain.id, await w.store.knownTeamIds())).find(x => x.teamId === t.teamId);
  assert.deepEqual(device, t, 'the same team, now on this device only');
  assert.equal(await disk.gameTeamBinding(game.config.id), undefined, 'the game is no longer bound to a cloud team');
  const row = (await disk.listLibrary(plain.id)).find(r => r.gameId === game.config.id);
  assert.equal(row?.deviceTeamId, t.teamId, 'it is the team\'s device game');
  assert.equal((await disk.readGameCopy(game.config.id))?.json, before, 'every play kept, unchanged');
  assert.equal((await disk.loadGame()).state?.config.id, game.config.id, 'the open game stays open');
  assert.deepEqual(await w.store.assignments(plain.id), new Map(), 'the engine forgets the assignment');
  assert.equal(p.engine.snapshot().teams.find(x => x.teamId === t.teamId)?.problem ?? null, null, 'no refusal is shown');
  assert.equal(p.engine.snapshot().games.length, 0, 'no game waits to upload');
  // Scoring continues: the next save is a device save that keeps the team.
  const next = play(game, 'K');
  await disk.saveGame(next, 1);
  assert.equal((await disk.listLibrary(plain.id)).find(r => r.gameId === game.config.id)?.deviceTeamId, t.teamId);
  await p.engine.syncNow();
  assert.equal(w.cloud.teams.size, 0); assert.equal(w.cloud.games.size, 0);
});
test('D-107: a League Admin\'s refusal for its quota, a team known to the cloud, a device team with the ID or a changed account keep today\'s behaviour', async () => {
  const w = setup(), a = w.device(w.owner.id);
  // QUOTA is not the account's capability: the team keeps its cloud intent and the refusal is shown.
  (w.cloud as unknown as { leagueAdmins: Map<string, { team_quota: number }> }).leagueAdmins.get(w.owner.id)!.team_quota = 0;
  const q = team('quota-team');
  assert.ok(await disk.writeScopedTeam(q, { kind: 'create', userId: w.owner.id, allow }));
  await a.engine.syncNow();
  assert.equal((await disk.accountTeamCopies(w.owner.id))[0]?.createName, q.name, 'still waiting to be created');
  assert.match(a.engine.snapshot().teams.find(x => x.teamId === q.teamId)?.problem ?? '', /allocation/u);
  // The storage rule refuses every other case and changes nothing.
  const plain = w.cloud.addUser('plain2@example.test', { teamAdmin: false });
  const t = team('guarded-team');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: plain.id, allow }));
  const game = startedGame('guarded-game');
  await disk.saveGame(game, 0, { userId: plain.id, teamId: t.teamId });
  assert.equal((await disk.keepTeamOnDevice(plain.id, t.teamId, new Set([t.teamId]), allow)).kept, false, 'known to the cloud');
  assert.equal((await disk.keepTeamOnDevice(plain.id, t.teamId, new Set(), () => false)).kept, false, 'account changed');
  assert.equal((await disk.keepTeamOnDevice(w.other.id, t.teamId, new Set(), allow)).kept, false, 'another account\'s copy');
  await disk.saveTeam({ ...t, name: 'Same ID on this device' });
  assert.equal((await disk.keepTeamOnDevice(plain.id, t.teamId, new Set(), allow)).kept, false, 'a device team already uses the ID');
  assert.equal((await disk.accountTeamCopies(plain.id))[0]?.createName, t.name, 'the account copy is untouched');
  assert.deepEqual(await disk.gameTeamBinding(game.config.id), { userId: plain.id, teamId: t.teamId, kind: 'cloud-team-1', gameId: game.config.id }, 'the game keeps its binding');
  // A copy that already reached the cloud (createName cleared) is never moved.
  await disk.completeTeamCreate(plain.id, t.teamId);
  await disk.deleteTeam(t.teamId);
  assert.equal((await disk.keepTeamOnDevice(plain.id, t.teamId, new Set(), allow)).kept, false, 'not a pending creation');
});

// v1.3.3 review round 1 (#144): the conversion racing a save, a prepared game's scheduled entry, and an interrupted conversion.
const keptPlan = { id: 'plan-kept', opponent: 'Owls', date: '2026-12-30', time: '', side: 'away' as const,
  profileId: 'seed-generic', profileVersion: 1, lineup: ['player-1'], bench: [], notAttending: [], status: 'scheduled' as const };
async function refusedTeam(name: string) {
  const w = setup(), plain = w.cloud.addUser(`${name}@example.test`, { teamAdmin: false }), p = w.device(plain.id);
  const t = { ...team(`${name}-team`), scheduledGames: [keptPlan] };
  w.cloud.offline = true;
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: plain.id, allow }));
  const convert = async (d = p) => { w.cloud.offline = false; await d.engine.syncNow(); };
  const scheduled = (id: string) => {
    const created = createGame({ ...makeConfig(), id, opponent: keptPlan.opponent, date: keptPlan.date, side: keptPlan.side });
    assert.ok(created.ok); return play(created.state, 'K');
  };
  const keptTeam = async () => (await disk.listTeams()).find(x => x.teamId === t.teamId);
  return { w, p, t, userId: plain.id, convert, scheduled, keptTeam };
}
test('v1.3.3 review: a play saved while its team is kept on this device saves as the team\'s device game, in either order (D-107)', async () => {
  const { w, t, userId, convert } = await refusedTeam('race-open');
  const game = startedGame('race-open-game'), binding = { userId, teamId: t.teamId };
  const guard = () => localGameWriteGuard(userId, w.store, binding, allow, () => null);
  // The save commits first, then the team is kept.
  assert.equal(await disk.saveGame(game, 0, binding, await guard()), 1);
  // The next play read the binding and its write guard before the conversion, and saves after it.
  const stale = await disk.gameTeamBinding(game.config.id), second = await guard();
  await convert();
  assert.equal(await disk.gameTeamBinding(game.config.id), undefined, 'kept on this device');
  const next = play(game, 'K');
  assert.equal(await disk.saveGame(next, 1, stale, second), 2, 'the play is saved, not refused as an unattributed game');
  assert.equal(await disk.gameTeamBinding(game.config.id), undefined, 'no cloud binding comes back');
  const row = (await disk.listLibrary(await readGameScope(userId, w.store))).find(r => r.gameId === game.config.id);
  assert.equal(row?.deviceTeamId, t.teamId, 'still the team\'s device game');
  assert.equal(row?.json, backupJson(next), 'with the new play');
});
test('v1.3.3 review: a first save that runs after its team was kept on this device is that team\'s device game, and its scheduled entry is Started (D-107)', async () => {
  const { w, t, userId, convert, scheduled, keptTeam } = await refusedTeam('race-first');
  const game = scheduled('race-first-game'), binding = { userId, teamId: t.teamId, prepared: { planId: keptPlan.id, link: 'pending' as const } };
  const guard = await localGameWriteGuard(userId, w.store, binding, allow, () => null);
  await convert();
  assert.equal(await disk.saveGame(game, 0, binding, guard), 1, 'the first save succeeds');
  assert.equal(await disk.gameTeamBinding(game.config.id), undefined, 'it is not bound to a team the cloud never created');
  assert.equal(await mayReadGame(userId, w.store, game.config.id, allow), true, 'the account still reads it');
  assert.equal((await disk.listLibrary(await readGameScope(userId, w.store))).find(r => r.gameId === game.config.id)?.deviceTeamId, t.teamId, 'the scoped library lists it as the team\'s game');
  assert.deepEqual((await keptTeam())?.scheduledGames, [{ ...keptPlan, status: 'started', startedGameId: game.config.id }], 'its scheduled game is Started with it');
});
test('v1.3.3 review: a prepared game kept on this device leaves its scheduled entry Started, with or without this account\'s receipt (D-107)', async () => {
  const { t, userId, convert, scheduled, keptTeam } = await refusedTeam('kept-plan');
  const game = scheduled('kept-plan-game');
  await disk.saveGame(game, 0, { userId, teamId: t.teamId, prepared: { planId: keptPlan.id, link: 'pending' } });
  await convert();
  const plan = (await keptTeam())?.scheduledGames?.[0];
  assert.deepEqual(plan, { ...keptPlan, status: 'started', startedGameId: game.config.id }, 'the schedule keeps the game');
  assert.equal(planStartState(plan!, { gameId: game.config.id, link: 'pending' }, () => true), null, 'no "cloud link pending" with the receipt');
  assert.equal(planStartState(plan!, null, () => true), null, 'no second start without it');
});
test('v1.3.3 review: an interrupted conversion never leaves a sync assignment that brings the cloud binding back (D-107)', async () => {
  const { w, p, t, userId, convert } = await refusedTeam('interrupted');
  const game = startedGame('interrupted-game');
  await disk.saveGame(game, 0, { userId, teamId: t.teamId });
  await p.engine.assign(game.config.id, t.teamId);   // a durable sync assignment (v0.9.0 "Playing for")
  const readable = () => mayReadGame(userId, w.store, game.config.id, allow);
  // The assignment cleanup fails (or the app closes) during the conversion.
  const unassign = w.store.unassignTeam.bind(w.store);
  w.store.unassignTeam = async () => { throw new Error('The app was closed.'); };
  await convert();
  w.store.unassignTeam = unassign;
  assert.ok(await readable(), 'the game stays readable');
  // The moving write fails (or the app closes) after the cleanup.
  const keep = p.local.keepTeamOnDevice!;
  p.local.keepTeamOnDevice = async () => { throw new Error('The app was closed.'); };
  await p.engine.syncNow();
  p.local.keepTeamOnDevice = keep;
  assert.ok(await readable(), 'the game stays readable');
  // Restart with the sync store reopened: the next round finishes the conversion.
  await convert(w.device(userId, 'device-one', new SyncStore()));
  assert.equal(await disk.gameTeamBinding(game.config.id), undefined, 'no cloud binding came back');
  assert.ok(await readable(), 'the game is readable');
  assert.equal((await disk.listLibrary(await readGameScope(userId, w.store))).find(r => r.gameId === game.config.id)?.deviceTeamId, t.teamId);
  assert.deepEqual(await w.store.assignments(userId), new Map(), 'no assignment is left');
  // A committed device association never adopts the old assignment as legacy provenance.
  assert.equal(await disk.adoptLegacyGameBindings(new Map([[game.config.id, { userId, teamId: t.teamId }]]), allow), false);
  assert.equal(await disk.gameTeamBinding(game.config.id), undefined);
});
