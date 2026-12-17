// v0.9.6 ownership and quota properties (tasks 2.11-2.14). FakeCloud is exercised through its public
// gateway; the one internal-state escape hatch allowed by the task is not needed here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import type { Arbitrary } from 'fast-check';
import { createGame as engineGame } from '../../src/domain/engine.ts';
import { makeConfig, play } from '../v05/helpers.ts';
import { SEED_PROFILES, teamCopyFromTemplate } from '../../src/domain/profiles.ts';
import type { GameConfig } from '../../src/domain/types.ts';
import { chainHashes } from '../../src/sync/canonical.ts';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { isGatewayError } from '../../src/sync/gateway.ts';
import type { CloudGateway, CloudTeam, Member, TeamRecords } from '../../src/sync/gateway.ts';

let sequence = 0;
const nextId = (prefix: string) => `${prefix}-${++sequence}`;

type FakeUser = ReturnType<FakeCloud['addUser']>;
type FakeGateway = ReturnType<FakeCloud['gateway']>;
type AccountOptions = { teamAdmin?: boolean; appAdmin?: boolean };

function addAccount(cloud: FakeCloud, label: string, opts: AccountOptions = {}): FakeUser {
  return cloud.addUser(`${nextId(label)}@example.test`, opts);
}

function device(cloud: FakeCloud, user: FakeUser, label: string): FakeGateway {
  return cloud.gateway(user.id, nextId(label));
}

async function expectOwnerMembership(p: Promise<unknown>, action: string): Promise<void> {
  await assert.rejects(
    p,
    (e: unknown) => isGatewayError(e, 'forbidden') && (e as Error).message.includes('OWNER_MEMBERSHIP'),
    `${action} must be refused with OWNER_MEMBERSHIP`,
  );
}

function stableTeam(team: CloudTeam): Omit<CloudTeam, 'owned_by'> {
  const { owned_by: _ownedBy, ...rest } = team;
  return rest;
}

/** Every member other than `allowed` is exactly as before; an allowed new/changed member is a Captain. */
function assertMembershipDelta(before: Member[], after: Member[], allowed: Set<string>): void {
  const oldById = new Map(before.map(m => [m.user_id, m]));
  const newById = new Map(after.map(m => [m.user_id, m]));
  for (const id of new Set([...oldById.keys(), ...newById.keys()])) {
    const oldMember = oldById.get(id);
    const newMember = newById.get(id);
    if (!allowed.has(id)) {
      assert.deepEqual(newMember, oldMember, `membership ${id} changed outside the ownership target`);
      continue;
    }
    assert.ok(newMember, `ownership target ${id} must retain a membership`);
    assert.equal(newMember.role, 'owner', 'the ownership target is a Captain');
    if (oldMember) assert.equal(newMember.joined_at, oldMember.joined_at, 'an existing membership keeps its join time');
  }
}

type DataSnapshot = {
  records: TeamRecords;
  games: Awaited<ReturnType<CloudGateway['listGames']>>;
  config: Awaited<ReturnType<CloudGateway['gameConfig']>>;
  events: Awaited<ReturnType<CloudGateway['gameEvents']>>;
};

async function dataSnapshot(reader: CloudGateway, teamId: string, gameId: string): Promise<DataSnapshot> {
  return {
    records: await reader.teamRecords(teamId),
    games: await reader.listGames(teamId),
    config: await reader.gameConfig(gameId),
    events: await reader.gameEvents(gameId, 0),
  };
}

function scoredGame(config: GameConfig, plays: number) {
  const created = engineGame(config);
  if (!created.ok) throw new Error(created.error.message);
  let state = created.state;
  const outcomes = ['1B', '2B', 'K', 'BB', 'K', 'HR'] as const;
  for (let i = 0; i < plays; i++) state = play(state, outcomes[i]);
  return state;
}

// ---------------------------------------------------------------------------
// 2.11 / Property 1
// ---------------------------------------------------------------------------

type QuotaOp =
  | { kind: 'create'; actor: number }
  | { kind: 'transfer'; actor: number; slot: number }
  | { kind: 'admin'; actor: number; grant: boolean };

