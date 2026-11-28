// v0.6 Task 3: field status is metadata only; ROE inheritance; effective-rule summary; unresolved-rule reporting; snapshots stay immutable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { assumedRules, defaultProfile, gameplayProblems, GLOBAL_DEFAULTS, isUserProfile, profileGameplayDefaults, resolveSnapshots, roePreload, RULE_FIELDS, ruleRows, unresolvedRules, verifySnapshotHashes } from '../../src/domain/profiles.ts';
// v0.8.1: these tests keep the built-in profiles they were written for (frozen v0.8.0 copy).
import { V080_SEED_PROFILES as SEED_PROFILES } from '../fixtures/seed-profiles-v0.8.0.ts';
import type { LeagueProfile } from '../../src/domain/profiles.ts';
import { createGame } from '../../src/domain/engine.ts';
import type { FieldStatus, GameConfig, GameplayRules, RuleField } from '../../src/domain/types.ts';
import { exec, makeConfig, play, seed } from '../v05/helpers.ts';

const setup = { innings: 7, runCap: 5, openLastInning: false };
const mine = (over: Partial<LeagueProfile> = {}): LeagueProfile => ({ ...seed('seed-generic'), profileId: 'local-1', version: 1, name: 'Friday Rec', savedAt: '2026-11-10T10:00:00.000Z', ...over });
const withStatus = (p: LeagueProfile, s: FieldStatus): LeagueProfile => ({ ...p, fieldStatus: Object.fromEntries(RULE_FIELDS.map(f => [f, s])) as Record<RuleField, FieldStatus> });
/** Every adjudication-prone value settled. */
const settled = (g: GameplayRules): GameplayRules => ({ ...g, absence: { ...g.absence, policy: 'skip' }, reentry: 'allowed', calledScore: 'actual', fence: { ...g.fence, penalty: 'dead-ball-out' } });

test('AUDIT: field status never changes gameplay values, validation, or the game the engine runs; only the label differs', () => {
  for (const id of ['seed-generic', 'seed-mls', 'seed-snl', 'seed-match-equal']) {
    const p = seed(id), g = settled(profileGameplayDefaults(p, setup)), roe = { ...g, roeEnabled: true };
    const outcomes = (['confirmed', 'proposed', 'unconfirmed'] as FieldStatus[]).map(s => resolveSnapshots({ profile: withStatus(p, s), gameplay: roe, extraErrorRbiSelection: 'inherit', globals: GLOBAL_DEFAULTS }));
    for (const o of outcomes) { assert.deepEqual(o.league.gameplay, outcomes[0].league.gameplay, id); assert.deepEqual(o.problems, outcomes[0].problems, id); assert.deepEqual(o.stat, outcomes[0].stat); assert.deepEqual(o.league.valueOrigins, outcomes[0].league.valueOrigins); }
    assert.notEqual(outcomes[0].league.hash, outcomes[1].league.hash, 'the label is recorded in the snapshot (audit), so the hash differs');
    assert.deepEqual(outcomes.map(o => Object.values(o.league.fieldStatus)[0]), ['confirmed', 'proposed', 'unconfirmed']);
  }
});
test('AUDIT: two games that differ only in field status play identically', () => {
  const build = (s: FieldStatus): GameConfig => {
    const base = makeConfig(), p = withStatus(seed('seed-generic'), s), g = profileGameplayDefaults(p, setup);
    const r = resolveSnapshots({ profile: p, gameplay: { ...g, roeEnabled: false }, extraErrorRbiSelection: 'inherit', globals: GLOBAL_DEFAULTS });
    return { ...base, rules: { innings: g.innings, runCap: g.runCap, openLastInning: g.openLastInning, outsPerHalf: 3 }, league: r.league, stat: r.stat };
  };
  const run = (c: GameConfig) => { const r = createGame(c); assert.ok(r.ok); return r.ok ? exec(play(play(play(r.state, '1B'), 'K'), 'HR'), { type: 'endHalf', reason: 'early', note: 'x' }) : null!; };
  const a = run(build('confirmed')), b = run(build('unconfirmed'));
  const key = (s: typeof a) => ({ score: s.view.score, inning: s.view.inning, half: s.view.half, status: s.view.status, outs: s.view.outs, stats: s.view.stats, texts: Object.values(s.units).map(u => u.text) });
  assert.deepEqual(key(a), key(b)); assert.deepEqual(a.config.rules, b.config.rules); assert.deepEqual(a.config.league.gameplay, b.config.league.gameplay);
});
test('AUDIT: what does change behaviour is the VALUE (unresolved / unconfirmed values), and Start validation ignores status', () => {
  const g = profileGameplayDefaults(seed('seed-match-equal'), setup);
  assert.deepEqual(gameplayProblems(g), [], 'an unconfirmed fence label is a valid value; it does not block Start');
  assert.deepEqual(gameplayProblems({ ...g, fence: { ...g.fence, label: '' } }).length, 1, 'but an unlabeled unconfirmed fence does');
});

