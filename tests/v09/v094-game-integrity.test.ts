// v0.9.4 (B-101, B-102, B-106): who may discard for the team or reopen, the duplicate-game warning, and the in-progress list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { duplicateGames, inProgressElsewhere, mayDiscardForTeam, mayReopen } from '../../src/sync/gameIntegrity.ts';
import { canEditRoster, canScore, hasRole } from '../../src/sync/gateway.ts';
import type { CloudGameRow, Role } from '../../src/sync/gateway.ts';

const row = (over: Partial<CloudGameRow> = {}): CloudGameRow => ({ id: 'g1', team_id: 't', config_hash: 'h', version: 3, head_hash: 'h', status: 'active', us: 0, them: 0, result: null,
  game_date: '2026-06-01', opponent: 'Owls', side: 'away', scorer_user_id: 'u-s', scorer_device_id: 'd', authority_epoch: 1, discarded_at: null, updated_at: '', ...over });

test('roles: Captain > Co-Captain > Scorer > Viewer; roster editing is Co-Captain and up, scoring is Scorer and up; an unknown role reads only', () => {
  const all: (Role | null)[] = ['owner', 'co_captain', 'scorer', 'viewer', null];
  assert.deepEqual(all.map(canEditRoster), [true, true, false, false, false]);
  assert.deepEqual(all.map(canScore), [true, true, true, false, false]);
  assert.equal(hasRole('admin' as Role, 'viewer'), false);
});

test('discard for the team: Captain, Co-Captain, or the scorer who holds the game; never a viewer, and never twice', () => {
  assert.equal(mayDiscardForTeam('owner', row(), 'u-x'), true);
  assert.equal(mayDiscardForTeam('co_captain', row(), 'u-x'), true);
  assert.equal(mayDiscardForTeam('scorer', row(), 'u-s'), true, 'the holder');
  assert.equal(mayDiscardForTeam('scorer', row(), 'u-x'), false, 'another scorer');
  assert.equal(mayDiscardForTeam('viewer', row({ scorer_user_id: 'u-v' }), 'u-v'), false);
  assert.equal(mayDiscardForTeam('owner', row({ discarded_at: '2026-06-01T00:00:00Z' }), 'u-x'), false);
  assert.equal(mayDiscardForTeam('owner', null, 'u-x'), false, 'a game the cloud does not list');
});

test('reopen: only a Final game, only Captain or Co-Captain', () => {
  assert.deepEqual((['owner', 'co_captain', 'scorer', 'viewer'] as Role[]).map(r => mayReopen(r, row({ status: 'complete' }))), [true, true, false, false]);
  assert.equal(mayReopen('owner', row()), false);
  assert.equal(mayReopen('owner', row({ status: 'complete', discarded_at: 'x' })), false);
});

test('duplicate warning: same team, date and opponent (any case or spacing), active and not discarded; the new game itself is not counted', () => {
  const rows = [row(), row({ id: 'g2', opponent: '  owls ' }), row({ id: 'g3', status: 'complete' }), row({ id: 'g4', discarded_at: 'x' }), row({ id: 'g5', game_date: '2026-06-02' }), row({ id: 'g6', team_id: 'other' }), row({ id: 'g7', opponent: 'Hawks' })];
  assert.deepEqual(duplicateGames(rows, 't', '2026-06-01', 'OWLS').map(r => r.id), ['g1', 'g2']);
  assert.deepEqual(duplicateGames(rows, 't', '2026-06-01', 'Owls', 'g1').map(r => r.id), ['g2']);
});

test('in progress elsewhere: a cloud game with no plays yet is not listed', () => {
  assert.equal(inProgressElsewhere(row()), true);
  assert.equal(inProgressElsewhere(row({ version: 0 })), false);
  assert.equal(inProgressElsewhere(row({ status: 'complete' })), false);
  assert.equal(inProgressElsewhere(row({ discarded_at: 'x' })), false);
});
