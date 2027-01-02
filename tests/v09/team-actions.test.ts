// v0.9.6 (B-206): examples for the pure Home and Primary_Action selectors.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  PRIMARY_ACTION_CAPABILITY,
  homeSections,
  isFinalGame,
  primaryTeamAction,
  summaryOf,
  teamBadge,
} from '../../src/domain/teamActions.ts';
import type {
  DeviceGame,
  HomeTeamInput,
  PrimaryTeamActionInput,
  TeamGameFact,
} from '../../src/domain/teamActions.ts';
import { upcomingPlans } from '../../src/domain/teams.ts';
import type { LibraryGame, LibrarySummary } from '../../src/domain/library.ts';
import type { ScheduledPlan } from '../../src/domain/teams.ts';
import type { TeamCapabilities } from '../../src/sync/permissions.ts';
import { teamCapabilities } from '../../src/sync/permissions.ts';

let seq = 0;
const nextId = (prefix: string) => `${prefix}${++seq}`;

const game = (over: Partial<LibrarySummary> = {}): LibrarySummary => ({
  gameId: nextId('g'), teamName: 'Mavs', opponent: 'Owls', date: '2026-06-01', side: 'home',
  status: 'active', us: 1, them: 0, result: 'live', detail: 'In progress · top 1', statLabel: 'strict',
  ...over,
});

const finalGame = (over: Partial<LibrarySummary> = {}): LibrarySummary => game({
  status: 'complete', result: 'W', us: 5, them: 3, detail: 'Final', ...over,
});

const plan = (over: Partial<ScheduledPlan> = {}): ScheduledPlan => ({
  id: nextId('p'), opponent: 'Owls', date: '2026-06-10', time: '18:00', side: 'away',
  profileId: 'seed-generic', profileVersion: 1, lineup: ['p1'], bench: [], notAttending: [], status: 'scheduled',
  ...over,
});

const team = (teamId: string, name: string, scheduledGames: ScheduledPlan[]): HomeTeamInput => ({
  team: { teamId, name, scheduledGames },
});

const NONE: TeamCapabilities = teamCapabilities({});
const VIEWER: TeamCapabilities = teamCapabilities({ role: 'viewer' });
const SCORER: TeamCapabilities = teamCapabilities({ role: 'scorer' });
const CO_CAPTAIN: TeamCapabilities = teamCapabilities({ role: 'co_captain' });
const CAPTAIN: TeamCapabilities = teamCapabilities({ role: 'owner' });
const OWNER: TeamCapabilities = teamCapabilities({ role: 'owner', isOwner: true });
const DEVICE: TeamCapabilities = teamCapabilities({ deviceOnly: true });

// ---------------------------------------------------------------------------
// Task 5.4: homeSections (Requirements 17.1, 17.2, 17.3, 17.4, 17.6)
// ---------------------------------------------------------------------------

test('homeSections: empty input gives four empty sections and their empty states', () => {
  for (const sections of [homeSections(), homeSections({}), homeSections({ teams: [], games: [] })]) {
    assert.deepEqual(sections.upcoming, []);
    assert.deepEqual(sections.unfinished, []);
    assert.deepEqual(sections.recent, []);
    assert.deepEqual(sections.myTeams, []);
    assert.deepEqual(sections.empty, { upcoming: true, unfinished: true, recent: true, myTeams: true });
  }
});

test('homeSections: upcoming is at most 5, earliest date/time first, skipping cancelled and started plans', () => {
  const alpha = team('t-a', 'Alpha', [
    plan({ id: 'a-late', date: '2026-07-02', time: '09:00' }),
    plan({ id: 'a-next', date: '2026-07-01', time: '18:00' }),
    plan({ id: 'a-cancelled', date: '2026-06-01', deletedAt: '2026-05-01T00:00:00.000Z' }),
    plan({ id: 'a-started', date: '2026-06-02', status: 'started', startedGameId: 'g-started' }),
  ]);
  const beta = team('t-b', 'Beta', [
    plan({ id: 'b-first-tie', date: '2026-07-01', time: '09:00' }),
    plan({ id: 'b-second-tie', date: '2026-07-01', time: '09:00' }),
    plan({ id: 'b-last', date: '2026-07-03', time: '12:00' }),
    plan({ id: 'b-earliest', date: '2026-06-30', time: '08:00' }),
  ]);
  const sections = homeSections({ teams: [alpha, beta], games: [] });
  assert.equal(sections.upcoming.length, 5);
  assert.deepEqual(sections.upcoming.map(x => x.plan.id), ['b-earliest', 'b-first-tie', 'b-second-tie', 'a-next', 'a-late']);
  assert.deepEqual(sections.upcoming.map(x => x.teamId), ['t-b', 't-b', 't-b', 't-a', 't-a']);
  assert.deepEqual(sections.upcoming.map(x => x.teamName), ['Beta', 'Beta', 'Beta', 'Alpha', 'Alpha']);
  for (let i = 1; i < sections.upcoming.length; i++) {
    const prev = sections.upcoming[i - 1].plan, cur = sections.upcoming[i].plan;
    assert.ok(`${prev.date}T${prev.time}` <= `${cur.date}T${cur.time}`, 'date/time order');
  }
  assert.equal(sections.empty.upcoming, false);
});

