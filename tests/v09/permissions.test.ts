// v0.9.6 (B-205, Q-17): the client mirror of the Requirement 9 permission matrix.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { TeamCapabilities } from '../../src/sync/permissions.ts';
import { teamCapabilities } from '../../src/sync/permissions.ts';
import type { Role } from '../../src/sync/gateway.ts';

const NONE: TeamCapabilities = {
  view: false, score: false, editRoster: false, schedule: false, manageMembers: false,
  assignCaptains: false, deleteTeam: false, transfer: false, access: false, restoreGames: false, manageStartedSchedule: false,
  keepMyGame: false,
};
const VIEWER: TeamCapabilities = { ...NONE, view: true };
const SCORER: TeamCapabilities = { ...VIEWER, score: true };
// #125 (D-110): removing or repointing a started scheduled game is the same Co-Captain+ level as scheduling.
// #149 (D-111): Keep my game is an app rule for Captain/Co-Captain only, not a Server permission boundary.
const CO_CAPTAIN: TeamCapabilities = { ...SCORER, editRoster: true, schedule: true, manageStartedSchedule: true, keepMyGame: true };
// #85 (D-25, D-94 (4)): restoring a team-discarded game, and its preview, is a Captain action.
const CAPTAIN: TeamCapabilities = { ...CO_CAPTAIN, manageMembers: true, access: true, restoreGames: true };
const OWNER: TeamCapabilities = { ...CAPTAIN, assignCaptains: true, deleteTeam: true, transfer: true };

const EXPECTED: Record<Role, TeamCapabilities> = {
  viewer: VIEWER,
  scorer: SCORER,
  co_captain: CO_CAPTAIN,
  owner: CAPTAIN,
};

test('the full Requirement 9 matrix: each Team_Role gets exactly its own actions', () => {
  for (const role of Object.keys(EXPECTED) as Role[]) {
    assert.deepEqual(teamCapabilities({ role }), EXPECTED[role], role);
  }
  assert.deepEqual(teamCapabilities({ role: null }), NONE, 'a non-member has no team actions');
  assert.deepEqual(teamCapabilities({}), NONE, 'no role and no ownership is no access');
});

test('Owner actions need ownership: a Captain who is not the Owner keeps Captain actions only', () => {
  assert.deepEqual(teamCapabilities({ role: 'owner', isOwner: false }), CAPTAIN);
  assert.deepEqual(teamCapabilities({ role: 'owner', isOwner: true }), OWNER);
  // Requirement 9.3 and 9.4: the Captain role alone never grants Captain changes or deletion.
  const captain = teamCapabilities({ role: 'owner' });
  assert.equal(captain.assignCaptains, false);
  assert.equal(captain.deleteTeam, false);
  assert.equal(captain.transfer, false);
  assert.equal(captain.manageMembers, true);
  assert.equal(captain.access, true);
});

test('a Viewer can only view', () => {
  const caps = teamCapabilities({ role: 'viewer' });
  assert.deepEqual(caps, VIEWER);
  assert.equal(caps.view, true);
  for (const key of Object.keys(caps) as (keyof TeamCapabilities)[]) {
    if (key !== 'view') assert.equal(caps[key], false, key);
  }
});

