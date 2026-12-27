// v1.2.2 (WP-2): a prepared game starts once, as prepared (#94), Start Quick Game starts clean (#95), the Setup draft survives a
// refresh, remount or account change (#60, D-82), and Save scheduled game names the other draft changes it saves (#97, D-68).
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { identityMismatches, linkRefusalText, pinToPlan, planStartState, setupStartLineup, withoutPlan } from '../../src/domain/preparedGame.ts';
import type { SetupBasics } from '../../src/domain/quickSetup.ts';
import { createTeam, draftChanges, newRosterPlayer } from '../../src/domain/teams.ts';
import type { ScheduledPlan, Team } from '../../src/domain/teams.ts';
import { setupDraftStore } from '../../src/storage/setupDrafts.ts';

const storage = (): Storage => {
  const data = new Map<string, string>();
  return {
    get length() { return data.size; }, key: i => [...data.keys()][i] ?? null, clear: () => data.clear(),
    getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); },
  };
};
const at = '2026-12-25T00:00:00.000Z';
const plan = (over: Partial<ScheduledPlan> = {}): ScheduledPlan => ({ id: 'plan-1', opponent: 'Owls', date: '2026-12-27', time: '18:30', side: 'home',
  profileId: 'seed-generic', profileVersion: 1, lineup: ['a', 'b'], bench: ['c'], notAttending: [], status: 'scheduled', ...over });
const team: Team = { ...createTeam('Sluggers', 'team-s', at), players: ['a', 'b', 'c'].map(id => ({ ...newRosterPlayer(id), name: id.toUpperCase(), number: id })), scheduledGames: [plan()] };
const player = (id: string) => ({ id, name: id.toUpperCase(), number: id });
const basics = (over: Partial<SetupBasics> = {}): SetupBasics => ({ teamName: 'Sluggers', opponent: 'Owls', date: '2026-12-27', side: 'home', innings: 7, runCap: 5,
  openLastInning: false, coed: false, lineup: [player('b'), player('a')], bench: [player('c')], savedTeamId: 'team-s', lineupChoice: 'default',
  profileKey: 'seed-generic@1', scheduledPlanId: 'plan-1', ...over });

test('#94: a prepared game keeps its team, opponent, date and side; today’s lineup stays the game’s own (D-24)', () => {
  assert.deepEqual(identityMismatches(basics(), team, plan()), []);
  assert.deepEqual(identityMismatches(basics({ date: '2026-12-28' }), team, plan()), ['date']);
  assert.deepEqual(identityMismatches(basics({ opponent: 'Hawks', side: 'away' }), team, plan()), ['opponent', 'side']);
  assert.deepEqual(identityMismatches(basics({ savedTeamId: 'team-other', teamName: 'Other' }), team, plan()), ['team']);
  // Pinning restores the plan's identity and its rules, and keeps the lineup chosen for today.
  const drifted = basics({ opponent: 'Hawks', date: '2026-12-28', side: 'away', teamName: 'Typed', savedTeamId: '', profileKey: 'other@2' });
  const pinned = pinToPlan(drifted, team, plan());
  assert.deepEqual(identityMismatches(pinned, team, plan()), []);
  assert.equal(pinned.scheduledPlanId, 'plan-1');
  assert.equal(pinned.profileKey, 'seed-generic@1', 'the plan’s rule version stays pinned');
  assert.deepEqual(pinned.lineup.map(p => p.id), ['b', 'a'], 'today’s batting order is kept');
  // Start as an unscheduled game clears only the plan link.
  const free = withoutPlan(pinned);
  assert.equal(free.scheduledPlanId, undefined);
  assert.deepEqual(free.lineup, pinned.lineup);
  assert.equal(free.opponent, 'Owls');
});

test('#94: a plan whose game exists on this device is not offered for a second start; a refused link stays visible', () => {
  const has = (ids: string[]) => (id: string) => ids.includes(id);
  assert.equal(planStartState(plan(), null, has([])), null, 'a fresh plan can start');
  assert.deepEqual(planStartState(plan({ pendingStartGameId: 'g1' }), null, has([])), { gameId: 'g1', link: 'pending' });
  const refused = { gameId: 'g1', link: 'refused' as const, reason: 'FORBIDDEN' };
  assert.deepEqual(planStartState(plan(), refused, has(['g1'])), refused, 'the refusal stays while its game exists');
  assert.equal(planStartState(plan(), refused, has([])), null, 'once that game is gone the plan can start again');
  assert.equal(planStartState(plan({ status: 'started', startedGameId: 'g1' }), refused, has(['g1'])), null, 'a started plan opens its game instead');
  assert.equal(planStartState(plan({ deletedAt: at }), refused, has(['g1'])), null);
  assert.match(linkRefusalText('FORBIDDEN'), /role/);
  assert.match(linkRefusalText('INVALID'), /opponent, date or side/);
  assert.match(linkRefusalText('SOMETHING'), /SOMETHING/);
});

test('#60: Setup never shows sample players for a saved team', () => {
  const sample = [player('sample')];
  assert.deepEqual(setupStartLineup(undefined, undefined, 'team-s', sample), [], 'a saved team without a lineup starts empty');
  assert.deepEqual(setupStartLineup(undefined, undefined, '', sample), sample, 'a typed team keeps the sample');
  assert.deepEqual(setupStartLineup([player('a')], undefined, 'team-s', sample), [player('a')]);
  assert.deepEqual(setupStartLineup(undefined, [player('q')], 'team-s', sample), [player('q')]);
});

