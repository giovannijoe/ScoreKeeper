import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { selectScenarios } from './plan.ts';

const ids = (plan: string, checks: string) => selectScenarios(plan, checks).map(s => s.check);

test('the release keeps its original scope and membership removal runs last', () => {
  assert.deepEqual(ids('v1.2.3', 'all'), [1, 2, 3, 4, 5, 7, 8, 9, 6]);
  assert.deepEqual(ids('v1.2.3', '9,8'), [8, 9]);
});

test('patches can combine existing coverage without a new version registration', () => {
  assert.deepEqual(ids('regression', 'smoke,discard'), [1, 8, 9]);
  assert.deepEqual(ids('regression', 'setup,access,conflict,6'), [3, 4, 5, 7, 6]);
  assert.deepEqual(ids('regression', 'prepared,smoke,1'), [1, 2]);
  // The regression catalog grows; the v1.2.3 release plan stays pinned to checks 1-9. Check 6 still runs last.
  assert.deepEqual(ids('regression', 'all'), [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 6]);
  // WP-8a (check 11): the late-arrival lineup move, alone or with the access and setup checks.
  assert.deepEqual(ids('regression', 'lineup'), [11]);
  assert.deepEqual(ids('regression', 'setup,lineup,smoke'), [1, 5, 11, 6]);
  assert.deepEqual(ids('regression', 'handoff,conflict'), [7, 10]);
  assert.deepEqual(ids('regression', '6,10'), [10, 6]);
  // WP-4 (check 12, #123): the team season from the cloud record, alone or with smoke; it runs before the membership removal.
  assert.deepEqual(ids('regression', 'season'), [12]);
  assert.deepEqual(ids('regression', 'season,smoke,6'), [1, 12, 6]);
});

test('unknown plans, empty groups and mixed invalid selections fail closed', () => {
  assert.throws(() => ids('unknown', 'all'));
  assert.throws(() => ids('v1.2.3', '10'));
  assert.throws(() => ids('v1.2.3', 'handoff'));
  assert.throws(() => ids('v1.2.3', '11'));
  assert.throws(() => ids('v1.2.3', 'lineup'));
  assert.throws(() => ids('v1.2.3', '12'));
  assert.throws(() => ids('v1.2.3', 'season'));
  for (const bad of ['smoke,typo', '8,', 'discard,13', 'all,1', 'constructor', 'toString']) {
    assert.throws(() => ids('regression', bad));
  }
});
