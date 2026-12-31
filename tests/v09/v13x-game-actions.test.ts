// v1.3.1 WP-6 (Requirement 10): every Game page action comes from the capability mirror.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { addToTeamTarget, GAME_ACTION_REASON, gameActions, gameDiscard } from '../../src/sync/permissions.ts';
import { gamePageCloudTeam } from '../../src/sync/gamePage.ts';
import { gameIndex } from '../../src/sync/gameIndex.ts';
import { mayReopen } from '../../src/sync/gameIntegrity.ts';

const base = {
  role: 'scorer' as const,
  userId: 'u1',
  row: { scorer_user_id: 'u2', discarded_at: null, status: 'active' },
  lifecycle: 'live' as const,
  copy: 'following' as const,
  holder: 'other-device' as const,
  teamGame: true,
  online: true,
};
const allowed = (a: ReturnType<typeof gameActions>, id: keyof ReturnType<typeof gameActions>) => a[id].allowed;

test('a Viewer follows without game actions, and each hidden action has a reason', () => {
  const a = gameActions({ ...base, role: 'viewer' });
  assert.equal(allowed(a, 'resume'), false);
  assert.equal(allowed(a, 'takeOver'), false);
  assert.equal(allowed(a, 'reopen'), false);
  assert.equal(allowed(a, 'discardTeam'), false);
  assert.equal(allowed(a, 'discardDevice'), true); // removing a download they can read
  assert.equal(allowed(a, 'saveFile'), true);
  for (const id of ['resume', 'takeOver', 'reopen', 'discardTeam'] as const) assert.ok(a[id].reason, `${id} has a reason`);
});

test('the game\'s scorer may discard it for the team; a different Scorer may not (D-25)', () => {
  assert.equal(allowed(gameActions({ ...base, userId: 'u2' }), 'discardTeam'), true);
  assert.equal(allowed(gameActions({ ...base, userId: 'u1' }), 'discardTeam'), false);
});

test('a Captain takes over a live game, a Co-Captain reopens a Final, and only a Captain restores (D-25, D-27)', () => {
  const captain = gameActions({ ...base, role: 'owner' });
  assert.equal(allowed(captain, 'takeOver'), true);
  assert.equal(allowed(captain, 'discardTeam'), true);
  const final = { ...base, lifecycle: 'final' as const, row: { ...base.row, status: 'complete' } };
  assert.equal(allowed(gameActions({ ...final, role: 'co_captain' }), 'reopen'), true);
  assert.equal(allowed(gameActions({ ...final, role: 'scorer' }), 'reopen'), false);
  const discarded = { ...base, lifecycle: 'discarded' as const, row: { ...base.row, discarded_at: '2026-12-30T00:00:00Z' } };
  assert.equal(allowed(gameActions({ ...discarded, role: 'owner' }), 'restore'), true);
  assert.equal(allowed(gameActions({ ...discarded, role: 'co_captain' }), 'restore'), false);
  assert.equal(allowed(gameActions({ ...discarded, role: 'owner' }), 'discardTeam'), false);
  // A discarded game preview has Restore as its only action (Requirement 14).
  for (const id of ['resume', 'takeOver', 'reopen', 'discardTeam', 'discardDevice'] as const) assert.equal(allowed(gameActions({ ...discarded, role: 'owner' }), id), false, id);
});

test('take-over needs a Scorer: a Captain, or the same person on another device', () => {
  assert.equal(allowed(gameActions({ ...base, role: 'scorer', userId: 'u2' }), 'takeOver'), true);
  assert.equal(allowed(gameActions({ ...base, role: 'scorer', userId: 'u3' }), 'takeOver'), false);
  assert.equal(allowed(gameActions({ ...base, role: 'co_captain' }), 'takeOver'), false);
  assert.equal(allowed(gameActions({ ...base, role: 'viewer' }), 'takeOver'), false);
  assert.equal(allowed(gameActions({ ...base, role: 'owner', holder: 'this-device', copy: 'scoring-here' }), 'takeOver'), false);
  assert.equal(allowed(gameActions({ ...base, role: 'owner', lifecycle: 'final' }), 'takeOver'), false);
});

