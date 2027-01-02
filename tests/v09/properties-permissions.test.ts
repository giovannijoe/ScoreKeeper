// v0.9.6 (B-205): authorization properties 5 to 7.
// Property 5: client capabilities equal server decisions (Requirements 9.1-9.5, 10.2, 10.3, 19.6).
// Property 6: isolation across teams (Requirements 10.1, 10.4).
// Property 7: admin functions refuse non-admins (Requirement 2.8).
// The Server decides; src/sync/permissions.ts is only a mirror. FakeCloud mirrors the SQL functions,
// so a case that passes here but differs from supabase/migrations/* is a fake/SQL mismatch, not a
// reason to weaken the assertion.
import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import { FakeCloud } from '../../src/sync/fakeGateway.ts';
import { isGatewayError } from '../../src/sync/gateway.ts';
import type { CloudGateway, PlayerWrite, Role, ScheduledPlanWrite } from '../../src/sync/gateway.ts';
import { teamCapabilities } from '../../src/sync/permissions.ts';
import { makeConfig } from '../v05/helpers.ts';

/** Module-counter ids: every generated case is independent, including across fast-check shrinks. */
let seq = 0;
const nextId = (prefix: string) => `${prefix}-${++seq}`;

type Action = 'view' | 'score' | 'editRoster' | 'schedule' | 'manageMembers' | 'assignCaptains' | 'deleteTeam' | 'transfer' | 'access' | 'restoreGames' | 'manageStartedSchedule';
type ActorKind = 'standard' | 'league' | 'revoked';

const roleArb = fc.constantFrom<Role>('viewer', 'scorer', 'co_captain', 'owner');
const actionArb = fc.constantFrom<Action>(
  'view', 'score', 'editRoster', 'schedule', 'manageMembers', 'assignCaptains', 'deleteTeam', 'transfer', 'access', 'restoreGames', 'manageStartedSchedule',
);
const maybeRoleArb = fc.option(roleArb, { nil: null });

const playerRow = (id: string): PlayerWrite => ({
  player_id: id, name: 'Player', number: '1', category: 'M', active: true, removed: false, expected_row_version: 0,
});
const scheduledPlan = (): ScheduledPlanWrite => ({
  opponent: 'Owls', date: '2026-06-01', time: '18:30', side: 'away',
  profileId: 'seed-generic', profileVersion: 1, lineup: [], bench: [], notAttending: [],
});
const gameConfig = (id: string) => ({ ...makeConfig(), id });

async function forbidden(p: Promise<unknown>, what: string): Promise<void> {
  await assert.rejects(p, (e: unknown) => isGatewayError(e, 'forbidden'), `${what} must be FORBIDDEN`);
}

/**
 * The server decision for one action: a true capability must not be refused as FORBIDDEN
 * (a returned non-permission result such as ROW_VERSION_CONFLICT is acceptable); a false
 * capability must be refused as FORBIDDEN.
 */
async function serverDecision(capability: boolean, p: Promise<unknown>, what: string): Promise<void> {
  if (!capability) { await forbidden(p, what); return; }
  try {
    await p;
  } catch (e) {
    assert.ok(!isGatewayError(e, 'forbidden'), `${what}: capability is true but the Server refused it as FORBIDDEN`);
    throw e;
  }
}

async function createTeam(cloud: FakeCloud, ownerId: string, teamId: string, name: string): Promise<CloudGateway> {
  const gw = cloud.gateway(ownerId, nextId('device'));
  const created = await gw.createTeam(teamId, name);
  assert.ok(created.ok, 'setup: createTeam');
  return gw;
}

/** Invite and accept: the only path to a membership in the real model. */
async function addMember(
  cloud: FakeCloud, ownerGw: CloudGateway, teamId: string, user: { id: string; email: string }, role: Role,
): Promise<void> {
  const inv = await ownerGw.createInvitation(teamId, user.email, role);
  assert.ok(inv.ok, 'setup: createInvitation');
  const accepted = await cloud.gateway(user.id, nextId('device')).acceptInvitation(inv.code);
  assert.ok(accepted.ok, 'setup: acceptInvitation');
}