const quotaOp: Arbitrary<QuotaOp> = fc.oneof(
  {
    weight: 5,
    arbitrary: fc.record({ kind: fc.constant<'create'>('create'), actor: fc.integer({ min: 0, max: 1 }) }),
  },
  {
    weight: 5,
    arbitrary: fc.record({
      kind: fc.constant<'transfer'>('transfer'),
      actor: fc.integer({ min: 0, max: 1 }),
      slot: fc.integer({ min: 0, max: 1000 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant<'admin'>('admin'),
      actor: fc.integer({ min: 0, max: 1 }),
      grant: fc.boolean(),
    }),
  },
);

test('Property 1 (Req 3.4,3.5,4.1,4.2,4.3,6.6,8.4): quota is never exceeded by creation or transfer', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.record({
        quotas: fc.tuple(fc.integer({ min: 0, max: 5 }), fc.integer({ min: 0, max: 5 })),
        ops: fc.array(quotaOp, { minLength: 4, maxLength: 28 }),
      }),
      async ({ quotas, ops }) => {
        const cloud = new FakeCloud();
        const appAdmin = addAccount(cloud, 'p1-app-admin', { appAdmin: true, teamAdmin: false });
        const app = device(cloud, appAdmin, 'p1-app-device');
        const users = [addAccount(cloud, 'p1-a'), addAccount(cloud, 'p1-b')];
        const gateways = users.map((u, i) => device(cloud, u, `p1-gateway-${i}`));
        const active = [true, true];
        const teams: { id: string; owner: number }[] = [];

        for (let i = 0; i < 2; i++) {
          const result = await app.adminSetTeamQuota(users[i].email, quotas[i]);
          assert.deepEqual(result, { ok: true, team_quota: quotas[i], owned_count: 0 });
        }

        const readStatuses = () => Promise.all(gateways.map(g => g.accountStatus()));
        const assertStatuses = async () => {
          const statuses = await readStatuses();
          for (let i = 0; i < 2; i++) {
            const la = statuses[i].league_admin;
            assert.ok(la, 'both generated accounts have a League Admin row');
            assert.equal(la.active, active[i], 'revocation and re-grant are reflected in account status');
            assert.equal(la.team_quota, quotas[i], 'revocation and re-grant preserve the quota');
            const expectedOwned = teams.filter(t => t.owner === i).length;
            assert.equal(la.owned_count, expectedOwned, 'only owned, non-deleted teams count');
            assert.ok(la.owned_count <= la.team_quota, `Owned_Count ${la.owned_count} must not exceed Team_Quota ${la.team_quota}`);
          }
          return statuses;
        };
        const ownershipSnapshot = async () => app.adminListTeamOwnership();

        await assertStatuses();

        for (const op of ops) {
          const beforeStatuses = await readStatuses();
          const beforeOwnership = await ownershipSnapshot();
          let failed = false;
          let transfer: { teamId: string; target: number } | null = null;

          if (op.kind === 'create') {
            const actor = op.actor;
            const teamId = nextId('p1-team');
            const result = await gateways[actor].createTeam(teamId, `Team ${teamId}`);
            const before = beforeStatuses[actor].league_admin!;
            if (!before.active) {
              assert.equal(result.ok, false);
              assert.equal(result.code, 'NOT_TEAM_ADMIN');
              failed = true;
            } else if (before.owned_count >= before.team_quota) {
              assert.equal(result.ok, false);
              assert.equal(result.code, 'QUOTA');
              failed = true;
            } else {
              assert.ok(result.ok && result.created, 'creation below quota succeeds');
              teams.push({ id: teamId, owner: actor });
            }
          } else if (op.kind === 'transfer') {
            // Always exercise an Owner transfer between the two accounts, falling back to the
            // other account if the generated source has no team to transfer yet.
            let source = op.actor;
            if (!teams.some(t => t.owner === source) && teams.some(t => t.owner === 1 - source)) source = 1 - source;
            const owned = teams.filter(t => t.owner === source);
            if (owned.length > 0) {
              const team = owned[op.slot % owned.length];
              const target = 1 - source;
              const result = await gateways[source].transferTeamOwnership(team.id, users[target].email);
              const targetBefore = beforeStatuses[target].league_admin!;
              if (!targetBefore.active) {
                assert.equal(result.ok, false);
                assert.equal(result.code, 'NOT_ELIGIBLE');
                failed = true;
              } else if (targetBefore.owned_count >= targetBefore.team_quota) {
                assert.equal(result.ok, false);
                assert.equal(result.code, 'QUOTA');
                failed = true;
              } else {
                assert.ok(result.ok, 'transfer to an active League Admin below quota succeeds');
                team.owner = target;
                transfer = { teamId: team.id, target };
              }
            }
          } else {
            const result = await app.adminSetLeagueAdmin(users[op.actor].email, op.grant);
            assert.ok(result.ok);
            assert.equal(result.is_league_admin, op.grant);
            active[op.actor] = op.grant;
          }

          const afterStatuses = await assertStatuses();
          const afterOwnership = await ownershipSnapshot();
          if (failed) {
            assert.deepEqual(
              afterStatuses.map(s => s.league_admin),
              beforeStatuses.map(s => s.league_admin),
              'a refused operation changes neither ownership counts nor quota state',
            );
            assert.deepEqual(afterOwnership, beforeOwnership, 'a refused operation changes no ownership row');
          }
          if (transfer) {
            const row = afterOwnership.find(o => o.team_id === transfer.teamId);
            assert.equal(row?.owner_email, users[transfer.target].email.toLowerCase());
          }
        }

        // Revocation and re-grant always occur at least once, with the existing quota preserved.
        for (let i = 0; i < 2; i++) {
          const before = (await readStatuses())[i].league_admin!;
          const revoked = await app.adminSetLeagueAdmin(users[i].email, false);
          assert.ok(revoked.ok);
          assert.equal(revoked.is_league_admin, false);
          const revokedStatus = (await readStatuses())[i].league_admin!;
          assert.equal(revokedStatus.active, false);
          assert.equal(revokedStatus.team_quota, before.team_quota);
          assert.equal(revokedStatus.owned_count, before.owned_count);

          const regranted = await app.adminSetLeagueAdmin(users[i].email, true);
          assert.ok(regranted.ok);
          assert.equal(regranted.is_league_admin, true);
          active[i] = true;
          const regrantedStatus = (await readStatuses())[i].league_admin!;
          assert.equal(regrantedStatus.active, true);
          assert.equal(regrantedStatus.team_quota, before.team_quota, 're-grant keeps the stored quota');
          assert.equal(regrantedStatus.owned_count, before.owned_count);
          await assertStatuses();
        }
        return true;
      },
    ),
    { numRuns: 50 },
  );
});