test('homeSections: every non-Final device game is kept with no limit, Final games are not in it', () => {
  const active = Array.from({ length: 8 }, (_, i) => game({ gameId: `live-${i}`, date: `2026-06-0${i + 1}` }));
  const finals = [finalGame({ gameId: 'final-1' }), finalGame({ gameId: 'final-2' })];
  const replayed: LibraryGame = {
    summary: game({ gameId: 'live-replayed', date: '2026-07-01' }),
    state: {} as never,
    current: true,
    savedAt: '2026-07-01T20:00:00.000Z',
  };
  const sections = homeSections({ games: [...finals, ...active, replayed] });
  assert.equal(sections.unfinished.length, 9);
  assert.ok(sections.unfinished.every(g => !isFinalGame(g)));
  assert.deepEqual(sections.unfinished.map(g => summaryOf(g).gameId), [
    'live-replayed', 'live-7', 'live-6', 'live-5', 'live-4', 'live-3', 'live-2', 'live-1', 'live-0',
  ]);
  assert.equal(sections.empty.unfinished, false);
});

test('homeSections: at most 5 Final games, most recent first, with their scores', () => {
  const finals = Array.from({ length: 8 }, (_, i) => finalGame({
    gameId: `f-${i}`,
    date: `2026-05-${String(i + 1).padStart(2, '0')}`,
    us: i,
    them: 2,
    result: i > 2 ? 'W' : 'L',
  }));
  const sameDay = [
    { ...finalGame({ gameId: 'old-save', date: '2026-06-01' }), savedAt: '2026-06-01T10:00:00.000Z' },
    { ...finalGame({ gameId: 'new-save', date: '2026-06-01' }), savedAt: '2026-06-01T22:00:00.000Z' },
  ];
  const sections = homeSections({ games: [...finals, ...sameDay] });
  assert.equal(sections.recent.length, 5);
  assert.deepEqual(sections.recent.map(g => summaryOf(g).gameId), ['new-save', 'old-save', 'f-7', 'f-6', 'f-5']);
  for (const g of sections.recent) {
    const s = summaryOf(g);
    assert.equal(s.status, 'complete');
    assert.equal(typeof s.us, 'number');
    assert.equal(typeof s.them, 'number');
  }
  assert.equal(sections.empty.recent, false);
});

test('homeSections: My Teams keeps input order and labels Owner, Captain and Device_Team correctly', () => {
  const entries: HomeTeamInput[] = [
    { ...team('t-owner', 'Owned', []), role: 'owner', isOwner: true },
    { ...team('t-captain', 'Captain only', []), role: 'owner' },
    { ...team('t-co', 'Co-Captain', []), role: 'co_captain' },
    { ...team('t-scorer', 'Scorer', []), role: 'scorer' },
    { ...team('t-viewer', 'Viewer', []), role: 'viewer' },
    { ...team('t-device', 'Device', []), deviceOnly: true },
    { ...team('t-none', 'No access', []) },
  ];
  const sections = homeSections({ teams: entries });
  assert.deepEqual(sections.myTeams.map(t => t.team.teamId), ['t-owner', 't-captain', 't-co', 't-scorer', 't-viewer', 't-device', 't-none']);
  assert.deepEqual(sections.myTeams.map(t => t.badge), ['Owner', 'Captain', 'Co-Captain', 'Scorer', 'Viewer', 'On this device only', null]); // D-100
  assert.deepEqual(sections.myTeams.map(t => t.role), ['owner', 'owner', 'co_captain', 'scorer', 'viewer', null, null]);
  assert.equal(sections.empty.myTeams, false);
});

test('teamBadge: Owner wins over role, then Device_Team, then Team_Role', () => {
  assert.equal(teamBadge({ role: 'owner', isOwner: true }), 'Owner');
  assert.equal(teamBadge({ role: 'viewer', isOwner: true }), 'Owner');
  assert.equal(teamBadge({ role: 'owner' }), 'Captain');
  assert.equal(teamBadge({ deviceOnly: true, role: 'owner' }), 'On this device only'); // D-100
  assert.equal(teamBadge({}), null);
});