// ---------------------------------------------------------------------------------------------
// Property 5 (2.15): the mirror offers exactly what the Server allows.
// ---------------------------------------------------------------------------------------------
async function checkCapabilityCase(generatedRole: Role, isOwner: boolean, action: Action): Promise<void> {
  const cloud = new FakeCloud();
  const team = nextId('team');
  // The accountable Owner is a separate account except when the subject is the Owner.
  const subject = cloud.addUser(`${nextId('subject')}@example.com`, { teamAdmin: isOwner });
  const subjectGw = cloud.gateway(subject.id, nextId('device'));
  let ownerGw: CloudGateway = subjectGw;
  if (isOwner) {
    // Requirement 9.2: Owner powers belong to the actual creator/accountable Owner, so the
    // generated role is normalized to owner.
    const created = await subjectGw.createTeam(team, 'Subject owned team');
    assert.ok(created.ok, 'setup: Owner createTeam');
  } else {
    const owner = cloud.addUser(`${nextId('owner')}@example.com`);
    ownerGw = await createTeam(cloud, owner.id, team, 'Owner team');
    if (generatedRole === 'owner') {
      // Q-17: a non-owner Captain is made by the accountable Owner's changeRole.
      await addMember(cloud, ownerGw, team, subject, 'co_captain');
      const promoted = await ownerGw.changeRole(team, subject.id, 'owner');
      assert.ok(promoted.ok, 'setup: Owner changeRole to non-owner Captain');
    } else {
      await addMember(cloud, ownerGw, team, subject, generatedRole);
    }
  }
  const seeded = await ownerGw.savePlayers(team, [playerRow(nextId('player'))]);
  assert.ok(seeded.ok, 'setup: seed a player so view is observable');

  const role: Role = isOwner ? 'owner' : generatedRole;
  const caps = teamCapabilities({ role, isOwner });
  const what = `${action} (role=${role}, isOwner=${isOwner})`;
  switch (action) {
    case 'view': {
      const records = await subjectGw.teamRecords(team);
      assert.equal(records.players.length > 0, caps.view, `${what}: teamRecords visibility`);
      break;
    }
    case 'score':
      await serverDecision(caps.score, subjectGw.createGame(team, gameConfig(nextId('game'))), what);
      break;
    case 'editRoster':
      await serverDecision(caps.editRoster, subjectGw.savePlayers(team, [playerRow(nextId('player'))]), what);
      break;
    case 'schedule':
      await serverDecision(
        caps.schedule,
        subjectGw.saveScheduledGame(team, nextId('plan'), 0, scheduledPlan()),
        what,
      );
      break;
    case 'manageMembers':
      // A non-Captain role: Captain-level, not Owner-level.
      await serverDecision(
        caps.manageMembers,
        subjectGw.createInvitation(team, `${nextId('invitee')}@example.com`, 'viewer'),
        what,
      );
      break;
    case 'assignCaptains':
      // Inviting an owner is the Owner-only Captain-assignment path.
      await serverDecision(
        caps.assignCaptains,
        subjectGw.createInvitation(team, `${nextId('captain')}@example.com`, 'owner'),
        what,
      );
      break;
    case 'deleteTeam':
      await serverDecision(caps.deleteTeam, subjectGw.deleteTeam(team), what);
      break;
    case 'transfer': {
      // An active League Admin with quota available: eligibility is not the variable here.
      const recipient = cloud.addUser(`${nextId('recipient')}@example.com`);
      await serverDecision(caps.transfer, subjectGw.transferTeamOwnership(team, recipient.email), what);
      break;
    }
    case 'access': {
      // Reads are not FORBIDDEN for a member; the server decision is whether Captain/Owner emails show.
      const members = await subjectGw.listMembers(team);
      assert.ok(members.length > 0, `${what}: a member can list members`);
      assert.equal(members.some(m => m.email !== null), caps.access, `${what}: email visibility`);
      break;
    }
    case 'restoreGames': {
      // #85 (D-94 (4)): the Captain who discarded it is not the variable; the subject's restore is (undiscard_game).
      const gameId = nextId('game');
      assert.ok((await ownerGw.createGame(team, gameConfig(gameId))).ok, 'setup: createGame');
      assert.ok((await ownerGw.discardGame(gameId, 0)).ok, 'setup: discard for the team');
      await serverDecision(caps.restoreGames, subjectGw.undiscardGame(gameId), what);
      break;
    }
    case 'manageStartedSchedule': {
      // #125 (D-110): the Owner/Captain fixture creates and starts one prepared game; the subject tries the audited action.
      const planId = nextId('plan'), gameId = nextId('game');
      assert.ok((await ownerGw.saveScheduledGame(team, planId, 0, scheduledPlan())).ok, 'setup: saveScheduledGame');
      const started = await ownerGw.startScheduledGame(team, planId, nextId('device'), {
        ...gameConfig(gameId), opponent: 'Owls', date: '2026-06-01', side: 'away' as const,
      });
      assert.ok(started.ok, 'setup: startScheduledGame');
      await serverDecision(caps.manageStartedSchedule, subjectGw.manageStartedScheduledGame(team, planId, 2, 'remove', null), what);
      break;
    }
  }
}