// ---------------------------------------------------------------------------
// 2.12 / Property 2
// ---------------------------------------------------------------------------

type OwnerOp =
  | { kind: 'create'; actor: number }
  | { kind: 'promote'; team: number; target: number }
  | { kind: 'transfer'; team: number; target: number }
  | { kind: 'reassign'; team: number; target: number }
  | { kind: 'admin'; target: number; grant: boolean }
  | { kind: 'guard'; team: number; action: number };

const ownerOp: Arbitrary<OwnerOp> = fc.oneof(
  {
    weight: 2,
    arbitrary: fc.record({ kind: fc.constant<'create'>('create'), actor: fc.integer({ min: 0, max: 2 }) }),
  },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant<'promote'>('promote'),
      team: fc.integer({ min: 0, max: 1000 }),
      target: fc.integer({ min: 0, max: 1000 }),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant<'transfer'>('transfer'),
      team: fc.integer({ min: 0, max: 1000 }),
      target: fc.integer({ min: 0, max: 2 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant<'reassign'>('reassign'),
      team: fc.integer({ min: 0, max: 1000 }),
      target: fc.integer({ min: 0, max: 2 }),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant<'admin'>('admin'),
      target: fc.integer({ min: 0, max: 2 }),
      grant: fc.boolean(),
    }),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      kind: fc.constant<'guard'>('guard'),
      team: fc.integer({ min: 0, max: 1000 }),
      action: fc.integer({ min: 0, max: 2 }),
    }),
  },
);

type TrackedTeam = { id: string; name: string; creator: number; alwaysCaptains: Set<string> };