test('a Device_Team offers every local roster, lineup, scheduling and scoring action and no Access section', () => {
  const expected: TeamCapabilities = {
    ...NONE,
    view: true,
    score: true,
    editRoster: true,
    schedule: true,
  };
  // The role is irrelevant for a team that exists only on this device.
  assert.deepEqual(teamCapabilities({ deviceOnly: true }), expected);
  assert.deepEqual(teamCapabilities({ role: 'owner', isOwner: true, deviceOnly: true }), expected);
});
// #149 (D-111): Keep my game is an app rule, not a Server permission boundary. A Scorer keeps Download/Use cloud.
test('#149: Keep my game is offered only to a cloud Captain or Co-Captain', () => {
  assert.equal(teamCapabilities({}).keepMyGame, false);
  assert.equal(teamCapabilities({ role: null }).keepMyGame, false);
  assert.equal(teamCapabilities({ role: 'viewer' }).keepMyGame, false);
  assert.equal(teamCapabilities({ role: 'scorer' }).keepMyGame, false);
  assert.equal(teamCapabilities({ role: 'co_captain' }).keepMyGame, true);
  assert.equal(teamCapabilities({ role: 'owner' }).keepMyGame, true);
  assert.equal(teamCapabilities({ deviceOnly: true }).keepMyGame, false, 'a Device_Team has no cloud original to discard');
});
// #84 (WP-3b): one discard capability for every path (Stats → Games, the post-game box score, Game ⋯). Each path renders
// gameDiscard's answer, so the same role and copy state always get the same action, or the same reason it is unavailable.
test('#84: Discard offers the team-wide action to Captain, Co-Captain and the game\'s scorer, and device removal to every role', async () => {
  const { gameDiscard } = await import('../../src/sync/permissions.ts');
  const row = (scorer: string | null, discarded: string | null = null) => ({ scorer_user_id: scorer, discarded_at: discarded });
  const roles = ['owner', 'co_captain', 'scorer', 'viewer', null] as const;
  // A followed copy (downloaded; someone else scores it): the Captain and Co-Captain may discard it for the team (#46).
  assert.deepEqual(roles.map(role => gameDiscard({ role, row: row('u-other'), userId: 'u-me', online: true })),
    [{ team: true, device: true, reason: null }, { team: true, device: true, reason: null }, { team: false, device: true, reason: null },
      { team: false, device: true, reason: null }, { team: false, device: true, reason: null }]);
  // The scorer who holds the game may discard it for the team (D-25); a Viewer never.
  assert.equal(gameDiscard({ role: 'scorer', row: row('u-me'), userId: 'u-me', online: true }).team, true);
  assert.equal(gameDiscard({ role: 'viewer', row: row('u-me'), userId: 'u-me', online: true }).team, false);
  // A device-only game (no cloud row): removal from this device only, for anyone.
  assert.deepEqual(gameDiscard({ role: null, row: null, userId: null, online: false }), { team: false, device: true, reason: null });
  // Already discarded for the team, or offline: only the device removal is offered.
  assert.equal(gameDiscard({ role: 'owner', row: row(null, '2026-12-30T00:00:00Z'), userId: 'u-me', online: true }).team, false);
  assert.deepEqual(gameDiscard({ role: 'owner', row: row(null), userId: 'u-me', online: false }), { team: false, device: true, reason: null });
});
test('#84: unsent plays, a waiting start link or an open Conflict make Discard unavailable on every path, with the reason named', async () => {
  const { gameDiscard, DISCARD_REASON } = await import('../../src/sync/permissions.ts');
  const base = { role: 'owner' as const, row: { scorer_user_id: 'u-me', discarded_at: null }, userId: 'u-me', online: true };
  assert.deepEqual(gameDiscard({ ...base, unsent: 2 }), { team: false, device: false, reason: DISCARD_REASON.unsent });
  assert.deepEqual(gameDiscard({ ...base, conflict: true }), { team: false, device: false, reason: DISCARD_REASON.unsent });
  assert.deepEqual(gameDiscard({ ...base, awaitingLink: true, unsent: 3 }), { team: false, device: false, reason: DISCARD_REASON.link });
  assert.deepEqual(gameDiscard({ ...base, unsent: 0 }), { team: true, device: true, reason: null });
  assert.deepEqual(gameDiscard({ ...base, unsent: null }), { team: true, device: true, reason: null }, 'unknown acceptance does not block (unchanged)');
  for (const role of ['owner', 'co_captain', 'scorer', 'viewer', null] as const) {
    const blocked = gameDiscard({ ...base, role, unsent: 1 });
    assert.equal(blocked.team || blocked.device, false, `${role}: nothing that would lose plays`);
    assert.ok(blocked.reason);
  }
});
test('#84: the D-25 rule lives in the mirror; gameIntegrity re-exports the same function', async () => {
  const fromMirror = (await import('../../src/sync/permissions.ts')).mayDiscardForTeam;
  const fromIntegrity = (await import('../../src/sync/gameIntegrity.ts')).mayDiscardForTeam;
  assert.equal(fromIntegrity, fromMirror);
});
