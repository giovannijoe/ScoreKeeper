// v0.9.5 (B-110): a team's copy of a rule template starts proposed; Captain confirmation creates the next version.
import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmationLabel, RULE_GROUPS, SEED_PROFILES, teamCopyFromTemplate, withConfirmation } from '../../src/domain/profiles.ts';

const seed = SEED_PROFILES.find(p => p.profileId === 'seed-snl-spn')!;

test('a team copy starts with every rule proposed and ROE off, without changing the protected seed', () => {
  const copy = teamCopyFromTemplate(seed, { profileId: 'team-t1-seed-snl-spn', name: 'SNL · Sluggers' });
  assert.equal(copy.profileId, 'team-t1-seed-snl-spn');
  assert.equal(copy.version, 1);
  assert.equal(copy.gameplay.roeEnabled, false);
  assert.equal(confirmationLabel(copy), 'proposed');
  assert.ok(Object.values(copy.fieldStatus).every(s => s === 'proposed'));
  assert.notEqual(copy.fieldStatus, seed.fieldStatus);
  assert.equal(seed.gameplay.roeEnabled, false);
  assert.notEqual(seed.name, copy.name);
  assert.deepEqual(RULE_GROUPS.map(g => g.label), ['Field and game rules', 'Scorekeeping choices']);
});

test('confirm-all and multi-select confirmation produce a new version and leave the old one untouched', () => {
  const copy = teamCopyFromTemplate(seed, { profileId: 'team-t1-seed-snl-spn', name: 'SNL · Sluggers', version: 3 });
  const all = { ...withConfirmation(copy, 'all'), version: copy.version + 1 };
  assert.equal(all.version, 4);
  assert.equal(confirmationLabel(all), 'confirmed');
  assert.equal(confirmationLabel(copy), 'proposed', 'the earlier version is untouched');
  const some = { ...withConfirmation(copy, ['innings', 'roe']), version: copy.version + 1 };
  assert.equal(some.fieldStatus.innings, 'confirmed');
  assert.equal(some.fieldStatus.roe, 'confirmed');
  assert.equal(some.fieldStatus.fence, 'proposed');
  assert.equal(confirmationLabel(some), 'partly confirmed');
});