test('Property 2 (Req 5.1-5.4,6.2,6.3): one Owner who is always a Captain', async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.record({ ops: fc.array(ownerOp, { minLength: 6, maxLength: 18 }) }),
      async ({ ops }) => {
        const cloud = new FakeCloud();
        const appAdmin = addAccount(cloud, 'p2-app-admin', { appAdmin: true, teamAdmin: false });
        const app = device(cloud, appAdmin, 'p2-app-device');
        const users = [
          addAccount(cloud, 'p2-a'),
          addAccount(cloud, 'p2-b'),
          addAccount(cloud, 'p2-c', { teamAdmin: false }),
        ];
        const gateways = users.map((u, i) => device(cloud, u, `p2-gateway-${i}`));
        const teams: TrackedTeam[] = [];

        const currentOwnerIndex = async (teamId: string): Promise<number> => {
          const view = (await gateways[0].listTeams()).find(t => t.id === teamId);
          assert.ok(view, 'every generated account is a member and can observe the team');
          const index = users.findIndex(u => u.id === view.owned_by);
          assert.ok(index >= 0, 'the accountable Owner is one of the generated accounts');
          return index;
        };

        const joinAll = async (teamId: string, ownerIndex: number) => {
          for (let i = 0; i < users.length; i++) {
            if (i === ownerIndex) continue;
            const invitation = await gateways[ownerIndex].createInvitation(teamId, users[i].email, 'viewer');
            assert.ok(invitation.ok);
            const joined = await gateways[i].acceptInvitation(invitation.code);
            assert.ok(joined.ok);
          }
        };

        const createTeam = async (actor: number): Promise<void> => {
          const before = await gateways[actor].accountStatus();
          const teamId = nextId('p2-team');
          const name = `Team ${teamId}`;
          const result = await gateways[actor].createTeam(teamId, name);
          const la = before.league_admin;
          if (!la?.active) {
            assert.equal(result.ok, false);
            assert.equal(result.code, 'NOT_TEAM_ADMIN');
            return;
          }
          if (la.owned_count >= la.team_quota) {
            assert.equal(result.ok, false);
            assert.equal(result.code, 'QUOTA');
            return;
          }
          assert.ok(result.ok && result.created);
          await joinAll(teamId, actor);
          teams.push({ id: teamId, name, creator: actor, alwaysCaptains: new Set([users[actor].id]) });
        };

        const assertInvariants = async (): Promise<void> => {
          const views = await Promise.all(gateways.map(g => g.listTeams()));
          const ownership = await app.adminListTeamOwnership();
          for (const team of teams) {
            const perAccount = views.map((list, accountIndex) => {
              const view = list.find(t => t.id === team.id);
              assert.ok(view, 'each non-deleted team remains visible to each member');
              return { accountIndex, view };
            });
            const ownerIds = new Set(perAccount.map(v => v.view.owned_by));
            assert.equal(ownerIds.size, 1, 'listTeams reports one accountable Owner for every member');
            const ownerId = [...ownerIds][0];
            assert.ok(ownerId, 'the team has an accountable Owner');
            const ownerIndex = users.findIndex(u => u.id === ownerId);
            assert.ok(ownerIndex >= 0);
            assert.equal(
              perAccount.filter(v => v.view.owned_by === users[v.accountIndex].id).length,
              1,
              'exactly one account is the Owner',
            );
            assert.equal(perAccount[ownerIndex].view.role, 'owner', 'the Owner holds the Captain role');

            const members = await gateways[ownerIndex].listMembers(team.id);
            assert.equal(members.find(m => m.user_id === ownerId)?.role, 'owner', 'team_members stores the Owner as owner');
            for (const captain of team.alwaysCaptains) {
              assert.equal(members.find(m => m.user_id === captain)?.role, 'owner', 'a previous Owner remains a Captain');
            }

            const ownershipRow = ownership.find(o => o.team_id === team.id);
            assert.equal(ownershipRow?.owner_email, users[ownerIndex].email.toLowerCase());

            // created_by is not exposed. Its public behaviour is: the creator's retry is idempotent,
            // while every other account sees the existing id as taken.
            const retry = await gateways[team.creator].createTeam(team.id, team.name);
            assert.ok(retry.ok && retry.created === false, 'created_by still names the original creator');
            const other = (team.creator + 1) % users.length;
            assert.deepEqual(
              await gateways[other].createTeam(team.id, team.name),
              { ok: false, code: 'ID_TAKEN' },
              'created_by was not changed to another account',
            );
          }
        };

        // A generated initial team makes the ownership invariants observable even when the random
        // operation stream starts with refusals or administrative operations.
        await createTeam(0);
        assert.equal(teams.length, 1);

        for (const op of ops) {
          if (op.kind === 'create') {
            await createTeam(op.actor);
          } else if (op.kind === 'promote') {
            const team: TrackedTeam = teams[op.team % teams.length];
            const ownerIndex = await currentOwnerIndex(team.id);
            const members = await gateways[ownerIndex].listMembers(team.id);
            const candidates = members.filter(m => m.role !== 'owner');
            if (candidates.length > 0) {
              const target = candidates[op.target % candidates.length];
              assert.deepEqual(await gateways[ownerIndex].changeRole(team.id, target.user_id, 'owner'), { ok: true });
              team.alwaysCaptains.add(target.user_id);
            }
          } else if (op.kind === 'transfer' || op.kind === 'reassign') {
            const team: TrackedTeam = teams[op.team % teams.length];
            const ownerIndex = await currentOwnerIndex(team.id);
            const targetIndex = op.target;
            const targetStatus = (await gateways[targetIndex].accountStatus()).league_admin;
            const result: Awaited<ReturnType<CloudGateway['transferTeamOwnership']>> = op.kind === 'transfer'
              ? await gateways[ownerIndex].transferTeamOwnership(team.id, users[targetIndex].email)
              : await app.adminReassignTeamOwner(team.id, users[targetIndex].email);

            if (targetIndex === ownerIndex || !targetStatus?.active) {
              assert.equal(result.ok, false);
              assert.equal(result.code, 'NOT_ELIGIBLE');
            } else if (targetStatus.owned_count >= targetStatus.team_quota) {
              assert.equal(result.ok, false);
              assert.equal(result.code, 'QUOTA');
            } else {
              assert.ok(result.ok, 'a transfer/reassignment to an eligible League Admin succeeds');
              team.alwaysCaptains.add(users[ownerIndex].id);
              if (op.kind === 'transfer') {
                assert.equal(result.previous_owner, users[ownerIndex].id);
                assert.equal(result.new_owner, users[targetIndex].id);
                assert.ok(result.prior_role === 'viewer' || result.prior_role === 'owner', 'the target was already a generated member');
              }
            }
          } else if (op.kind === 'admin') {
            const targetIndex = op.target;
            const before = await gateways[targetIndex].accountStatus();
            const result = await app.adminSetLeagueAdmin(users[targetIndex].email, op.grant);
            assert.ok(result.ok);
            assert.equal(result.is_league_admin, op.grant);
            const after = await gateways[targetIndex].accountStatus();
            assert.equal(after.league_admin?.active ?? false, op.grant);
            if (before.league_admin) {
              assert.ok(after.league_admin);
              assert.equal(after.league_admin.team_quota, before.league_admin.team_quota, 're-grant preserves quota');
              assert.equal(after.league_admin.owned_count, before.league_admin.owned_count, 'revocation leaves owned teams in place');
            }
          } else {
            const team = teams[op.team % teams.length];
            const ownerIndex = await currentOwnerIndex(team.id);
            const gateway = gateways[ownerIndex];
            const ownerId = users[ownerIndex].id;
            if (op.action === 0) await expectOwnerMembership(gateway.changeRole(team.id, ownerId, 'co_captain'), 'demoting the Owner');
            else if (op.action === 1) await expectOwnerMembership(gateway.removeMember(team.id, ownerId), 'removing the Owner');
            else await expectOwnerMembership(gateway.leaveTeam(team.id), 'the Owner leaving');
          }

          await assertInvariants();
        }
        return true;
      },
    ),
    { numRuns: 50 },
  );
});

