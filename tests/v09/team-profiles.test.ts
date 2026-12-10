import test from 'node:test';
import assert from 'node:assert/strict';
import { SEED_PROFILES } from '../../src/domain/profiles.ts';
import type { LeagueProfile } from '../../src/domain/profiles.ts';
import * as disk from '../../src/storage/persistence.ts';
import { SyncEngine } from '../../src/sync/engine.ts';
import type { LocalData } from '../../src/sync/engine.ts';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { SyncStore } from '../../src/sync/syncStore.ts';
import { mergeProfiles, teamProfilesFrom } from '../../src/sync/teamProfiles.ts';
import type { Team } from '../../src/domain/teams.ts';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';

const at = '2026-11-29T12:00:00.000Z';
const allow = () => true;
const profile = (id: string, version: number, name: string): LeagueProfile => ({ ...structuredClone(SEED_PROFILES[0]), profileId: id, version, name });
const team = (teamId: string): Team => ({ teamId, name: 'Pioneers', createdAt: at, updatedAt: at, players: [{ id: 'player-1', name: 'Ann', number: '7', active: true }] });

test('team profiles: valid rows only, each version once, device versions win, neither list changes', () => {
  const a = profile('league-a', 1, 'Standard'), b = profile('league-a', 2, 'Standard v2'), c = profile('league-b', 1, 'Friday');
  const fromCloud = teamProfilesFrom([{ records: { profiles: [{ body: a }, { body: b }, { body: { nonsense: true } }, { body: null }, { body: { ...c, gameplay: undefined } }] } }, null, { records: { profiles: [{ body: a }, { body: c }] } }]);
  assert.deepEqual(fromCloud.map(p => `${p.profileId}@${p.version}`), ['league-a@1', 'league-a@2', 'league-b@1']);
  const device = [{ ...a, name: 'My own wording' }];
  const merged = mergeProfiles(device, fromCloud);
  assert.deepEqual(merged.map(p => `${p.profileId}@${p.version}:${p.name}`), ['league-a@1:My own wording', 'league-a@2:Standard v2', 'league-b@1:Friday']);
  assert.equal(device.length, 1); assert.equal(fromCloud.length, 3);
});

test('a team member reads the team profiles the cloud holds after a sync, with nothing written to the device profile list', async () => {
  disk.resetDatabaseHandle(); installFakeIndexedDb();
  const cloud = new FakeCloud(), ownerStore = new SyncStore(), memberStore = new SyncStore('scorekeeper-member');
  const owner = cloud.addUser('owner@example.test'), member = cloud.addUser('member@example.test');
  const device = (userId: string, store: SyncStore) => {
    const local: LocalData = {
      activeGame: async () => null, libraryGames: async () => [], importGames: async () => {}, replaceGame: async () => {},
      teams: async () => (await disk.accountTeamCopies(userId)).map(c => c.team), saveTeam: disk.saveTeam,
      profiles: async () => [...SEED_PROFILES], addProfile: async () => assert.fail('Team profiles must not enter device-wide storage.'),
      teamCopies: () => disk.accountTeamCopies(userId), saveCloudTeam: (t, expected) => disk.writeScopedTeam(t, { kind: 'cloud', userId, expected, allow }),
      beginTeamShare: t => store.knownTeamIds().then(ids => disk.writeScopedTeam(t, { kind: 'share', userId, allow }, ids)),
      completeTeamCreate: id => disk.completeTeamCreate(userId, id), gameAssignments: () => disk.gameTeamAssignments(userId),
    };
    const gateway = cloud.gateway(userId, 'device-' + userId.slice(0, 4));
    return { engine: new SyncEngine({ ctx: { gateway, store, userId, now: () => at }, local, now: () => 0 }), gateway, store, userId };
  };
  const a = device(owner.id, ownerStore), b = device(member.id, memberStore);
  const t = team('pioneers');
  assert.ok(await disk.writeScopedTeam(t, { kind: 'create', userId: owner.id, allow })); await a.engine.syncNow();
  const standard = profile('standard', 1, 'Standard'), friday = profile('friday', 1, 'Friday night');
  assert.ok((await a.gateway.addProfileVersion(t.teamId, standard)).ok); assert.ok((await a.gateway.addProfileVersion(t.teamId, friday)).ok);
  const invitation = await a.gateway.createInvitation(t.teamId, member.email, 'viewer'); assert.ok(invitation.ok);
  assert.ok((await b.gateway.acceptInvitation(invitation.code)).ok);
  await b.engine.syncNow();
  const cached = await memberStore.getTeamCache(member.id, t.teamId);
  assert.deepEqual(teamProfilesFrom([cached]).map(p => p.name).sort(), ['Friday night', 'Standard']);
  assert.deepEqual(await disk.listProfiles(), [], 'the device profile list is untouched');
  // The cache is the member's own: another account on this browser reads nothing of it.
  assert.deepEqual(teamProfilesFrom([await memberStore.getTeamCache(owner.id, t.teamId)]), []);
});