// ---------------------------------------------------------------------------
// Task 6.1: primaryTeamAction (Requirements 19.1, 19.2, 19.3, 19.4, 19.5, 19.7)
// ---------------------------------------------------------------------------

const readyPlan = (over: Partial<ScheduledPlan> = {}) => plan({ lineup: ['p1', 'p2'], ...over });
const emptyPlan = (over: Partial<ScheduledPlan> = {}) => plan({ lineup: [], ...over });

test('primaryTeamAction: resume for an open or library non-Final game when the account may score', () => {
  const active = game({ gameId: 'open' });
  const final = finalGame({ gameId: 'done' });
  assert.equal(primaryTeamAction({ openGame: active }, SCORER), 'resume');
  assert.equal(primaryTeamAction({ games: [active] }, SCORER), 'resume');
  assert.equal(primaryTeamAction({ games: [active, final] }, CO_CAPTAIN), 'resume');
  // A Final "open" game is not resumable; it falls through to summary for a Viewer.
  assert.equal(primaryTeamAction({ openGame: final }, VIEWER), 'summary');
});

test('primaryTeamAction: start when the next upcoming plan has a lineup and the account may score', () => {
  const next = readyPlan();
  assert.equal(primaryTeamAction({ plans: [next] }, SCORER), 'start');
  assert.equal(primaryTeamAction({ team: { scheduledGames: [next] } }, CAPTAIN), 'start');
  assert.equal(primaryTeamAction({ nextPlan: next }, OWNER), 'start');
});

test('primaryTeamAction: prepare when the next plan has an empty lineup and the account may schedule', () => {
  const next = emptyPlan();
  assert.equal(primaryTeamAction({ plans: [next] }, CO_CAPTAIN), 'prepare');
  assert.equal(primaryTeamAction({ plans: [next] }, CAPTAIN), 'prepare');
  assert.equal(primaryTeamAction({ plans: [next] }, OWNER), 'prepare');
});

test('primaryTeamAction: schedule when there is no upcoming plan and the account may schedule', () => {
  assert.equal(primaryTeamAction({ plans: [] }, CO_CAPTAIN), 'schedule');
  assert.equal(primaryTeamAction({}, CAPTAIN), 'schedule');
  assert.equal(primaryTeamAction({}, DEVICE), 'schedule');
  // Cancelled and started plans are not upcoming.
  const inactive = [
    plan({ id: 'gone', deletedAt: '2026-06-01T00:00:00.000Z' }),
    plan({ id: 'started', status: 'started', startedGameId: 'g1' }),
  ];
  assert.equal(primaryTeamAction({ plans: inactive }, CO_CAPTAIN), 'schedule');
});

test('primaryTeamAction: summary when only a Final game is on this device', () => {
  const final = finalGame();
  assert.equal(primaryTeamAction({ games: [final] }, VIEWER), 'summary');
  assert.equal(primaryTeamAction({ hasFinalGame: true }, VIEWER), 'summary');
  assert.equal(primaryTeamAction({ hasFinalGame: true, games: [] }, VIEWER), 'summary');
});

test('primaryTeamAction: none when no state or capability applies', () => {
  assert.equal(primaryTeamAction({}, VIEWER), null);
  assert.equal(primaryTeamAction({}, NONE), null);
  assert.equal(primaryTeamAction({ games: [game()] }, NONE), null);
  assert.equal(primaryTeamAction({ hasFinalGame: true }, NONE), null);
});

test('primaryTeamAction: priority ties follow resume, start, prepare, schedule, summary', () => {
  const active = game();
  const final = finalGame();
  // resume beats start and prepare
  assert.equal(primaryTeamAction({ openGame: active, plans: [readyPlan()] }, SCORER), 'resume');
  assert.equal(primaryTeamAction({ openGame: active, plans: [emptyPlan()] }, CO_CAPTAIN), 'resume');
  // start beats prepare (a non-empty lineup) and summary
  assert.equal(primaryTeamAction({ plans: [readyPlan()], games: [final] }, CO_CAPTAIN), 'start');
  // prepare beats summary
  assert.equal(primaryTeamAction({ plans: [emptyPlan()], games: [final] }, CO_CAPTAIN), 'prepare');
  // schedule beats summary
  assert.equal(primaryTeamAction({ plans: [], games: [final] }, CO_CAPTAIN), 'schedule');
  // summary beats none
  assert.equal(primaryTeamAction({ games: [final] }, VIEWER), 'summary');
});

