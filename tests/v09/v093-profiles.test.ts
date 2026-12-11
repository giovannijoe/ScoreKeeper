// v0.9.3 (F8): lists show the current version of each rule profile; older versions are hidden, never deleted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { currentProfiles, SEED_PROFILES } from '../../src/domain/profiles.ts';
import { pickProfile } from '../../src/domain/quickSetup.ts';

const generic = SEED_PROFILES.find(p => p.profileId === 'seed-generic')!;
const v2 = { ...generic, version: 2, savedAt: '2026-12-01T00:00:00.000Z' }, v3 = { ...generic, version: 3, savedAt: '2026-12-02T00:00:00.000Z' };

test('the highest version of each profile is kept, in the order given; other profiles are untouched', () => {
  const [a, b] = SEED_PROFILES.filter(p => p.profileId !== 'seed-generic');
  const list = [a, v2, generic, v3, b];
  assert.deepEqual(currentProfiles(list), [a, v3, b]);
  assert.equal(list.length, 5, 'the input (what is stored) is not changed');
  assert.deepEqual(currentProfiles(SEED_PROFILES), [...SEED_PROFILES], 'built-in profiles have one version each');
});
test('a remembered older version still resolves to the current version of the same profile', () => {
  assert.equal(pickProfile([generic, v2, v3], 'seed-generic@1'), v3);
});
