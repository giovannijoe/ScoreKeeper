// v0.8.1: league profiles are based on an association (NSA, SPN or USSSA) and inherit its coed walk option, over-limit fence penalty and
// sacrifice-fly rule unless the league overrides them. The built-in profiles are Giovanni's leagues plus the three association templates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAssociation, ASSOCIATION_KEYS, COED_CHOICES, GLOBAL_DEFAULTS, profileGameplayDefaults, resolveSnapshots, ruleRows, SEED_PROFILES, statusOf, withAllStatus } from '../../src/domain/profiles.ts';
import type { LeagueProfile } from '../../src/domain/profiles.ts';
import { V080_SEED_PROFILES } from '../fixtures/seed-profiles-v0.8.0.ts';
import { pickProfile } from '../../src/domain/quickSetup.ts';
import { draftFor, exec, game, outs, runnerOn, withBases } from '../v05/helpers.ts';
import { reviewDestination } from '../../src/domain/review.ts';
import type { GameplayRules } from '../../src/domain/types.ts';

const builtIn = (id: string): LeagueProfile => { const p = SEED_PROFILES.find(x => x.profileId === id); assert.ok(p, id); return p; };
const setup = { innings: 7, runCap: 5, openLastInning: false };

test('Giovanni’s leagues: SNL is SPN (no fence); MLS Coed, MLS Mens and Whitby Coed are NSA; MLS fence HRs are 2, then up 1', () => {
  const snl = builtIn('seed-snl-spn'), coed = builtIn('seed-mls-coed'), mens = builtIn('seed-mls-mens'), whitby = builtIn('seed-whitby');
  assert.deepEqual([snl.basedOn, coed.basedOn, mens.basedOn, whitby.basedOn], ['SPN', 'NSA', 'NSA', 'NSA']);
  assert.equal(snl.gameplay.fence.mode, 'none');
  assert.deepEqual(snl.gameplay.coed.femaleOptionOuts, [], 'SPN: she must bat');
  for (const p of [coed, mens]) {
    assert.deepEqual([p.gameplay.fence.mode, p.gameplay.fence.initial, p.gameplay.fence.lead], ['match', 2, 1], p.name);
    assert.deepEqual([p.gameplay.mercy.enabled, p.gameplay.mercy.threshold, p.gameplay.mercy.afterInning], [true, 12, 5], p.name);
  }
  for (const p of [coed, mens, whitby]) {
    assert.deepEqual(p.gameplay.coed.femaleOptionOuts, [0, 1, 2], `${p.name}: NSA, she chooses`);
    assert.equal(p.gameplay.fence.penalty, 'dead-ball-out', `${p.name}: over-limit fence HR is an out`);
  }
  assert.deepEqual(SEED_PROFILES.map(p => p.name).sort(), ['Generic baseline (no association)', 'MLS Coed', 'MLS Mens', 'NSA template', 'SNL (Sunday Night Lights)', 'SPN template', 'USSSA template', 'Whitby Coed']);
});

test('association templates: NSA and USSSA she chooses, SPN she must bat; over-limit fence HR is an out; SPN and USSSA count any fielder’s catch as a sac fly', () => {
  const t = (a: string) => builtIn(`seed-${a.toLowerCase()}`).gameplay;
  assert.deepEqual(ASSOCIATION_KEYS, ['NSA', 'SPN', 'USSSA']);
  assert.deepEqual(ASSOCIATION_KEYS.map(a => t(a).coed.femaleOptionOuts), [[0, 1, 2], [], [0, 1, 2]]);
  assert.deepEqual(ASSOCIATION_KEYS.map(a => t(a).fence.penalty), ['dead-ball-out', 'dead-ball-out', 'dead-ball-out']);
  assert.deepEqual(ASSOCIATION_KEYS.map(a => t(a).sacFly), ['outfield', 'any-fielder', 'any-fielder']);
  assert.equal(statusOf(builtIn('seed-nsa').fieldStatus, 'sacFly'), 'unconfirmed', 'the NSA sac-fly rule is not yet checked against the rulebook');
  assert.equal(statusOf(builtIn('seed-spn').fieldStatus, 'sacFly'), 'confirmed');
  assert.deepEqual(COED_CHOICES, ['choose', 'must-bat'], 'USA Softball’s two-out option is no longer offered');
});

test('applying an association changes only the coed option, the over-limit penalty and the sac-fly rule; the league’s own values stay', () => {
  const mls = profileGameplayDefaults(builtIn('seed-mls-coed'), setup) as GameplayRules;
  const spn = applyAssociation(mls, 'SPN');
  assert.deepEqual(spn.coed.femaleOptionOuts, []); assert.equal(spn.sacFly, 'any-fielder'); assert.equal(spn.fence.penalty, 'dead-ball-out');
  const { coed: _a, fence: f1, sacFly: _b, ...rest1 } = mls, { coed: _c, fence: f2, sacFly: _d, ...rest2 } = spn;
  assert.deepEqual(rest2, rest1);
  assert.deepEqual({ ...f2, penalty: 'x' }, { ...f1, penalty: 'x' }, 'fence mode and limits are the league’s own');
});