test('primaryTeamAction: a Scorer with an empty lineup gets start, not prepare (D-24)', () => {
  const next = emptyPlan();
  assert.equal(SCORER.schedule, false);
  assert.equal(primaryTeamAction({ plans: [next] }, SCORER), 'start');
  // The same state with Co-Captain, who may schedule, prepares the saved lineup.
  assert.equal(primaryTeamAction({ plans: [next] }, CO_CAPTAIN), 'prepare');
});

test('primaryTeamAction: insufficient capabilities never yield an action', () => {
  const active = game();
  const final = finalGame();
  const noScore = { ...CO_CAPTAIN, score: false };
  assert.notEqual(primaryTeamAction({ openGame: active }, noScore), 'resume');
  assert.notEqual(primaryTeamAction({ plans: [readyPlan()] }, noScore), 'start');
  const noSchedule = { ...CO_CAPTAIN, schedule: false };
  assert.notEqual(primaryTeamAction({ plans: [emptyPlan()] }, noSchedule), 'prepare');
  assert.notEqual(primaryTeamAction({}, noSchedule), 'schedule');
  const noView = { ...VIEWER, view: false };
  assert.equal(primaryTeamAction({ games: [final] }, noView), null);
  // A Scorer facing an empty lineup with schedule disabled still has start, because score is true.
  assert.equal(primaryTeamAction({ plans: [emptyPlan()] }, noSchedule), 'start');
});

test('primaryTeamAction: Viewer gets only summary or none', () => {
  const states: PrimaryTeamActionInput[] = [
    {},
    { openGame: game() },
    { games: [game(), finalGame()] },
    { plans: [readyPlan()] },
    { plans: [emptyPlan()] },
    { plans: [], games: [finalGame()] },
    { plans: [emptyPlan()], openGame: game(), games: [finalGame()] },
  ];
  for (const state of states) {
    const action = primaryTeamAction(state, VIEWER);
    assert.ok(action === null || action === 'summary', `Viewer got ${action}`);
  }
});

test('primaryTeamAction: Device_Team capability input supports every local action', () => {
  const active = game();
  const final = finalGame();
  assert.equal(primaryTeamAction({ openGame: active }, DEVICE), 'resume');
  assert.equal(primaryTeamAction({ plans: [readyPlan()] }, DEVICE), 'start');
  assert.equal(primaryTeamAction({ plans: [emptyPlan()] }, DEVICE), 'prepare');
  assert.equal(primaryTeamAction({ plans: [] }, DEVICE), 'schedule');
  // schedule outranks summary while the Device_Team may schedule; a device-like
  // capability set without schedule can still reach summary.
  assert.equal(primaryTeamAction({ plans: [], games: [final] }, DEVICE), 'schedule');
  assert.equal(primaryTeamAction({ games: [final] }, { ...DEVICE, schedule: false }), 'summary');
});

test('primaryTeamAction: the returned action always has its capability', () => {
  const active = game();
  const final = finalGame();
  const states: PrimaryTeamActionInput[] = [
    {},
    { openGame: active },
    { games: [active] },
    { games: [final] },
    { plans: [readyPlan()] },
    { plans: [emptyPlan()] },
    { plans: [], games: [final] },
    { openGame: active, plans: [emptyPlan()], games: [final] },
  ];
  const capSets: [string, TeamCapabilities][] = [
    ['none', NONE], ['viewer', VIEWER], ['scorer', SCORER], ['co-captain', CO_CAPTAIN],
    ['captain (role owner)', CAPTAIN], ['Owner', OWNER], ['Device_Team', DEVICE],
  ];
  for (const [label, caps] of capSets) {
    for (const state of states) {
      const action = primaryTeamAction(state, caps);
      if (action) assert.equal(caps[PRIMARY_ACTION_CAPABILITY[action]], true, `${label}: ${action}`);
    }
  }
});
// ---------------------------------------------------------------------------
// v1.3.3 D8 (D-95 (2), D-103, Requirement 27.4): scheduled games whose date has passed
// ---------------------------------------------------------------------------
test('upcomingPlans(team, today): today\'s and future scheduled games first, then past-dated ones, none removed', () => {
  const past = plan({ date: '2026-05-01', opponent: 'Past' }), today = plan({ date: '2026-06-10', time: '', opponent: 'Today' });
  const future = plan({ date: '2026-07-01', opponent: 'Future' }), older = plan({ date: '2026-04-01', opponent: 'Older' });
  const scheduledGames = [past, future, older, today];
  assert.deepEqual(upcomingPlans({ scheduledGames }, '2026-06-10').map(p => p.opponent), ['Today', 'Future', 'Older', 'Past']);
  // Without a day the order is the date order, as before.
  assert.deepEqual(upcomingPlans({ scheduledGames }).map(p => p.opponent), ['Older', 'Past', 'Today', 'Future']);
});
test('homeSections with today: a past-dated scheduled game lists after future ones across teams and is marked past', () => {
  const sections = homeSections({
    today: '2026-06-10',
    teams: [
      team('t1', 'Alpha', [plan({ date: '2020-05-01', opponent: 'Past Owls' })]),
      team('t2', 'Beta', [plan({ date: '2099-05-01', opponent: 'Future Owls' }), plan({ date: '2026-06-10', opponent: 'Today Owls' })]),
    ],
  });
  assert.deepEqual(sections.upcoming.map(u => [u.plan.opponent, !!u.past]), [['Today Owls', false], ['Future Owls', false], ['Past Owls', true]]);
  // Without today, nothing is marked and the order is by date, as before.
  assert.ok(homeSections({ teams: [team('t1', 'Alpha', [plan({ date: '2020-05-01' })])] }).upcoming.every(u => u.past === undefined));
});

