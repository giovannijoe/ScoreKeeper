// v0.9.5 (B-113): sub-second sync states do not replace the shown status; failures and conflicts do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CALM_DELAY_MS, calmValue, initialCalm } from '../../src/sync/calmStatus.ts';

test('a transient state waits, then settles only if it is still current', () => {
  let s = initialCalm('cloud-saved');
  s = calmValue(s, 'syncing', 1_000, false);
  assert.equal(s.shown, 'cloud-saved');
  assert.equal(s.candidate, 'syncing');
  s = calmValue(s, 'syncing', 1_000 + CALM_DELAY_MS - 1, false);
  assert.equal(s.shown, 'cloud-saved', 'not yet');
  s = calmValue(s, 'syncing', 1_000 + CALM_DELAY_MS, false);
  assert.equal(s.shown, 'syncing');
  assert.equal(s.candidate, null);
});

test('a changing candidate restarts the wait, and returning to the shown state cancels it', () => {
  let s = initialCalm('local-saved');
  s = calmValue(s, 'syncing', 0, false);
  s = calmValue(s, 'cloud-saved', 200, false);
  assert.equal(s.shown, 'local-saved');
  assert.equal(s.candidate, 'cloud-saved');
  assert.equal(s.since, 200, 'the timer restarts for the new candidate');
  s = calmValue(s, 'local-saved', 250, false);
  assert.equal(s.candidate, null, 'back to the shown value: nothing pending');
  s = calmValue(s, 'cloud-saved', 300, false);
  s = calmValue(s, 'cloud-saved', 700, false);
  assert.equal(s.shown, 'cloud-saved');
});

test('failures and conflicts replace the status immediately', () => {
  let s = calmValue(initialCalm('cloud-saved'), 'syncing', 0, false);
  s = calmValue(s, 'conflict', 100, true);
  assert.equal(s.shown, 'conflict');
  assert.equal(s.candidate, null);
  s = calmValue(s, 'cloud-saved', 110, false);
  assert.equal(s.shown, 'conflict', 'recovery is calmed like any non-critical state');
});