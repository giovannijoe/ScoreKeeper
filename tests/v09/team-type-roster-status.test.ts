// v0.9.2 SK-07 (roster status) and SK-08 (team type): the domain rules, how they travel to and from the cloud, and that a roster saved
// before v0.9.2 does not look changed afterwards (no silent migration, no re-send, no false Conflict).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';
installFakeIndexedDb();
const { FakeCloud } = await import('../../src/sync/fakeGateway.ts');
const { SyncStore } = await import('../../src/sync/syncStore.ts');
const { adoptCloudTeam, pullTeams, pushTeam } = await import('../../src/sync/operations.ts');
import { cleanTeam, createTeam, defaultCategory, newRosterPlayer, parseTeamsImport, readTeam, rosterStatusOf, teamsExportJson, withRosterStatus } from '../../src/domain/teams.ts';
import type { Team } from '../../src/domain/teams.ts';
import { contentHash } from '../../src/sync/canonical.ts';
import { planTeamPush, playerShape, teamShape } from '../../src/sync/model.ts';

const NOW = '2026-12-10T12:00:00.000Z';
const roster = (): Team => ({ teamId: 't1', name: 'Sluggers', createdAt: NOW, updatedAt: NOW, players: [
  { id: 'a', name: 'Ann', number: '7', category: 'F', active: true }, { id: 'b', name: 'Bo', number: '12', category: 'M', active: true }, { id: 'g', name: 'Gus', number: '3', active: false }] });

test('team type decides what a NEW player starts as, and never rewrites a player that is already on the roster', () => {
  assert.equal(defaultCategory('mens'), 'M'); assert.equal(defaultCategory('womens'), 'F'); assert.equal(defaultCategory('coed'), 'M'); assert.equal(defaultCategory(undefined), undefined);
  assert.equal(newRosterPlayer('n1', 'womens').category, 'F'); assert.equal(newRosterPlayer('n2', 'coed').category, 'M'); assert.equal('category' in newRosterPlayer('n3'), false, 'no type: nothing assumed');
  const t = { ...roster(), teamType: 'womens' as const };
  assert.deepEqual(cleanTeam(t, NOW).players.map(p => p.category ?? null), ['F', 'M', null], 'changing the type changed no existing player');
  assert.equal(createTeam('  New ', 'x', NOW, 'coed').teamType, 'coed');
});

test('roster status is separate from game-day choices; Regular, Call-up and Inactive keep `active` in step', () => {
  const [ann, , gus] = roster().players;
  assert.equal(rosterStatusOf(ann), 'regular'); assert.equal(rosterStatusOf(gus), 'inactive', 'records made before v0.9.2 derive their status');
  assert.deepEqual(withRosterStatus(ann, 'call_up'), { ...ann, rosterStatus: 'call_up', active: true }, 'a call-up can start a game');
  assert.deepEqual(withRosterStatus(ann, 'inactive'), { ...ann, rosterStatus: 'inactive', active: false });
  assert.equal(withRosterStatus(gus, 'regular').active, true);
});

test('files and stored records: a status or type is read back, an unknown one is rejected, and `active` cannot contradict the status', () => {
  const t: Team = { ...roster(), teamType: 'coed', players: [{ ...roster().players[0], rosterStatus: 'call_up' }, { ...roster().players[2], active: true, rosterStatus: 'inactive' }] };
  const back = parseTeamsImport(teamsExportJson([t], NOW));
  assert.ok(back.ok); assert.equal(back.teams[0].teamType, 'coed');
  assert.deepEqual(back.teams[0].players.map(p => [p.rosterStatus, p.active]), [['call_up', true], ['inactive', false]]);
  assert.equal(readTeam({ ...t, teamType: 'mixed' }), null); assert.equal(readTeam({ ...t, players: [{ ...t.players[0], rosterStatus: 'bench' }] }), null);
  assert.equal(readTeam(roster())?.teamType, undefined, 'a v0.9.1 team has no type and is not given one');
});

