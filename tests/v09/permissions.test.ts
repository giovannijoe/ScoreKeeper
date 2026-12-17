// v0.9.6 (B-205, Q-17): the client mirror of the Requirement 9 permission matrix.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { TeamCapabilities } from '../../src/sync/permissions.ts';
import { teamCapabilities } from '../../src/sync/permissions.ts';
import type { Role } from '../../src/sync/gateway.ts';

const NONE: TeamCapabilities = {
  view: false, score: false, editRoster: false, schedule: false, manageMembers: false,
  assignCaptains: false, deleteTeam: false, transfer: false, access: false,
};
const VIEWER: TeamCapabilities = { ...NONE, view: true };
const SCORER: TeamCapabilities = { ...VIEWER, score: true };
const CO_CAPTAIN: TeamCapabilities = { ...SCORER, editRoster: true, schedule: true };
const CAPTAIN: TeamCapabilities = { ...CO_CAPTAIN, manageMembers: true, access: true };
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