test('every built-in profile builds a valid game once innings, run cap and ROE are set', () => {
  for (const p of SEED_PROFILES) {
    const g = { ...profileGameplayDefaults(p, setup), roeEnabled: false };
    const r = resolveSnapshots({ profile: p, gameplay: g, extraErrorRbiSelection: 'inherit', globals: GLOBAL_DEFAULTS });
    assert.deepEqual(r.problems, [], p.name);
  }
});

test('sacrifice fly: under the any-fielder rule an infielder’s catch with a run scoring is a sac fly; outfield-only keeps it an at-bat', () => {
  for (const [rule, expected] of [['any-fielder', [0, 1, 1]], ['outfield', [1, 0, 1]]] as const) {
    const s = withBases(game({ gameplay: g => ({ ...g, sacFly: rule }) }), 0b100), d = draftFor(s, 'airout', { caught: 'pop' });
    assert.equal(d.d.action.caughtBy, 'infield');
    const scored = reviewDestination(s, d.p, d.d, runnerOn(d.p, 3), 'home'), after = exec(s, scored.action, d.eventId), st = after.view.stats[d.p.batterId];
    assert.deepEqual([st.AB, st.SF, st.RBI], expected, rule);
    if (rule === 'any-fielder') assert.match(after.units[d.eventId].text, /sacrifice fly/);
  }
  // A game started before v0.8.1 has no sacFly rule: it keeps the outfield-only rule it was scored with.
  const old = withBases(game(), 0b100), d = draftFor(old, 'airout', { caught: 'pop' });
  assert.equal(old.config.league.gameplay.sacFly, undefined);
  const st = exec(old, reviewDestination(old, d.p, d.d, runnerOn(d.p, 3), 'home').action, d.eventId).view.stats[d.p.batterId];
  assert.deepEqual([st.AB, st.SF], [1, 0]);
  // With two out a caught ball is the third out: never a sac fly under either rule.
  const two = outs(withBases(game({ gameplay: g => ({ ...g, sacFly: 'any-fielder' }) }), 0b100), 2), t = draftFor(two, 'airout', { caught: 'pop' });
  assert.equal(exec(two, t.d.action, t.eventId).view.stats[t.p.batterId].SF, 0);
});

test('a profile saved before v0.8.1 has no sac-fly status: it reads as unconfirmed and its rule summary still lists the sac-fly rule', () => {
  const { sacFly: _s, ...older } = builtIn('seed-mls-coed').fieldStatus;
  assert.equal(statusOf(older, 'sacFly'), 'unconfirmed');
  assert.equal(withAllStatus(older).sacFly, 'unconfirmed'); assert.equal(withAllStatus(older).fence, 'confirmed');
  const rows = ruleRows(profileGameplayDefaults(builtIn('seed-mls-coed'), setup) as GameplayRules, older as never, 'CUSTOM statistics');
  assert.deepEqual(rows.find(r => r.field === 'sacFly'), { field: 'sacFly', label: 'Sacrifice fly', value: 'Outfielder’s catch only', status: 'unconfirmed' });
  assert.match(rows.find(r => r.field === 'coed')!.value, /Not coed/);
});

test('the v0.8.1 built-in profiles use new ids, so a version a user saved of a v0.8.0 built-in (for example seed-mls@2) stays selectable', () => {
  const old = new Set(V080_SEED_PROFILES.map(p => p.profileId).filter(id => id !== 'seed-generic'));
  for (const p of SEED_PROFILES) assert.equal(old.has(p.profileId), false, p.profileId);
  const keys = SEED_PROFILES.map(p => `${p.profileId}@${p.version}`);
  assert.equal(new Set(keys).size, keys.length);
  // seed-generic kept its id and version 1, unchanged except its name and notes, so a saved seed-generic@2+ never collides either.
  assert.equal(SEED_PROFILES.find(p => p.profileId === 'seed-generic')!.version, 1);
});

test('a remembered choice of a retired built-in (seed-mls@1, seed-snl@1) moves to its replacement; a profile the user saved under the old id wins', () => {
  assert.equal(pickProfile(SEED_PROFILES, 'seed-mls@1').name, 'MLS Coed');
  assert.equal(pickProfile(SEED_PROFILES, 'seed-snl@1').name, 'SNL (Sunday Night Lights)');
  const saved = { ...V080_SEED_PROFILES.find(p => p.profileId === 'seed-mls')!, version: 2, savedAt: '2026-11-20T00:00:00.000Z' };
  assert.equal(pickProfile([...SEED_PROFILES, saved], 'seed-mls@2').name, 'MLS Scarb Sat', 'the user’s own saved version stays selectable');
  assert.equal(pickProfile([...SEED_PROFILES, saved], 'seed-mls@1').version, 2, 'its newest saved version');
});