test('a roster saved by v0.9.1 hashes exactly as before: nothing is re-sent after the upgrade', () => {
  const t = roster();
  assert.equal(contentHash(teamShape(t)), contentHash({ name: 'Sluggers', playerOrder: ['a', 'b', 'g'], defaultLineup: null }));
  assert.equal(contentHash(playerShape(t.players[0])), contentHash({ name: 'Ann', number: '7', category: 'F', active: true }));
  const synced = new Map([['team:t1' as const, { rowVersion: 3, hash: contentHash({ name: 'Sluggers', playerOrder: ['a', 'b', 'g'], defaultLineup: null }) }],
    ...t.players.map(p => [`player:${p.id}` as const, { rowVersion: 1, hash: contentHash({ name: p.name, number: p.number, category: p.category ?? null, active: p.active }) }] as const)]);
  const plan = planTeamPush(t, synced);
  assert.equal(plan.team, null); assert.deepEqual(plan.players, []); assert.deepEqual(plan.presets, []);
  const changed = planTeamPush({ ...t, teamType: 'coed', players: [withRosterStatus(t.players[0], 'call_up'), ...t.players.slice(1)] }, synced);
  assert.equal(changed.team?.shape.teamType, 'coed'); assert.deepEqual(changed.players.map(p => [p.player_id, p.roster_status]), [['a', 'call_up']]);
});

test('team type and roster status reach a second device; a v0.9.1-style roster still syncs unchanged', async () => {
  const cloud = new FakeCloud(); const owner = cloud.addUser('owner@example.com');
  const dev = (d: string) => ({ gateway: cloud.gateway(owner.id, d), store: new SyncStore(`ts-${d}`), userId: owner.id, now: () => NOW });
  const a = dev('a'), b = dev('b');
  const team: Team = { ...roster(), teamType: 'coed', players: [withRosterStatus(roster().players[0], 'call_up'), roster().players[1], roster().players[2]] };
  assert.equal((await pushTeam(a, team)).kind, 'cloud-saved');
  const [pulled] = await pullTeams(b);
  assert.equal(pulled.team.teamType, 'coed');
  assert.deepEqual(pulled.team.players.map(p => [p.id, p.rosterStatus ?? null, p.active]), [['a', 'call_up', true], ['b', null, true], ['g', null, false]]);
  await adoptCloudTeam(b, 't1', pulled.records);
  assert.equal((await pushTeam(b, pulled.team)).kind, 'cloud-saved'); assert.equal((await pushTeam(b, pulled.team) as { sent: number }).sent, 0, 'nothing to send: the copy matches the cloud');
  const legacy = await cloud.gateway(owner.id, 'c').listTeams(); assert.equal(legacy[0].team_type, 'coed');
});

test('a default lineup and presets survive a roster edit on another device (a lineup must never vanish from a roster-only change)', async () => {
  const cloud = new FakeCloud(); const owner = cloud.addUser('owner@example.com');
  const dev = (d: string) => ({ gateway: cloud.gateway(owner.id, d), store: new SyncStore(`lu-${d}`), userId: owner.id, now: () => NOW });
  const a = dev('a'), b = dev('b');
  const withLineups: Team = { ...roster(), defaultLineup: { lineup: ['b', 'a'], bench: [] }, presets: [{ id: 'pr1', name: 'Night', lineup: ['a', 'b'], bench: [] }] };
  assert.equal((await pushTeam(a, withLineups)).kind, 'cloud-saved');
  const [pulled] = await pullTeams(b); await adoptCloudTeam(b, 't1', pulled.records);
  assert.deepEqual(pulled.team.defaultLineup, { lineup: ['b', 'a'], bench: [] });
  const edited: Team = { ...pulled.team, players: [...pulled.team.players, { id: 'z', name: 'Zed', number: '99', active: true }] };
  assert.equal((await pushTeam(b, edited)).kind, 'cloud-saved');
  const row = (await cloud.gateway(owner.id, 'x').listTeams())[0];
  assert.deepEqual(row.default_lineup, { lineup: ['b', 'a'], bench: [] }, 'the default lineup is still in the cloud');
  assert.equal((await cloud.gateway(owner.id, 'x').teamRecords('t1')).presets.filter(p => p.deleted_at === null).length, 1);
  const [again] = await pullTeams(a); assert.deepEqual(again.team.defaultLineup, { lineup: ['b', 'a'], bench: [] });
});