test('ROE inheritance: seeds and unflagged profiles never preload; only a user-saved, explicitly configured profile does', () => {
  for (const p of SEED_PROFILES) { assert.equal(isUserProfile(p), false); assert.equal(roePreload(p), null, p.name); }
  const on = { ...mine().gameplay, roeEnabled: true };
  assert.equal(roePreload(mine({ gameplay: on })), null, 'saved before v0.6 (no flag): ROE true is not proof of a decision');
  assert.equal(roePreload(mine({ gameplay: on, roeConfigured: false })), null, 'saved with ROE unchosen');
  assert.equal(roePreload(mine({ gameplay: on, roeConfigured: true })), true);
  assert.equal(roePreload(mine({ roeConfigured: true })), false, 'an explicit OFF is a real decision, not "unspecified"');
  const seedLike = { ...seed('seed-snl'), roeConfigured: true };
  assert.equal(roePreload(seedLike), null, 'a flag on a profile that was never saved by the user is ignored');
  assert.equal(roePreload({ ...mine({ roeConfigured: true }), savedAt: undefined }), null);
});
test('defaultProfile: newest saved user profile, else the first listed', () => {
  const list = [...SEED_PROFILES];
  assert.equal(defaultProfile(list), list[0]);
  const older = mine({ profileId: 'local-a', savedAt: '2026-11-01T00:00:00.000Z' }), newer = mine({ profileId: 'local-b', savedAt: '2026-11-09T00:00:00.000Z' });
  assert.equal(defaultProfile([...list, older, newer]).profileId, 'local-b');
});

test('unresolved rules come from values: each seed lists what the umpire may have to rule on; a settled profile lists nothing', () => {
  const fields = (id: string) => unresolvedRules(profileGameplayDefaults(seed(id), setup)).map(r => r.field);
  assert.deepEqual(fields('seed-generic'), ['absence', 'reentry', 'calledScore']);
  assert.deepEqual(fields('seed-snl'), ['absence', 'reentry', 'calledScore'], 'no fence: no fence ruling');
  assert.deepEqual(fields('seed-mls'), ['fencePenalty', 'absence', 'reentry', 'calledScore']);
  assert.deepEqual(fields('seed-match-equal'), ['fence', 'absence', 'reentry', 'calledScore']);
  assert.match(unresolvedRules(profileGameplayDefaults(seed('seed-match-equal'), setup))[0].detail, /match-and \(=\).*not defined/);
  assert.deepEqual(unresolvedRules(settled(profileGameplayDefaults(seed('seed-mls'), setup))), []);
  // Confirming a status label does NOT make an unresolved value resolved.
  assert.deepEqual(unresolvedRules(profileGameplayDefaults(withStatus(seed('seed-generic'), 'confirmed'), setup)).map(r => r.field), ['absence', 'reentry', 'calledScore']);
});
test('unconfirmed rules that are off or not set are reported as not known, never silently as disabled', () => {
  const g = profileGameplayDefaults(seed('seed-snl'), setup), s = seed('seed-snl').fieldStatus;
  const a = assumedRules(g, s).map(x => [x.field, x.value]);
  assert.deepEqual(a, [['coed', 'not coed'], ['time', 'no time limit'], ['mercy', 'no mercy rule']]);
  assert.deepEqual(assumedRules(g, { ...s, mercy: 'confirmed', time: 'proposed' }).map(x => x.field), ['coed']);
  assert.deepEqual(assumedRules(profileGameplayDefaults(seed('seed-mls'), setup), seed('seed-mls').fieldStatus).map(x => x.field).includes('mercy'), false, 'mercy is configured and confirmed for MLS');
});
test('ruleRows: one plain line per rule carrying its status; unknown values say so', () => {
  const g = profileGameplayDefaults(seed('seed-mls'), setup), rows = ruleRows(g, seed('seed-mls').fieldStatus, 'CUSTOM statistics');
  const by = Object.fromEntries(rows.map(r => [r.field, r]));
  assert.equal(by.innings.value, '7 innings'); assert.equal(by.runCap.value, '5 runs per half');
  assert.equal(by.fence.value, '2 per team, then lead by at most 1'); assert.equal(by.fence.status, 'confirmed');
  assert.equal(by.mercy.value, '12-run lead after inning 5'); assert.equal(by.time.value, 'Not set: no timer');
  assert.equal(by.reentry.value, 'Not known: umpire check each time'); assert.equal(by.reentry.status, 'unconfirmed');
  assert.equal(by.calledScore.value, 'Not known: choose at End Game'); assert.equal(by.absence.value, 'Umpire decides each time');
  assert.equal(by.extraErrorRbi.value, 'CUSTOM statistics');
});
test('snapshots stay immutable and auditable: provenance, profile identity, statuses, origins and hash are frozen at creation', () => {
  const p = mine({ roeConfigured: true, gameplay: { ...mine().gameplay, roeEnabled: true } });
  const g = profileGameplayDefaults(p, setup), r = resolveSnapshots({ profile: p, gameplay: g, extraErrorRbiSelection: 'inherit', globals: GLOBAL_DEFAULTS });
  assert.equal(r.league.gameplay.roeEnabled, true); assert.equal(r.league.valueOrigins.roe, 'profile', 'inherited ROE is attributed to the profile');
  assert.equal(r.league.profileId, 'local-1'); assert.equal(r.league.profileName, 'Friday Rec'); assert.equal(r.league.provenance, p.provenance);
  assert.deepEqual(r.league.fieldStatus, p.fieldStatus); assert.ok(verifySnapshotHashes(r.league, r.stat));
  const frozen = structuredClone(r.league);
  p.fieldStatus.roe = 'confirmed'; p.gameplay.roeEnabled = false; p.version = 9;               // later profile edits...
  assert.deepEqual(r.league, frozen, '...never reach an existing snapshot');
  const override = resolveSnapshots({ profile: p, gameplay: { ...g, roeEnabled: true }, extraErrorRbiSelection: 'inherit', globals: GLOBAL_DEFAULTS });
  assert.equal(override.league.valueOrigins.roe, 'override', 'a per-game change away from the profile is recorded as an override');
});
