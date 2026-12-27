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
  assert.deepEqual(ids('regression', 'all'), ids('v1.2.3', 'all'));
});

test('unknown plans, empty groups and mixed invalid selections fail closed', () => {
  assert.throws(() => ids('unknown', 'all'));
  for (const bad of ['smoke,typo', '8,', 'discard,10', 'all,1', 'constructor', 'toString']) {
    assert.throws(() => ids('regression', bad));
  }
});