test('claim (Score this game) needs a Scorer and a live team game nobody scores, as ScoringElsewhere and claim_scoring do', () => {
  const nobody = { ...base, holder: 'nobody' as const, row: { ...base.row, scorer_user_id: null } };
  for (const role of ['scorer', 'co_captain', 'owner'] as const) assert.equal(allowed(gameActions({ ...nobody, role }), 'claim'), true, role);
  assert.equal(allowed(gameActions({ ...nobody, role: 'viewer' }), 'claim'), false);
  assert.equal(gameActions({ ...nobody, role: 'viewer' }).claim.reason, 'Only a team member who may score can do this.');
  // Held by another device, by this device, unknown, Final, discarded or device-only: no claim, each with its reason.
  for (const input of [
    { ...nobody, holder: 'other-device' as const },
    { ...nobody, holder: 'this-device' as const, copy: 'scoring-here' as const },
    { ...nobody, holder: 'unknown' as const },
    { ...nobody, lifecycle: 'final' as const },
    { ...nobody, lifecycle: 'discarded' as const, row: { ...nobody.row, discarded_at: '2026-12-30T00:00:00Z' } },
    { ...nobody, teamGame: false, role: null, row: null, copy: 'device-only' as const },
  ]) {
    const a = gameActions({ ...input, role: input.role ?? null });
    assert.equal(a.claim.allowed, false, JSON.stringify(input));
    assert.ok(a.claim.reason, `claim has a reason for ${JSON.stringify(input)}`);
  }
  // Take over and claim never apply to the same game at once.
  for (const holder of ['nobody', 'other-device', 'this-device', 'unknown'] as const) {
    const a = gameActions({ ...base, role: 'owner', holder });
    assert.ok(!(a.claim.allowed && a.takeOver.allowed), holder);
  }
});

test('Resume is only for a game this device scores, and Save game file for a readable game', () => {
  assert.equal(allowed(gameActions({ ...base, copy: 'scoring-here', holder: 'this-device' }), 'resume'), true);
  assert.equal(allowed(gameActions({ ...base, copy: 'following' }), 'resume'), false);
  assert.equal(allowed(gameActions({ ...base, copy: 'not-here' }), 'resume'), false);
  assert.equal(allowed(gameActions({ ...base, teamGame: false, role: null, row: null, copy: 'device-only', holder: 'this-device' }), 'resume'), true);
  assert.equal(allowed(gameActions({ ...base, teamGame: false, role: null, row: null, copy: 'device-only', holder: 'this-device' }), 'saveFile'), true);
});

test('unsent plays and a waiting scheduled start block both discard actions, as gameDiscard does', () => {
  for (const extra of [{ unsent: 2 }, { conflict: true }, { awaitingLink: true }]) {
    const input = { ...base, ...extra };
    const a = gameActions(input), d = gameDiscard(input);
    assert.equal(allowed(a, 'discardTeam'), d.team);
    assert.equal(allowed(a, 'discardDevice'), d.device);
    assert.equal(a.discardTeam.reason, d.reason);
  }
});

test('mayReopen stays exported from gameIntegrity for existing callers', () => {
  assert.equal(mayReopen('co_captain', { status: 'complete', discarded_at: null }), true);
  assert.equal(mayReopen('scorer', { status: 'complete', discarded_at: null }), false);
});
test('D-100 (#69): Add this game to <team> is for a device-only game whose name matches a cloud team the account can score for', () => {
  const device = { ...base, teamGame: false, role: null, row: null, copy: 'device-only' as const, holder: 'this-device' as const };
  for (const role of ['scorer', 'co_captain', 'owner'] as const) {
    for (const lifecycle of ['live', 'final'] as const) assert.equal(allowed(gameActions({ ...device, lifecycle, addTarget: { role } }), 'addToTeam'), true, `${role} ${lifecycle}`);
  }
  const viewer = gameActions({ ...device, addTarget: { role: 'viewer' } });
  assert.equal(viewer.addToTeam.allowed, false);
  assert.equal(viewer.addToTeam.reason, 'Only a team member who may score can do this.');
  for (const addTarget of [undefined, null]) {
    const none = gameActions({ ...device, addTarget });
    assert.equal(none.addToTeam.allowed, false);
    assert.equal(none.addToTeam.reason, 'No cloud team of this account has this game’s team name.');
  }
  // A team's game, a teammate's downloaded copy, or a discarded game is never added again.
  assert.equal(gameActions({ ...base, role: 'owner', addTarget: { role: 'owner' } }).addToTeam.reason, 'This game already belongs to a team.');
  assert.equal(allowed(gameActions({ ...base, copy: 'following', role: 'owner', addTarget: { role: 'owner' } }), 'addToTeam'), false);
  assert.equal(allowed(gameActions({ ...device, lifecycle: 'discarded', addTarget: { role: 'owner' } }), 'addToTeam'), false);
  assert.equal(allowed(gameActions({ ...device, copy: 'unknown', addTarget: { role: 'owner' } }), 'addToTeam'), false);
});

