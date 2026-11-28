// v0.6 Task 4: quick game setup. Remembered selections, the starting lineup, full validation of the effective configuration, and the
// guarantee that the quick path and Confirm Game build the same game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { basicsProblems, configFrom, initialGameplay, lineupLabel, pickProfile, profileKey, quickPlan, quickStartLineup, readQuickPrefs } from '../../src/domain/quickSetup.ts';
import type { GameBasics, QuickPrefs } from '../../src/domain/quickSetup.ts';
import { GLOBAL_DEFAULTS, resolveSnapshots, verifySnapshotHashes } from '../../src/domain/profiles.ts';
// v0.8.1: these tests keep the built-in profiles they were written for (frozen v0.8.0 copy).
import { V080_SEED_PROFILES as SEED_PROFILES } from '../fixtures/seed-profiles-v0.8.0.ts';
import type { LeagueProfile } from '../../src/domain/profiles.ts';
import type { Team } from '../../src/domain/teams.ts';
import { createGame } from '../../src/domain/engine.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { exec, play, seed } from '../v05/helpers.ts';

const AT = '2026-11-01T10:00:00.000Z';
const TEAM: Team = { teamId: 't1', name: 'Sluggers', createdAt: AT, updatedAt: AT, players: [
  { id: 'a', name: 'Ann', number: '7', category: 'F', active: true }, { id: 'b', name: 'Bo', number: '12', category: 'M', active: true },
  { id: 'c', name: 'Cy', number: '3', category: 'M', active: true }, { id: 'd', name: 'Di', number: '9', category: 'F', active: true }, { id: 'e', name: 'Ed', number: '21', category: 'M', active: true }],
  defaultLineup: { lineup: ['b', 'a', 'c', 'd'], bench: ['e'] }, presets: [{ id: 'p1', name: 'Night', lineup: ['d', 'c'], bench: ['a', 'b', 'e'] }] };
const PREFS: QuickPrefs = { teamId: 't1', lineupChoice: 'default', profileKey: 'local-1@1', side: 'home', innings: 6, runCap: 4, openLastInning: true, coed: true };
/** A profile the scorer saved with ROE chosen ON and every adjudication-prone value settled. */
const mine = (over: Partial<LeagueProfile> = {}): LeagueProfile => {
  const s = seed('seed-generic');
  return { ...s, profileId: 'local-1', version: 1, name: 'Friday Rec', savedAt: AT, roeConfigured: true,
    gameplay: { ...s.gameplay, innings: 7, runCap: 5, openLastInning: false, roeEnabled: true, absence: { ...s.gameplay.absence, policy: 'skip' }, reentry: 'allowed', calledScore: 'actual' }, ...over };
};
const basics = (over: Partial<GameBasics> = {}): GameBasics => {
  const r = quickStartLineup(TEAM, PREFS);
  return { teamName: 'Sluggers', opponent: 'Owls', date: '2026-11-20', side: 'home', innings: 6, runCap: 4, openLastInning: true, coed: true, lineup: r.lineup, bench: r.bench, ...over };
};

