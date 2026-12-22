import assert from 'node:assert/strict';
import test from 'node:test';
import { ruleTemplateChoices, SEED_PROFILES, GLOBAL_DEFAULTS } from '../../src/domain/profiles.ts';
import { pickProfile, quickPlan } from '../../src/domain/quickSetup.ts';
import { validRuleTemplate } from '../../src/sync/ruleTemplates.ts';

test('a published revision supersedes its seed without replacing historical profile identities', () => {
  const seed = SEED_PROFILES[0];
  const saved = { ...seed, savedAt: '2026-12-01T00:00:00Z', version: 3 };
  const oldTeamCopy = { ...seed, profileId: 'team-team-id-seed-snl-spn' };
  const version2 = { ...seed, profileId: `template-${seed.profileId}`, version: 2 };
  const version3 = { ...version2, version: 3 };
  const history = [seed, saved, oldTeamCopy, version2, version3];
  assert.deepEqual(ruleTemplateChoices(history), [version3]);
  assert.equal(pickProfile(ruleTemplateChoices(history), `${seed.profileId}@1`), version3);
  assert.equal(history.find(p => p.profileId === version2.profileId && p.version === 2), version2);
  assert.equal(validRuleTemplate(version3), true);
  assert.equal(validRuleTemplate({ ...version3, gameplay: {} }), false);
});

test('quick setup treats both ROE team defaults as explicit and keeps prompting without one', () => {
  const base = { teamName: 'Team', opponent: 'Owls', date: '2026-12-19', side: 'away' as const,
    innings: 7, runCap: 5, openLastInning: false, coed: false, lineup: [{ id: 'one', name: 'Batter', number: '1' }], bench: [] };
  const profile = SEED_PROFILES[0];
  assert.equal(quickPlan(base, profile, GLOBAL_DEFAULTS, 'game').config, null);
  for (const setting of [true, false]) {
    const plan = quickPlan(base, profile, GLOBAL_DEFAULTS, 'game', setting);
    assert.equal(plan.roe, setting);
    assert.equal(plan.config?.league.gameplay.roeEnabled, setting);
  }
});