test('Property 5: client capabilities equal server decisions (Requirements 9.1-9.5, 10.2, 10.3, 19.6)', async () => {
  await fc.assert(
    fc.asyncProperty(roleArb, fc.boolean(), actionArb, checkCapabilityCase),
    { numRuns: 100 },
  );
  // Deterministic sweep: every role x ownership x action combination at least once.
  for (const role of ['viewer', 'scorer', 'co_captain', 'owner'] as const) {
    for (const isOwner of [false, true]) {
      for (const action of ['view', 'score', 'editRoster', 'schedule', 'manageMembers', 'assignCaptains', 'deleteTeam', 'transfer', 'access', 'restoreGames', 'manageStartedSchedule'] as const) {
        await checkCapabilityCase(role, isOwner, action);
      }
    }
  }

  // Requirement 9.6: a Device_Team is server-free. The mirror must not widen it to Owner actions.
  const cloud = new FakeCloud();
  await fc.assert(
    fc.asyncProperty(roleArb, fc.boolean(), async (role, isOwner) => {
      const caps = teamCapabilities({ role, isOwner, deviceOnly: true });
      assert.deepEqual(caps, {
        view: true, score: true, editRoster: true, schedule: true,
        manageMembers: false, assignCaptains: false, deleteTeam: false, transfer: false, access: false, restoreGames: false,
        manageStartedSchedule: false, keepMyGame: false,
      });
      assert.equal(cloud.calls, 0, 'a Device_Team capability decision makes no Server call');
    }),
    { numRuns: 100 },
  );
});

// ---------------------------------------------------------------------------------------------
// Property 6 (2.16): a role in one team never grants access to another, and account-level
// League Admin / App Admin status never bypasses team membership.
// ---------------------------------------------------------------------------------------------
const isolationArb = fc.record({
  accounts: fc.array(fc.record({
    leagueAdmin: fc.boolean(),
    appAdmin: fc.boolean(),
    a: maybeRoleArb,
    b: maybeRoleArb,
  }), { minLength: 1, maxLength: 4 }),
  laRole: roleArb,
  aaRole: roleArb,
});

async function assertNoTeamAccess(gw: CloudGateway, teamId: string, gameId: string, what: string): Promise<void> {
  assert.deepEqual(await gw.teamRecords(teamId), { players: [], presets: [], profiles: [], plans: [] }, `${what}: teamRecords`);
  assert.deepEqual(await gw.listGames(teamId), [], `${what}: listGames`);
  assert.equal(await gw.gameConfig(gameId), null, `${what}: gameConfig`);
  assert.deepEqual(await gw.gameEvents(gameId, 0), [], `${what}: gameEvents`);
  await forbidden(gw.savePlayers(teamId, [playerRow(nextId('intruder'))]), `${what}: savePlayers`);
  await forbidden(gw.createInvitation(teamId, `${nextId('intruder')}@example.com`, 'viewer'), `${what}: createInvitation`);
  await forbidden(gw.deleteTeam(teamId), `${what}: deleteTeam`);
  await forbidden(gw.listMembers(teamId), `${what}: listMembers`);
  await forbidden(gw.createGame(teamId, gameConfig(nextId('game'))), `${what}: createGame`);
}