// ---------------------------------------------------------------------------
// v1.3.3 D9 (D-95 (3), D-102, Requirement 28): the main action reads copy facts by team ID
// ---------------------------------------------------------------------------
const fact = (over: Partial<TeamGameFact> = {}): TeamGameFact => ({ gameId: nextId('f'), copy: 'scoring-here', holder: 'this-device', lifecycle: 'live', ...over });
const followed = (over: Partial<TeamGameFact> = {}) => fact({ copy: 'following', holder: 'other-device', ...over });
test('primaryTeamAction with facts: Resume only for a live game this device controls; Follow for one another device scores', () => {
  assert.equal(primaryTeamAction({ facts: [fact()] }, SCORER), 'resume', 'scoring here');
  assert.equal(primaryTeamAction({ facts: [fact({ copy: 'device-only' })] }, DEVICE), 'resume', 'a Device_Team game');
  for (const caps of [VIEWER, SCORER, CO_CAPTAIN, CAPTAIN, OWNER]) {
    assert.notEqual(primaryTeamAction({ facts: [followed()] }, caps), 'resume', 'a followed copy never resumes');
  }
  assert.equal(primaryTeamAction({ facts: [followed()] }, VIEWER), 'follow', 'a Viewer follows');
  assert.equal(primaryTeamAction({ facts: [followed()] }, CAPTAIN), 'follow', 'follow comes before Schedule Game');
  assert.equal(primaryTeamAction({ facts: [followed({ lifecycle: 'final' })] }, CAPTAIN), 'schedule', 'a Final is not followed');
  assert.equal(primaryTeamAction({ facts: [fact({ copy: 'following', holder: 'nobody' })] }, CAPTAIN), 'schedule', 'nobody scores it: nothing to follow');
  assert.equal(primaryTeamAction({ facts: [followed()] }, NONE), null, 'no capability, no action');
});
test('primaryTeamAction with facts: a same-name device game never resumes', () => {
  // The caller selects games by team ID; the same-name device game of no team is in the device list but not in this team's facts.
  const sameName = game({ teamName: 'Mavs' });
  assert.equal(primaryTeamAction({ games: [sameName], facts: [] }, CAPTAIN), 'schedule');
  assert.equal(primaryTeamAction({ openGame: sameName, facts: [] }, SCORER), null);
  assert.equal(primaryTeamAction({ games: [sameName], facts: [followed()] }, CAPTAIN), 'follow');
});
test('primaryTeamAction with facts: order is resume, start or prepare, follow, schedule, summary', () => {
  const ready = plan(), empty = plan({ lineup: [] });
  assert.equal(primaryTeamAction({ facts: [fact(), followed()], plans: [ready] }, CAPTAIN), 'resume');
  assert.equal(primaryTeamAction({ facts: [followed()], plans: [ready] }, SCORER), 'start');
  assert.equal(primaryTeamAction({ facts: [followed()], plans: [empty] }, CO_CAPTAIN), 'prepare');
  assert.equal(primaryTeamAction({ facts: [followed()], plans: [ready] }, VIEWER), 'follow');
  assert.equal(primaryTeamAction({ facts: [], plans: [], hasFinalGame: true }, VIEWER), 'summary');
  assert.equal(PRIMARY_ACTION_CAPABILITY.follow, 'view');
});
