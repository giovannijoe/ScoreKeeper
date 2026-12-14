// v0.9.5 (B-111): the stat-policy labels say what the team's scoring choices change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { seasonStatsLabel, statPolicyLabel } from '../../src/domain/statLabels.ts';

test('strict and team-choice labels are explicit in compact and long forms', () => {
  assert.equal(statPolicyLabel('strict'), 'Strict');
  assert.equal(statPolicyLabel('custom'), 'Team scoring choices');
  assert.equal(statPolicyLabel('custom', true), 'Includes team scoring choices: RBI on error');
  assert.equal(seasonStatsLabel('mixed'), 'Mixed');
  assert.equal(seasonStatsLabel('mixed', true), 'Mixed strict and team scoring choices');
  assert.equal(seasonStatsLabel('custom', true), 'Includes team scoring choices: RBI on error');
});