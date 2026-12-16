// v0.9.5 (SK-10): scheduled-game records, their independent sync hashes, and a two-device push/pull through the fake cloud.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTeam, readTeam, upcomingPlans, withScheduledPlan, withScheduledPlanCancelled } from '../../src/domain/teams.ts';
import type { ScheduledPlan, Team } from '../../src/domain/teams.ts';
import { planShape, planTeamPush, teamFromCloud } from '../../src/sync/model.ts';
import type { RecordKey, RecordSync } from '../../src/sync/model.ts';
import type { CloudScheduledPlan, CloudTeam } from '../../src/sync/gateway.ts';
import { pullTeams, pushTeam, hasUnsentTeamEdits, adoptCloudTeam } from '../../src/sync/operations.ts';
import { contentHash } from '../../src/sync/canonical.ts';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { SyncStore } from '../../src/sync/syncStore.ts';
import { installFakeIndexedDb } from './fakeIndexedDb.ts';

const plan = (over: Partial<ScheduledPlan> = {}): ScheduledPlan => ({
  id: 'plan-1', opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away', profileId: 'seed-generic', profileVersion: 1,
  lineup: ['p1', 'p2'], bench: ['p3'], notAttending: [], status: 'scheduled', ...over,
});
const team = (plans: ScheduledPlan[] = [plan()]): Team => ({
  teamId: 't1', name: 'Team', players: [
    { id: 'p1', name: 'Ann', number: '1', active: true },
    { id: 'p2', name: 'Bea', number: '2', active: true },
    { id: 'p3', name: 'Cat', number: '3', active: true },
  ], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', scheduledGames: plans,
});

test('scheduled plans survive the team record, keep their own lineups, and cancel as a tombstone', () => {
  const t = team();
  const read = readTeam(JSON.parse(JSON.stringify(t)))!;
  assert.deepEqual(read.scheduledGames, t.scheduledGames);
  const withPending = withScheduledPlan(t, { ...plan(), pendingStartGameId: 'g-local' }, '2026-01-02T00:00:00.000Z');
  assert.equal(readTeam(JSON.parse(JSON.stringify(withPending)))!.scheduledGames![0].pendingStartGameId, 'g-local');
  assert.deepEqual(upcomingPlans(withScheduledPlanCancelled(t, 'plan-1', '2026-01-02T00:00:00.000Z')), [], 'a cancelled plan leaves Upcoming');
  const pruned = cleanTeam(withScheduledPlan(t, { ...plan(), lineup: ['p1', 'gone'] }, '2026-01-02T00:00:00.000Z'), '2026-01-02T00:00:00.000Z');
  assert.deepEqual(pruned.scheduledGames![0].lineup, ['p1'], 'a removed roster player leaves the prepared lineup');
});

test('plan pushes carry their own row versions and hashes; start state and pending markers are not edits', () => {
  const first = plan();
  const push = planTeamPush(team(), new Map());
  assert.deepEqual(push.plans?.map(p => p.planId), ['plan-1']);
  const synced = new Map<RecordKey, RecordSync>(push.plans!.map(p => [`plan:${p.planId}`, { rowVersion: 1, hash: contentHash(planShape(first)) }] as const));
  assert.equal(planTeamPush(team(), synced).plans, undefined, 'a plan unchanged since the cloud confirmed it is not sent');
  const changed = planTeamPush(team([plan({ time: '19:00' })]), new Map([['plan:plan-1', { rowVersion: 1, hash: JSON.stringify(planShape(first)) }]])).plans![0];
  assert.equal(changed.expectedRowVersion, 1);
  const started = planTeamPush(team([plan({ status: 'started', startedGameId: 'g1', pendingStartGameId: 'g1' })]), new Map()).plans;
  assert.equal(started, undefined, 'a started plan is changed only by start_scheduled_game');
  const cancelled = planTeamPush(team([plan({ deletedAt: '2026-01-02T00:00:00.000Z' })]), new Map([['plan:plan-1', { rowVersion: 1, hash: 'x' }]])).plans![0];
  assert.equal(cancelled.deleted, true);
});

test('teamFromCloud maps scheduled rows to plans and their sync hashes, excluding tombstones', () => {
  const row: CloudTeam = { id: 't1', name: 'Team', player_order: [], default_lineup: null, row_version: 1, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', role: 'owner' };
  const cloudPlan: CloudScheduledPlan = { plan_id: 'plan-1', opponent: 'Owls', game_date: '2026-06-01', game_time: '18:30', side: 'away', profile_id: 'seed-generic', profile_version: 1, lineup: ['p1'], bench: [], not_attending: ['p3'], status: 'scheduled', started_game_id: null, row_version: 3, deleted_at: null };
  const { team: rebuilt, synced } = teamFromCloud(row, [], [], [cloudPlan]);
  assert.deepEqual(rebuilt.scheduledGames?.map(p => ({ id: p.id, time: p.time, notAttending: p.notAttending })), [{ id: 'plan-1', time: '18:30', notAttending: ['p3'] }]);
  assert.deepEqual(synced.get('plan:plan-1'), { rowVersion: 3, hash: contentHash({ opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away', profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: [], notAttending: ['p3'] }) });
  const removed = teamFromCloud(row, [], [], [{ ...cloudPlan, deleted_at: '2026-01-02T00:00:00.000Z' }]);
  assert.equal(removed.team.scheduledGames, undefined, 'a cloud tombstone is not shown');
  assert.equal(removed.synced.get('plan:plan-1')?.hash, 'removed');
});

test('two devices push and pull a scheduled game through the fake cloud', async () => {
  installFakeIndexedDb();
  const cloud = new FakeCloud();
  const owner = cloud.addUser('owner@example.com');
  const gateway = cloud.gateway(owner.id, 'a1');
  const store = new SyncStore('diamond-ledger-sync-1-plans-a');
  const ctx = { gateway, store, userId: owner.id };
  const local = team();
  const pushed = await pushTeam(ctx, local);
  assert.equal(pushed.kind, 'cloud-saved');
  const otherStore = new SyncStore('diamond-ledger-sync-1-plans-b');
  const other = { gateway: cloud.gateway(owner.id, 'b1'), store: otherStore, userId: owner.id };
  const pulled = (await pullTeams(other)).find(x => x.team.teamId === local.teamId);
  assert.ok(pulled);
  assert.deepEqual(pulled.team.scheduledGames?.map(p => ({ id: p.id, opponent: p.opponent, lineup: p.lineup })), [{ id: 'plan-1', opponent: 'Owls', lineup: ['p1', 'p2'] }]);
  await adoptCloudTeam(other, local.teamId, pulled.records);
  assert.equal(await hasUnsentTeamEdits(other, pulled.team), false);
  const edited = withScheduledPlan(pulled.team, plan({ time: '19:15' }), '2026-01-02T00:00:00.000Z');
  assert.equal(await hasUnsentTeamEdits(other, edited), true);
  assert.equal((await pushTeam(other, edited)).kind, 'cloud-saved');
  const again = (await pullTeams(ctx)).find(x => x.team.teamId === local.teamId);
  assert.equal(again?.team.scheduledGames?.[0].time, '19:15');
  await adoptCloudTeam(ctx, local.teamId, again!.records);
  const cancelled = withScheduledPlanCancelled(again!.team, 'plan-1', '2026-01-02T00:00:00.000Z');
  assert.equal((await pushTeam(ctx, cancelled)).kind, 'cloud-saved');
  const after = (await pullTeams(other)).find(x => x.team.teamId === local.teamId);
  assert.equal(after?.team.scheduledGames, undefined, 'the cancelled plan leaves the other device too');
});