// ---------------------------------------------------------------------------
// 2.13 / Property 3
// ---------------------------------------------------------------------------

const nameSuffix = fc.string({ minLength: 1, maxLength: 12 });
const profileScenario = fc.integer({ min: 3, max: 10 }).chain(count =>
  fc.record({
    count: fc.constant(count),
    names: fc.array(nameSuffix, { minLength: count, maxLength: count }),
    lineupCount: fc.integer({ min: 1, max: count }),
    benchCount: fc.integer({ min: 0, max: count }),
    profileName: nameSuffix,
    template: fc.integer({ min: 0, max: SEED_PROFILES.length - 1 }),
    opponent: nameSuffix,
    date: fc.constantFrom('2026-06-01', '2026-07-04', '2026-08-15'),
    time: fc.constantFrom('', '09:00', '18:30', '23:45'),
    side: fc.constantFrom<'away' | 'home'>('away', 'home'),
    // One batter per generated play: a short lineup must not wrap to a runner already on base.
    plays: fc.integer({ min: 1, max: Math.min(6, count) }),
    quotaA: fc.integer({ min: 0, max: 5 }),
    quotaB: fc.integer({ min: 0, max: 5 }),
  }),
);

test('Property 3 (Req 6.4,7.3,8.1,8.2,9.7): ownership changes preserve team data', async () => {
  await fc.assert(
    fc.asyncProperty(profileScenario, async scenario => {
      const cloud = new FakeCloud();
      const appAdmin = addAccount(cloud, 'p3-app-admin', { appAdmin: true, teamAdmin: false });
      const app = device(cloud, appAdmin, 'p3-app-device');
      const owner = addAccount(cloud, 'p3-owner');
      const targetA = addAccount(cloud, 'p3-target-a');
      const targetB = addAccount(cloud, 'p3-target-b');
      const ownerGateway = device(cloud, owner, 'p3-owner-device');
      const targetBGateway = device(cloud, targetB, 'p3-target-b-device');

      const teamId = nextId('p3-team');
      const teamName = `Team ${teamId}`;
      assert.ok((await ownerGateway.createTeam(teamId, teamName)).ok);

      const base = makeConfig({ players: scenario.count, bench: 0 });
      const roster = base.roster.map((player, i) => ({ ...player, name: `Player ${scenario.names[i]}` }));
      const gameId = nextId('p3-game');
      const game = scoredGame({ ...base, id: gameId, teamName, roster, lineup: base.lineup }, scenario.plays);

      const playerRows = roster.map((player, i) => ({
        player_id: player.id,
        name: player.name,
        number: String(i),
        category: null,
        active: true,
        removed: false,
        expected_row_version: 0,
      }));
      assert.ok((await ownerGateway.savePlayers(teamId, playerRows)).ok);

      const ids = roster.map(p => p.id);
      const lineup = ids.slice(0, scenario.lineupCount);
      const benchEnd = Math.min(ids.length, scenario.lineupCount + scenario.benchCount);
      const bench = ids.slice(scenario.lineupCount, benchEnd);
      const notAttending = ids.slice(benchEnd);
      const presetId = nextId('p3-preset');
      assert.ok((await ownerGateway.savePreset(teamId, presetId, 0, 'Saved lineup', lineup, bench)).ok);

      const profile = teamCopyFromTemplate(SEED_PROFILES[scenario.template], {
        profileId: nextId('p3-profile'),
        name: `Rules ${scenario.profileName}`,
      });
      assert.ok((await ownerGateway.addProfileVersion(teamId, profile)).ok);
      const planId = nextId('p3-plan');
      assert.ok((await ownerGateway.saveScheduledGame(teamId, planId, 0, {
        opponent: `Opponent ${scenario.opponent}`,
        date: scenario.date,
        time: scenario.time,
        side: scenario.side,
        profileId: profile.profileId,
        profileVersion: profile.version,
        lineup,
        bench,
        notAttending,
      })).ok);

      const createdGame = await ownerGateway.createGame(teamId, game.config);
      assert.ok(createdGame.ok);
      const hashes = chainHashes(game.config, game.events);
      const appended = await ownerGateway.appendEvents(gameId, 0, hashes[0], createdGame.authority_epoch, game.events, null);
      assert.ok(appended.ok);
      assert.ok((await ownerGateway.gameEvents(gameId, 0)).length > 0);

      const before = await dataSnapshot(ownerGateway, teamId, gameId);
      const beforeMembers = await ownerGateway.listMembers(teamId);
      const beforeTeam = (await ownerGateway.listTeams()).find(t => t.id === teamId)!;

      const moved = await ownerGateway.transferTeamOwnership(teamId, targetA.email);
      assert.ok(moved.ok);
      assert.equal(moved.previous_owner, owner.id);
      assert.equal(moved.new_owner, targetA.id);
      assert.equal(moved.prior_role, null, 'the generated target was not already a member');
      assert.deepEqual(await dataSnapshot(ownerGateway, teamId, gameId), before, 'Owner transfer leaves every record and game event identical');
      const afterTransferMembers = await ownerGateway.listMembers(teamId);
      assertMembershipDelta(beforeMembers, afterTransferMembers, new Set([targetA.id]));
      const afterTransferTeam = (await ownerGateway.listTeams()).find(t => t.id === teamId)!;
      assert.equal(afterTransferTeam.owned_by, targetA.id);
      assert.deepEqual(stableTeam(afterTransferTeam), stableTeam(beforeTeam));

      const reassigned = await app.adminReassignTeamOwner(teamId, targetB.email);
      assert.ok(reassigned.ok);
      assert.deepEqual(await dataSnapshot(ownerGateway, teamId, gameId), before, 'App Admin reassignment leaves every record and game event identical');
      const afterReassignMembers = await ownerGateway.listMembers(teamId);
      assertMembershipDelta(afterTransferMembers, afterReassignMembers, new Set([targetB.id]));
      const afterReassignTeam = (await ownerGateway.listTeams()).find(t => t.id === teamId)!;
      assert.equal(afterReassignTeam.owned_by, targetB.id);
      assert.deepEqual(stableTeam(afterReassignTeam), stableTeam(beforeTeam));

      const revoked = await app.adminSetLeagueAdmin(targetB.email, false);
      assert.ok(revoked.ok);
      assert.equal(revoked.is_league_admin, false);
      assert.equal((await targetBGateway.accountStatus()).league_admin?.active, false);
      assert.deepEqual(await dataSnapshot(ownerGateway, teamId, gameId), before, 'League Admin revocation leaves team data intact');
      assert.deepEqual(await ownerGateway.listMembers(teamId), afterReassignMembers, 'revocation changes no membership');
      const afterRevokeTeam = (await ownerGateway.listTeams()).find(t => t.id === teamId)!;
      assert.equal(afterRevokeTeam.owned_by, targetB.id);
      assert.deepEqual(stableTeam(afterRevokeTeam), stableTeam(beforeTeam));

      for (const quota of [scenario.quotaA, scenario.quotaB]) {
        const changed = await app.adminSetTeamQuota(targetB.email, quota);
        assert.ok(changed.ok);
        assert.equal(changed.team_quota, quota);
        assert.equal(changed.owned_count, 1, 'the revoked Owner still owns the team');
        assert.deepEqual(await dataSnapshot(ownerGateway, teamId, gameId), before, 'quota changes leave team data intact');
        assert.deepEqual(await ownerGateway.listMembers(teamId), afterReassignMembers, 'quota changes change no membership');
        const afterQuotaTeam = (await ownerGateway.listTeams()).find(t => t.id === teamId)!;
        assert.equal(afterQuotaTeam.owned_by, targetB.id);
        assert.deepEqual(stableTeam(afterQuotaTeam), stableTeam(beforeTeam));
      }

      const regranted = await app.adminSetLeagueAdmin(targetB.email, true);
      assert.ok(regranted.ok);
      const targetStatus = await targetBGateway.accountStatus();
      assert.equal(targetStatus.league_admin?.active, true);
      assert.equal(targetStatus.league_admin?.team_quota, scenario.quotaB, 're-grant preserves the last quota');
      assert.deepEqual(await dataSnapshot(ownerGateway, teamId, gameId), before);
      return true;
    }),
    { numRuns: 25 },
  );
});