test('readQuickPrefs accepts only a well-formed record; anything else means "no remembered selections"', () => {
  assert.deepEqual(readQuickPrefs(PREFS), PREFS);
  assert.deepEqual(readQuickPrefs({ ...PREFS, extra: 'ignored' }), PREFS, 'unknown keys are dropped');
  for (const bad of [undefined, null, 'x', [], { ...PREFS, side: 'left' }, { ...PREFS, innings: 0 }, { ...PREFS, runCap: 100 }, { ...PREFS, coed: 'yes' }, { ...PREFS, teamId: 7 }, { ...PREFS, openLastInning: undefined }])
    assert.equal(readQuickPrefs(bad), null, JSON.stringify(bad));
});
test('quickStartLineup: the remembered preset, or the default lineup when it was deleted; numbers and M/F from the roster', () => {
  const night = quickStartLineup(TEAM, { ...PREFS, lineupChoice: 'p1' });
  assert.equal(night.lineupChoice, 'p1'); assert.deepEqual(night.lineup.map(p => p.id), ['d', 'c']); assert.deepEqual(night.bench.map(p => p.id), ['a', 'b', 'e']);
  const gone = quickStartLineup(TEAM, { ...PREFS, lineupChoice: 'deleted-preset' });
  assert.equal(gone.lineupChoice, 'default'); assert.deepEqual(gone.lineup.map(p => p.id), ['b', 'a', 'c', 'd']);
  assert.deepEqual(gone.lineup[1], { id: 'a', name: 'Ann', number: '7', category: 'F' });
  const noDefault = quickStartLineup({ ...TEAM, defaultLineup: undefined }, PREFS);
  assert.deepEqual(noDefault.lineup.map(p => p.id), ['a', 'b', 'c', 'd', 'e'], 'no default saved: all active players in roster order');
  assert.equal(lineupLabel(TEAM, 'p1'), 'Night'); assert.equal(lineupLabel(TEAM, 'default'), 'Default lineup');
  assert.equal(lineupLabel({ ...TEAM, defaultLineup: undefined }, 'default'), 'All active players'); assert.equal(lineupLabel(undefined, 'default'), 'Entered for this game');
});
test('pickProfile: the remembered profile, its newest version if one was saved since, else the normal default', () => {
  const v1 = mine(), v2 = mine({ version: 2, savedAt: '2026-11-05T00:00:00.000Z' }), other = mine({ profileId: 'local-2', name: 'Other', savedAt: '2026-11-09T00:00:00.000Z' });
  const list = [...SEED_PROFILES, v1, v2, other];
  assert.equal(profileKey(pickProfile(list, 'local-1@1')), 'local-1@2');
  assert.equal(profileKey(pickProfile(list, 'seed-mls@1')), 'seed-mls@1', 'a last-used seed stays the choice');
  assert.equal(profileKey(pickProfile(list, 'deleted@3')), 'local-2@1', 'unknown: the most recently saved profile (Task 3 default)');
  assert.equal(profileKey(pickProfile(list)), 'local-2@1');
});
test('basicsProblems covers every game-specific input', () => {
  assert.deepEqual(basicsProblems(basics()), []);
  assert.match(basicsProblems(basics({ opponent: '  ' })).join(), /opponent/);
  assert.match(basicsProblems(basics({ date: '' })).join(), /date/); assert.match(basicsProblems(basics({ date: '2026-13-45' })).join(), /date/);
  assert.match(basicsProblems(basics({ teamName: '' })).join(), /team name/);
  assert.match(basicsProblems(basics({ lineup: [] })).join(), /at least one batter/);
  assert.match(basicsProblems(basics({ bench: [{ id: 'x', name: ' ', number: '' }] })).join(), /needs a name/);
  assert.match(basicsProblems(basics({ bench: [{ id: 'a', name: 'Ann again', number: '7', category: 'F' }] })).join(), /listed twice/);
  assert.match(basicsProblems(basics({ bench: [{ id: 'g', name: 'Guest', number: '0' }] })).join(), /tap M or F for Guest/);
  assert.deepEqual(basicsProblems(basics({ coed: false, bench: [{ id: 'g', name: 'Guest', number: '0' }] })), [], 'M/F only matters in a coed game');
});
test('quickPlan: a saved profile with saved ROE starts with no extra input; the config is valid for the engine', () => {
  const plan = quickPlan(basics(), mine(), GLOBAL_DEFAULTS, 'game-1');
  assert.deepEqual(plan.problems, []); assert.equal(plan.roe, true); assert.deepEqual(plan.unresolved, []);
  const c = plan.config!; assert.ok(c);
  assert.equal(c.league.gameplay.roeEnabled, true); assert.equal(c.league.valueOrigins.roe, 'profile');
  assert.equal(c.league.gameplay.coed.enabled, true);
  assert.deepEqual(c.rules, { innings: 7, runCap: 5, openLastInning: false, outsPerHalf: 3 }, 'a saved profile’s innings and cap win over the setup values (existing rule)');
  assert.deepEqual(c.lineup, [{ slotId: 'slot-b', playerId: 'b' }, { slotId: 'slot-a', playerId: 'a' }, { slotId: 'slot-c', playerId: 'c' }, { slotId: 'slot-d', playerId: 'd' }]);
  assert.deepEqual(c.roster.map(p => p.id), ['b', 'a', 'c', 'd', 'e']);
  assert.ok(verifySnapshotHashes(c.league, c.stat));
  const created = createGame(c); assert.ok(created.ok);
});
test('quickPlan blocks what still needs a decision: a seed or unsaved ROE, missing M/F, invalid values', () => {
  const s = quickPlan(basics(), seed('seed-generic'), GLOBAL_DEFAULTS, 'g');
  assert.equal(s.roe, null); assert.equal(s.config, null); assert.match(s.problems.join(), /ROE is not saved in “Generic baseline/);
  assert.deepEqual(s.unresolved.map(u => u.field), ['absence', 'reentry', 'calledScore'], 'unresolved rules are reported, not hidden');
  assert.equal(quickPlan(basics(), mine({ roeConfigured: undefined }), GLOBAL_DEFAULTS, 'g').config, null, 'a v0.5-saved profile asks once');
  assert.equal(quickPlan(basics({ opponent: '' }), mine(), GLOBAL_DEFAULTS, 'g').config, null);
  const badCap = quickPlan(basics(), mine({ gameplay: { ...mine().gameplay, runCap: null } }), GLOBAL_DEFAULTS, 'g');
  assert.equal(badCap.config!.rules.runCap, 4, 'a profile without a cap uses the setup value');
  assert.match(quickPlan(basics({ runCap: 0 }), mine({ gameplay: { ...mine().gameplay, runCap: null } }), GLOBAL_DEFAULTS, 'g').problems.join(), /run cap/);
  const mercy = quickPlan(basics(), mine({ gameplay: { ...mine().gameplay, mercy: { enabled: true, threshold: null, afterInning: null, homeLeadAfterTop: false, homeBattingEnds: false } } }), GLOBAL_DEFAULTS, 'g');
  assert.match(mercy.problems.join(), /Mercy needs/);
  assert.match(quickPlan(basics({ bench: [{ id: 'g', name: 'Guest', number: '0' }] }), mine(), GLOBAL_DEFAULTS, 'g').problems.join(), /tap M or F/);
});
test('the quick path and Confirm Game build the identical config for the same choices', () => {
  const b = basics(), p = mine(), quick = quickPlan(b, p, GLOBAL_DEFAULTS, 'same-id').config!;
  // What ConfirmGame.start builds when nothing is edited and the preloaded ROE is kept:
  const g = { ...initialGameplay(p, b), roeEnabled: true };
  const r = resolveSnapshots({ profile: p, gameplay: g, extraErrorRbiSelection: p.extraErrorRbi, globals: GLOBAL_DEFAULTS });
  assert.deepEqual(quick, configFrom(b, g, r.league, r.stat, 'same-id'));
});
test('the quick game is immutable: later team and profile edits never reach it; ids survive play, substitution and backup', () => {
  const p = mine(), b = basics({ side: 'away' }), c = quickPlan(b, p, GLOBAL_DEFAULTS, 'g1').config!; // away: we bat first
  const created = createGame(c); assert.ok(created.ok); if (!created.ok) return;
  let s = play(created.state, '1B');
  s = exec(s, { type: 'substitute', slotId: 'slot-a', playerId: 'e' });
  const json = backupJson(s), frozen = structuredClone(importBackup(json));
  b.lineup[0].name = 'Renamed'; TEAM.players[0].number = '99'; p.gameplay.roeEnabled = false; p.version = 2;   // edits after Start
  const again = importBackup(json); assert.ok(again.ok && frozen.ok); if (!again.ok || !frozen.ok) return;
  assert.deepEqual(again.state.config, frozen.state.config);
  assert.equal(again.state.config.roster[0].name, 'Bo'); assert.equal(again.state.config.league.gameplay.roeEnabled, true);
  assert.equal(again.state.view.membership['slot-a'], 'e'); assert.deepEqual(again.state.config.lineup.map(l => l.slotId), ['slot-b', 'slot-a', 'slot-c', 'slot-d']);
  TEAM.players[0].number = '7';
});