test('Property 6: isolation across teams (Requirements 10.1, 10.4)', async () => {
  await fc.assert(
    fc.asyncProperty(isolationArb, async ({ accounts: randomSpecs, laRole, aaRole }) => {
      const cloud = new FakeCloud();
      const ownerA = cloud.addUser(`${nextId('owner-a')}@example.com`);
      const ownerB = cloud.addUser(`${nextId('owner-b')}@example.com`);
      const teamA = nextId('team-a');
      const teamB = nextId('team-b');
      const gA = await createTeam(cloud, ownerA.id, teamA, 'Team A');
      const gB = await createTeam(cloud, ownerB.id, teamB, 'Team B');
      const gameA = nextId('game-a');
      const gameB = nextId('game-b');
      assert.ok((await gA.createGame(teamA, gameConfig(gameA))).ok, 'setup: game A');
      assert.ok((await gB.createGame(teamB, gameConfig(gameB))).ok, 'setup: game B');
      assert.ok((await gA.savePlayers(teamA, [playerRow(nextId('player'))])).ok, 'setup: roster A');
      assert.ok((await gB.savePlayers(teamB, [playerRow(nextId('player'))])).ok, 'setup: roster B');

      // Two guaranteed account-level cases: an active League Admin with no membership in team B,
      // and an App Admin with no membership in team A.
      const leagueAdmin = cloud.addUser(`${nextId('league-admin')}@example.com`, { teamAdmin: true });
      const appAdmin = cloud.addUser(`${nextId('app-admin')}@example.com`, { teamAdmin: false, appAdmin: true });
      const accounts = [
        { label: 'league-admin', user: leagueAdmin, a: laRole as Role | null, b: null as Role | null },
        { label: 'app-admin', user: appAdmin, a: null as Role | null, b: aaRole as Role | null },
        ...randomSpecs.map((s, i) => ({
          label: `random-${i}`,
          user: cloud.addUser(`${nextId(`random-${i}`)}@example.com`, { teamAdmin: s.leagueAdmin, appAdmin: s.appAdmin }),
          a: s.a,
          b: s.b,
        })),
      ];
      const laStatus = await cloud.gateway(leagueAdmin.id, nextId('device')).accountStatus();
      assert.equal(laStatus.league_admin?.active, true, 'setup: the League Admin is active');
      const aaStatus = await cloud.gateway(appAdmin.id, nextId('device')).accountStatus();
      assert.equal(aaStatus.is_app_admin, true, 'setup: the App Admin is active');
      assert.equal(aaStatus.league_admin, null, 'setup: App Admin has no League Admin allocation');

      for (const account of accounts) {
        if (account.a) await addMember(cloud, gA, teamA, account.user, account.a);
        if (account.b) await addMember(cloud, gB, teamB, account.user, account.b);
      }
      const expectedFor = (a: Role | null, b: Role | null): Map<string, Role> => {
        const expected = new Map<string, Role>();
        if (a) expected.set(teamA, a);
        if (b) expected.set(teamB, b);
        return expected;
      };
      const checks = [
        { label: 'owner-a', user: ownerA as { id: string; email: string }, expected: expectedFor('owner', null) },
        { label: 'owner-b', user: ownerB as { id: string; email: string }, expected: expectedFor(null, 'owner') },
        ...accounts.map(a => ({ label: a.label, user: a.user as { id: string; email: string }, expected: expectedFor(a.a, a.b) })),
      ];

      for (const check of checks) {
        const gw = cloud.gateway(check.user.id, nextId('device'));
        const teams = await gw.listTeams();
        const actual = new Map(teams.map(t => [t.id, t.role] as const));
        assert.deepEqual(
          [...actual.keys()].sort(), [...check.expected.keys()].sort(),
          `${check.label}: listTeams returns exactly its memberships`,
        );
        for (const [teamId, role] of check.expected) {
          assert.equal(actual.get(teamId), role, `${check.label}: role in ${teamId}`);
        }
        for (const [teamId, gameId] of [[teamA, gameA], [teamB, gameB]] as const) {
          if (check.expected.has(teamId)) continue;
          await assertNoTeamAccess(gw, teamId, gameId, `${check.label} -> ${teamId}`);
        }
      }
    }),
    { numRuns: 100 },
  );
});

// ---------------------------------------------------------------------------------------------
// Property 7 (2.17): every App Admin function refuses a Standard User, an active League Admin
// without App Admin, and a revoked League Admin, and refuses without changing state.
// ---------------------------------------------------------------------------------------------
const actorOrderArb = fc.shuffledSubarray<ActorKind>(['standard', 'league', 'revoked'], { minLength: 3, maxLength: 3 });
const adminCaseArb = fc.record({
  quota: fc.integer({ min: 1, max: 50 }),
  grant: fc.boolean(),
  approve: fc.boolean(),
});