// ---------------------------------------------------------------------------
// 2.14 / Property 4
// ---------------------------------------------------------------------------

const revocationScenario = fc.integer({ min: 2, max: 5 }).chain(teamCount =>
  fc.record({
    teamCount: fc.constant(teamCount),
    quota: fc.integer({ min: 0, max: teamCount - 1 }),
    memberCount: fc.integer({ min: 1, max: 3 }),
    playerCount: fc.integer({ min: 1, max: 5 }),
    transferIndex: fc.integer({ min: 0, max: teamCount - 1 }),
    suffixes: fc.array(nameSuffix, { minLength: teamCount, maxLength: teamCount }),
    rosterNames: fc.array(nameSuffix, { minLength: 5, maxLength: 5 }),
  }),
);

type TeamSnapshot = { records: TeamRecords; members: Member[]; team: CloudTeam };

test('Property 4 (Req 3.6,8.1,8.2,8.3): revocation and quota changes never remove teams or memberships', async () => {
  await fc.assert(
    fc.asyncProperty(revocationScenario, async scenario => {
      const cloud = new FakeCloud();
      const appAdmin = addAccount(cloud, 'p4-app-admin', { appAdmin: true, teamAdmin: false });
      const app = device(cloud, appAdmin, 'p4-app-device');
      const owner = addAccount(cloud, 'p4-owner');
      const ownerGateway = device(cloud, owner, 'p4-owner-device');
      const source = addAccount(cloud, 'p4-source');
      const sourceGateway = device(cloud, source, 'p4-source-device');
      const receiver = addAccount(cloud, 'p4-receiver');
      const receiverGateway = device(cloud, receiver, 'p4-receiver-device');
      const memberAccounts = [0, 1, 2].map(i => {
        const user = addAccount(cloud, `p4-member-${i}`, { teamAdmin: false });
        return { user, gateway: device(cloud, user, `p4-member-device-${i}`) };
      });

      const sourceTeamId = nextId('p4-source-team');
      assert.ok((await sourceGateway.createTeam(sourceTeamId, 'Source team')).ok);

      const teamIds: string[] = [];
      const snapshots = new Map<string, TeamSnapshot>();

      const capture = async (teamId: string): Promise<TeamSnapshot> => {
        const team = (await ownerGateway.listTeams()).find(t => t.id === teamId);
        assert.ok(team);
        return {
          records: await ownerGateway.teamRecords(teamId),
          members: await ownerGateway.listMembers(teamId),
          team,
        };
      };

      for (let i = 0; i < scenario.teamCount; i++) {
        const teamId = nextId('p4-team');
        teamIds.push(teamId);
        const created = await ownerGateway.createTeam(teamId, `Team ${scenario.suffixes[i]}`);
        assert.ok(created.ok && created.created);
        const players = Array.from({ length: scenario.playerCount }, (_, j) => ({
          player_id: `player-${j}`,
          name: `Player ${scenario.rosterNames[j % scenario.rosterNames.length]} ${j}`,
          number: String(j),
          category: null,
          active: true,
          removed: false,
          expected_row_version: 0,
        }));
        assert.ok((await ownerGateway.savePlayers(teamId, players)).ok);
        for (let m = 0; m < scenario.memberCount; m++) {
          const role = m === 0 ? 'co_captain' : 'viewer';
          const invitation = await ownerGateway.createInvitation(teamId, memberAccounts[m].user.email, role);
          assert.ok(invitation.ok);
          const joined = await memberAccounts[m].gateway.acceptInvitation(invitation.code);
          assert.ok(joined.ok);
        }
        snapshots.set(teamId, await capture(teamId));
      }

      const assertPreserved = async (expectedActive: boolean, expectedQuota: number): Promise<void> => {
        const visible = await ownerGateway.listTeams();
        assert.deepEqual(
          visible.map(t => t.id).sort(),
          [...teamIds].sort(),
          'every non-deleted team still appears to the Owner',
        );
        const status = await ownerGateway.accountStatus();
        assert.equal(status.league_admin?.active, expectedActive);
        assert.equal(status.league_admin?.team_quota, expectedQuota);
        assert.equal(status.league_admin?.owned_count, scenario.teamCount, 'all teams remain owned by the same account');
        const ownership = await app.adminListTeamOwnership();

        for (const teamId of teamIds) {
          const snapshot = snapshots.get(teamId)!;
          assert.deepEqual(visible.find(t => t.id === teamId), snapshot.team, 'team row and Owner are unchanged');
          assert.deepEqual(await ownerGateway.teamRecords(teamId), snapshot.records, 'roster, presets, profiles and plans are unchanged');
          assert.deepEqual(await ownerGateway.listMembers(teamId), snapshot.members, 'membership is unchanged');
          const row = ownership.find(o => o.team_id === teamId);
          assert.equal(row?.owner_email, owner.email.toLowerCase());
          assert.equal(row?.owner_is_league_admin, expectedActive);
        }
      };

      const probeOwnerEdits = async (teamId: string, label: string): Promise<void> => {
        const current = (await ownerGateway.listTeams()).find(t => t.id === teamId);
        assert.ok(current);
        const updated = await ownerGateway.updateTeam(
          teamId,
          current.row_version,
          `Edited ${label}`,
          current.player_order,
          current.default_lineup,
          undefined,
          current.team_type ?? undefined,
        );
        assert.ok(updated.ok, 'the Owner can still edit team details');
        const newPlayer = nextId('p4-probe-player');
        const saved = await ownerGateway.savePlayers(teamId, [{
          player_id: newPlayer,
          name: `Probe ${label}`,
          number: '',
          category: null,
          active: true,
          removed: false,
          expected_row_version: 0,
        }]);
        assert.ok(saved.ok, 'the Owner can still edit the roster');
        assert.ok((await ownerGateway.teamRecords(teamId)).players.some(p => p.player_id === newPlayer));
        snapshots.set(teamId, await capture(teamId));
      };

      const lowered = await app.adminSetTeamQuota(owner.email, scenario.quota);
      assert.deepEqual(lowered, { ok: true, team_quota: scenario.quota, owned_count: scenario.teamCount });
      assert.ok(scenario.quota < scenario.teamCount, 'the generated quota is below Owned_Count');
      await assertPreserved(true, scenario.quota);
      const overQuota = await ownerGateway.createTeam(nextId('p4-over-quota'), 'Over quota');
      assert.equal(overQuota.ok, false);
      assert.equal(overQuota.code, 'QUOTA');
      await probeOwnerEdits(teamIds[0], 'after quota');

      const revoked = await app.adminSetLeagueAdmin(owner.email, false);
      assert.ok(revoked.ok);
      assert.equal(revoked.is_league_admin, false);
      await assertPreserved(false, scenario.quota);

      const refusedCreate = await ownerGateway.createTeam(nextId('p4-revoked-create'), 'Revoked create');
      assert.equal(refusedCreate.ok, false);
      assert.equal(refusedCreate.code, 'NOT_TEAM_ADMIN');
      const incoming = await sourceGateway.transferTeamOwnership(sourceTeamId, owner.email);
      assert.equal(incoming.ok, false);
      assert.equal(incoming.code, 'NOT_ELIGIBLE');

      await probeOwnerEdits(teamIds[1], 'after revoke');
      await assertPreserved(false, scenario.quota);

      const targetId = teamIds[scenario.transferIndex];
      const recordsBeforeTransfer = await ownerGateway.teamRecords(targetId);
      const membersBeforeTransfer = await ownerGateway.listMembers(targetId);
      const transferred = await ownerGateway.transferTeamOwnership(targetId, receiver.email);
      assert.ok(transferred.ok, 'a revoked Owner can still transfer an existing team');
      assert.equal(transferred.previous_owner, owner.id);
      assert.equal(transferred.new_owner, receiver.id);
      assert.deepEqual(await ownerGateway.teamRecords(targetId), recordsBeforeTransfer, 'transfer leaves team records untouched');
      assertMembershipDelta(membersBeforeTransfer, await ownerGateway.listMembers(targetId), new Set([receiver.id]));

      const ownerTeams = await ownerGateway.listTeams();
      assert.deepEqual(ownerTeams.map(t => t.id).sort(), [...teamIds].sort(), 'all teams remain visible after transfer');
      const transferredView = ownerTeams.find(t => t.id === targetId)!;
      assert.equal(transferredView.owned_by, receiver.id);
      assert.equal(transferredView.role, 'owner', 'the previous Owner remains a Captain');
      const receiverView = (await receiverGateway.listTeams()).find(t => t.id === targetId);
      assert.ok(receiverView);
      assert.equal(receiverView.owned_by, receiver.id);
      assert.equal(receiverView.role, 'owner');
      for (const teamId of teamIds) {
        if (teamId === targetId) continue;
        assert.equal(ownerTeams.find(t => t.id === teamId)?.owned_by, owner.id, 'other teams stay owned by the revoked account');
        assert.deepEqual(await ownerGateway.teamRecords(teamId), snapshots.get(teamId)!.records);
        assert.deepEqual(await ownerGateway.listMembers(teamId), snapshots.get(teamId)!.members);
      }
      return true;
    }),
    { numRuns: 50 },
  );
});