test('#69 review: Add to team checks the role before it picks a team, so a Viewer match never hides a Scorer match', () => {
  const viewerTeam = { teamId: 't-view', name: 'Mavericks' }, scorerTeam = { teamId: 't-score', name: ' mavericks ' };
  const target = addToTeamTarget('Mavericks', [{ team: viewerTeam, role: 'viewer' }, { team: scorerTeam, role: 'scorer' }]);
  assert.equal(target?.team.teamId, 't-score', 'the team this account may score for, whatever the order');
  assert.equal(target?.several, undefined);
  // Only a Viewer match: it is returned, so the action says why it is unavailable.
  const viewerOnly = addToTeamTarget('Mavericks', [{ team: viewerTeam, role: 'viewer' }]);
  assert.equal(viewerOnly?.team.teamId, 't-view');
  const device = { ...base, teamGame: false, copy: 'device-only' as const, holder: 'this-device' as const, row: null, role: null };
  assert.equal(gameActions({ ...device, addTarget: viewerOnly }).addToTeam.reason, GAME_ACTION_REASON.onlyScorer);
  // Two teams of that name this account may score for: neither is chosen, and the action says so.
  const both = addToTeamTarget('Mavericks', [{ team: scorerTeam, role: 'scorer' }, { team: { teamId: 't-cap', name: 'Mavericks' }, role: 'owner' }]);
  assert.equal(both?.several, true);
  assert.equal(allowed(gameActions({ ...device, addTarget: both }), 'addToTeam'), false);
  assert.equal(gameActions({ ...device, addTarget: both }).addToTeam.reason, GAME_ACTION_REASON.addToTeamSeveral);
  assert.equal(addToTeamTarget('Owls', [{ team: scorerTeam, role: 'scorer' }]), null);
});
test('#82 review: a saved game of a device team is no cloud team\'s game on the Game page, so it keeps its device actions', () => {
  // The index keeps the device team chosen at Start as the entry's team (src/sync/gameIndex.ts).
  const index = gameIndex({ rows: [], local: [{ gameId: 'g-dev', plays: 6, final: true, open: false, unsent: 0, deviceTeamId: 'device-team' }],
    conflicts: new Set(), plans: [], device: { userId: 'u1', deviceId: 'd1' } });
  const entry = index.get('g-dev')!;
  assert.equal(entry.teamId, 'device-team');
  assert.equal(entry.copy, 'device-only');
  assert.equal(gamePageCloudTeam(entry, undefined), null, 'before the fix any team ID made it a team game');
  const actions = gameActions({ role: null, row: null, userId: 'u1', online: true, lifecycle: 'final', copy: entry.copy, holder: entry.holder,
    teamGame: !!gamePageCloudTeam(entry, undefined), addTarget: { role: 'scorer' } });
  assert.equal(allowed(actions, 'discardDevice'), true, 'Discard from this device');
  assert.equal(allowed(actions, 'addToTeam'), true, 'Add this game to <team>');
  assert.equal(allowed(actions, 'discardTeam'), false);
  // A cloud team's game stays one: by its row, or by this device's cloud binding before the team accepted any play.
  assert.equal(gamePageCloudTeam({ teamId: 't1', copy: 'following' }, undefined), 't1');
  assert.equal(gamePageCloudTeam({ teamId: 't1', copy: 'scoring-here' }, undefined), 't1');
  assert.equal(gamePageCloudTeam(null, 't1'), 't1');
  assert.equal(gamePageCloudTeam(null, undefined), null);
});