test('#60 (D-82): the Setup draft is kept per account, team and prepared game, with the roster it began from', () => {
  const disk = storage(), a = setupDraftStore(disk, 'account-a'), b = setupDraftStore(disk, 'account-b');
  a.saveDraft('team-s', 'plan-1', team, basics(), at);
  a.saveDraft('team-s', 'plan-2', team, basics({ scheduledPlanId: 'plan-2', opponent: 'Larks' }), '2026-12-25T01:00:00.000Z');
  assert.equal(b.read('team-s', 'plan-1'), null, 'another account never sees it');
  assert.equal(setupDraftStore(disk, null).read('team-s', 'plan-1'), null, 'nor does a guest');
  // A refresh reads it back from a new store: same lineup, same plan link, same baseline.
  const again = setupDraftStore(disk, 'account-a');
  const one = again.read('team-s', 'plan-1');
  assert.deepEqual(one?.draft?.basics.lineup.map(p => p.id), ['b', 'a']);
  assert.equal(one?.draft?.basics.scheduledPlanId, 'plan-1');
  assert.deepEqual(one?.draft?.baseline, team);
  assert.equal(again.read('team-s', 'plan-2')?.draft?.basics.opponent, 'Larks');
  // Starting turns the draft into a start record; a started setup is never restored as a draft.
  again.recordStart('team-s', 'plan-2', { gameId: 'g2', link: 'pending' }, at);
  assert.equal(again.read('team-s', 'plan-2')?.draft, undefined);
  assert.deepEqual(again.read('team-s', 'plan-2')?.start, { gameId: 'g2', link: 'pending' });
  assert.equal(again.read('team-s', 'plan-1')?.draft?.basics.opponent, 'Owls');
  again.recordStart('team-s', 'plan-2', { gameId: 'g2', link: 'refused', reason: 'FORBIDDEN' }, at);
  assert.equal(again.read('team-s', 'plan-2')?.start?.reason, 'FORBIDDEN');
  again.recordStart('team-s', 'plan-2', null, at);
  assert.equal(again.read('team-s', 'plan-2'), null);
  again.discard('team-s', 'plan-1');
  assert.deepEqual(again.list(), []);
});

test('#60: a damaged or foreign Setup draft is ignored, never trusted', () => {
  const disk = storage(), a = setupDraftStore(disk, 'account-a');
  a.saveDraft('team-s', 'plan-1', team, basics(), at);
  const key = disk.key(0)!;
  disk.setItem(key, '{"teamId":"team-s","planId":"plan-1","draft":{"basics":{"lineup":"nope"}}}');
  assert.equal(a.read('team-s', 'plan-1'), null);
  disk.setItem(key, 'not json');
  assert.equal(a.read('team-s', 'plan-1'), null);
  disk.setItem(key, JSON.stringify({ teamId: 'team-other', planId: 'plan-1', savedAt: at, start: { gameId: 'g', link: 'pending' } }));
  assert.equal(a.read('team-s', 'plan-1'), null, 'a record stored under another team’s key is refused');
});

test('#60 and #95: only the explicitly selected setup is restored across reloads and account switches', () => {
  const disk = storage(), a = setupDraftStore(disk, 'account-a');
  const reload = () => setupDraftStore(disk, 'account-a');
  const one = { teamId: 'team-s', planId: 'plan-1' };
  const two = { teamId: 'team-s', planId: 'plan-2' };
  a.saveDraft(one.teamId, one.planId, team, basics(), at);
  a.saveDraft(two.teamId, two.planId, team, basics({ scheduledPlanId: 'plan-2', opponent: 'Larks' }), '2026-12-25T01:00:00.000Z');
  assert.equal(reload().selection(), null, 'old draft records alone cannot identify which Setup was open');
  a.select(one);
  assert.deepEqual(reload().selection(), one, 'a newer draft does not override the active setup');
  assert.equal(setupDraftStore(disk, null).selection(), null);
  assert.equal(setupDraftStore(disk, 'account-b').selection(), null);
  a.select(null);
  assert.equal(reload().selection(), null, 'Quick Game stays unpinned after reload');
  assert.equal(reload().read(one.teamId, one.planId)?.draft?.basics.opponent, 'Owls');
  assert.equal(reload().read(two.teamId, two.planId)?.draft?.basics.opponent, 'Larks');
  a.select(two);
  assert.deepEqual(reload().selection(), two);
  const key = Array.from({ length: disk.length }, (_, i) => disk.key(i)!).find(k => disk.getItem(k) === JSON.stringify(two))!;
  disk.setItem(key, JSON.stringify({ teamId: one.teamId }));
  assert.equal(reload().selection(), null, 'a damaged selection does not fall back to another plan');
});

test('#97 (D-68): the other draft changes are listed by what changed; none means nothing extra is shown', () => {
  assert.deepEqual(draftChanges(team, structuredClone(team)), []);
  assert.deepEqual(draftChanges(team, { ...team, scheduledGames: [plan({ opponent: 'Changed' })], updatedAt: 'later' }), [], 'the scheduled game itself is not an other change');
  const zed = { ...newRosterPlayer('z'), name: 'Zed', number: '9', rosterStatus: 'call_up' as const };
  const edited: Team = { ...team, name: 'Sluggers B', players: [{ ...team.players[0], number: '99' }, team.players[2], zed], defaultLineup: { lineup: ['z'], bench: [] },
    presets: [{ id: 'p', name: 'Night', lineup: ['a'], bench: [] }] };
  assert.deepEqual(draftChanges(team, edited), ['Team name: Sluggers → Sluggers B', 'Added Zed', 'Removed B', 'Changed A', 'Default lineup', 'Added lineup “Night”']);
  assert.deepEqual(draftChanges(team, { ...team, players: [...team.players].reverse() }), ['Roster order']);
  assert.deepEqual(draftChanges(null, team), ['The new team Sluggers, its roster and lineups']);
});