test('Property 7: admin functions refuse non-admins (Requirement 2.8)', async () => {
  await fc.assert(
    fc.asyncProperty(adminCaseArb, actorOrderArb, async ({ quota, grant, approve }, order) => {
      const cloud = new FakeCloud();
      const admin = cloud.addUser(`${nextId('admin')}@example.com`, { teamAdmin: false, appAdmin: true });
      const ga = cloud.gateway(admin.id, nextId('device'));
      const owner = cloud.addUser(`${nextId('owner')}@example.com`);
      const team = nextId('team');
      await createTeam(cloud, owner.id, team, 'Ownership team');
      const recipient = cloud.addUser(`${nextId('recipient')}@example.com`);
      const target = cloud.addUser(`${nextId('target')}@example.com`, { teamAdmin: false });
      const requester = cloud.addUser(`${nextId('requester')}@example.com`, { teamAdmin: false });
      const request = await cloud.gateway(requester.id, nextId('device')).requestLeagueAdmin('Please');
      assert.ok(request.ok && request.status === 'pending', 'setup: a pending request exists');
      const requestId = request.request_id!;
      const revoked = cloud.addUser(`${nextId('revoked')}@example.com`);
      const revoke = await ga.adminSetLeagueAdmin(revoked.email, false);
      assert.ok(revoke.ok, 'setup: revoke the League Admin');
      const standard = cloud.addUser(`${nextId('standard')}@example.com`, { teamAdmin: false });
      const league = cloud.addUser(`${nextId('league')}@example.com`, { teamAdmin: true });
      const actors: Record<ActorKind, { id: string; email: string }> = { standard, league, revoked };

      const snapshot = async () => ({
        admins: await ga.adminListLeagueAdmins(),
        requests: await ga.adminListLeagueAdminRequests(),
        ownership: await ga.adminListTeamOwnership(),
      });
      const before = await snapshot();
      assert.ok(before.requests.some(r => r.request_id === requestId && r.status === 'pending'), 'setup: request is pending');
      assert.ok(before.admins.some(a => a.email === recipient.email && a.active), 'setup: recipient is an active League Admin');
      assert.ok(before.admins.some(a => a.email === revoked.email && !a.active), 'setup: actor is revoked');
      assert.ok(before.ownership.some(o => o.team_id === team), 'setup: team is in the ownership list');

      for (const kind of order) {
        const actor = actors[kind];
        const gw = cloud.gateway(actor.id, nextId('device'));
        const label = `${kind} actor`;
        await forbidden(gw.adminListLeagueAdminRequests(), `${label}: adminListLeagueAdminRequests`);
        await forbidden(gw.adminDecideLeagueAdminRequest(requestId, approve), `${label}: adminDecideLeagueAdminRequest`);
        await forbidden(gw.adminSetLeagueAdmin(target.email, grant), `${label}: adminSetLeagueAdmin`);
        await forbidden(gw.adminSetTeamQuota(recipient.email, quota), `${label}: adminSetTeamQuota`);
        await forbidden(gw.adminListLeagueAdmins(), `${label}: adminListLeagueAdmins`);
        await forbidden(gw.adminListTeamOwnership(), `${label}: adminListTeamOwnership`);
        await forbidden(gw.adminReassignTeamOwner(team, recipient.email), `${label}: adminReassignTeamOwner`);
        await forbidden(gw.adminListCaptainAccountRequests(), `${label}: adminListCaptainAccountRequests`);
        await forbidden(gw.adminDecideCaptainAccountRequest(requestId, approve), `${label}: adminDecideCaptainAccountRequest`);
        await forbidden(gw.adminSetCaptainAccount(target.email, grant), `${label}: adminSetCaptainAccount`);
      }

      const after = await snapshot();
      assert.deepEqual(after, before, 'refused admin calls must not change grants, requests, quotas or ownership');

      // Controls: the same arguments are valid for an App Admin, so the refusals above were
      // authorization failures rather than NOT_FOUND / INVALID.
      const decided = await ga.adminDecideCaptainAccountRequest(requestId, true);
      assert.ok(decided.ok, 'control: the request id exists and is pending');
      assert.deepEqual(
        await ga.adminDecideLeagueAdminRequest(requestId, true),
        { ok: false, code: 'ALREADY_DECIDED', status: 'approved' },
        'control: the v0.9.5 wrapper decided the same request',
      );
      const granted = await ga.adminSetLeagueAdmin(target.email, true);
      assert.ok(granted.ok, 'control: the target account exists');
      const revokedTarget = await ga.adminSetCaptainAccount(target.email, false);
      assert.ok(revokedTarget.ok, 'control: the v0.9.5 wrapper target exists');
      const reassigned = await ga.adminReassignTeamOwner(team, recipient.email);
      assert.ok(reassigned.ok, 'control: the team and eligible recipient exist');
      const quotaSet = await ga.adminSetTeamQuota(recipient.email, quota);
      assert.ok(quotaSet.ok, 'control: the quota target is an active League Admin');
    }),
    { numRuns: 100 },
  );
});