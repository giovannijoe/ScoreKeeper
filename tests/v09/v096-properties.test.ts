// v0.9.6 (B-206): selector properties 9 and 10.
// Property 9: Primary action follows state and permission (Requirements 19.1-19.7).
// Property 10: Home sections are bounded and ordered (Requirements 17.1-17.3).
// Pure selectors only: generated libraries, scheduled plans and capability sets go through the
// public APIs in src/domain/teamActions.ts; no storage, clock, network or Server.
import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {
  PRIMARY_ACTION_CAPABILITY,
  homeSections,
  isFinalGame,
  primaryTeamAction,
  summaryOf,
} from '../../src/domain/teamActions.ts';
import type {
  DeviceGame,
  HomeTeamInput,
  PrimaryActionResult,
  PrimaryTeamActionInput,
  TeamGameFact,
} from '../../src/domain/teamActions.ts';
import { orderGames } from '../../src/domain/library.ts';
import type { LibraryGame, LibrarySummary } from '../../src/domain/library.ts';
import { upcomingPlans } from '../../src/domain/teams.ts';
import type { ScheduledPlan } from '../../src/domain/teams.ts';
import type { Side } from '../../src/domain/types.ts';
import { teamCapabilities } from '../../src/sync/permissions.ts';
import type { TeamCapabilities } from '../../src/sync/permissions.ts';
import {
  navFor,
  resolveAppRoute,
  routeFromHash,
  routeHref,
  teamHref,
  teamRouteFromHash,
  TEAM_SECTIONS,
} from '../../src/appRoute.ts';
import type { AppRoute } from '../../src/appRoute.ts';

const NONE: TeamCapabilities = teamCapabilities({});
const VIEWER: TeamCapabilities = teamCapabilities({ role: 'viewer' });
const SCORER: TeamCapabilities = teamCapabilities({ role: 'scorer' });
const CO_CAPTAIN: TeamCapabilities = teamCapabilities({ role: 'co_captain' });
const CAPTAIN: TeamCapabilities = teamCapabilities({ role: 'owner' });
const OWNER: TeamCapabilities = teamCapabilities({ role: 'owner', isOwner: true });
const DEVICE: TeamCapabilities = teamCapabilities({ deviceOnly: true });

// ---------------------------------------------------------------------------
// Generators: valid domain values with module-independent ids.
// ---------------------------------------------------------------------------
const dateArb = fc.tuple(
  fc.integer({ min: 2025, max: 2027 }),
  fc.integer({ min: 1, max: 12 }),
  fc.integer({ min: 1, max: 28 }),
).map(([year, month, day]) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);

const timeArb = fc.tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }))
  .map(([hour, minute]) => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);

const savedAtArb = fc.tuple(dateArb, timeArb).map(([date, time]) => `${date}T${time}:00.000Z`);

interface PlanSpec {
  opponent: string;
  date: string;
  time: string;
  side: Side;
  lineup: string[];
  status: 'scheduled' | 'started';
  cancelled: boolean;
}

const planSpecArb: fc.Arbitrary<PlanSpec> = fc.record({
  opponent: fc.constantFrom('Owls', 'Bears', 'Foxes', 'Jets'),
  date: dateArb,
  time: timeArb,
  side: fc.constantFrom<Side>('home', 'away'),
  lineup: fc.oneof(
    fc.constant<string[]>([]),
    fc.array(fc.constantFrom('p1', 'p2', 'p3', 'p4'), { minLength: 1, maxLength: 4 }),
  ),
  status: fc.constantFrom<'scheduled' | 'started'>('scheduled', 'started'),
  cancelled: fc.boolean(),
});

interface GameSpec {
  date: string;
  savedAt: string;
  status: 'active' | 'complete';
  replayed: boolean;
  withSavedAt: boolean;
  current: boolean;
  opponent: string;
  us: number;
  them: number;
}

const gameSpecArb: fc.Arbitrary<GameSpec> = fc.record({
  date: dateArb,
  savedAt: savedAtArb,
  status: fc.constantFrom<'active' | 'complete'>('active', 'complete'),
  replayed: fc.boolean(),
  withSavedAt: fc.boolean(),
  current: fc.boolean(),
  opponent: fc.constantFrom('Owls', 'Bears', 'Foxes'),
  us: fc.integer({ min: 0, max: 20 }),
  them: fc.integer({ min: 0, max: 20 }),
});

function makePlan(spec: PlanSpec, id: string): ScheduledPlan {
  return {
    id,
    opponent: spec.opponent,
    date: spec.date,
    time: spec.time,
    side: spec.side,
    profileId: 'seed-generic',
    profileVersion: 1,
    lineup: spec.lineup,
    bench: [],
    notAttending: [],
    status: spec.status,
    ...(spec.status === 'started' ? { startedGameId: `started-${id}` } : {}),
    ...(spec.cancelled ? { deletedAt: '2026-01-01T00:00:00.000Z' } : {}),
  };
}

function makeGame(spec: GameSpec, gameId: string): DeviceGame {
  const done = spec.status === 'complete';
  const summary: LibrarySummary = {
    gameId,
    teamName: 'Mavs',
    opponent: spec.opponent,
    date: spec.date,
    side: 'home',
    status: spec.status,
    us: spec.us,
    them: spec.them,
    result: !done ? 'live' : spec.us > spec.them ? 'W' : spec.us < spec.them ? 'L' : 'T',
    detail: done ? 'Final' : 'In progress · top 1',
    statLabel: 'strict',
  };
  if (spec.replayed) {
    const replayed: LibraryGame = { summary, state: {} as never, current: spec.current, savedAt: spec.savedAt };
    return replayed;
  }
  return spec.withSavedAt ? { ...summary, savedAt: spec.savedAt } : summary;
}

/** The library's own recency order is the expected order for Home's Final games. */
function asLibraryGame(game: DeviceGame): LibraryGame {
  return 'summary' in game
    ? game
    : { summary: game, state: {} as never, current: false, savedAt: game.savedAt ?? '' };
}

// ---------------------------------------------------------------------------
// Property 10 (5.5): Home sections are bounded and ordered.
// **Validates: Requirements 17.1, 17.2, 17.3**
// ---------------------------------------------------------------------------
const homeCaseArb = fc.record({
  teams: fc.array(fc.record({
    name: fc.constantFrom('Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon'),
    plans: fc.array(planSpecArb, { maxLength: 10 }),
  }), { maxLength: 6 }),
  games: fc.array(gameSpecArb, { maxLength: 20 }),
});

test('Property 10: Home sections are bounded and ordered (Requirements 17.1, 17.2, 17.3)', () => {
  fc.assert(
    fc.property(homeCaseArb, ({ teams: teamSpecs, games: gameSpecs }) => {
      const teams: HomeTeamInput[] = teamSpecs.map((spec, teamIndex) => ({
        team: {
          teamId: `team-${teamIndex}`,
          name: spec.name,
          scheduledGames: spec.plans.map((plan, planIndex) => makePlan(plan, `team-${teamIndex}-plan-${planIndex}`)),
        },
      }));
      const games = gameSpecs.map((spec, gameIndex) => makeGame(spec, `game-${gameIndex}`));
      const sections = homeSections({ teams, games });

      // Upcoming: only plans that are still upcoming, earliest date/time first, at most 5.
      const eligible = teams.flatMap(({ team }) =>
        upcomingPlans(team).map(plan => ({ teamId: team.teamId, teamName: team.name, plan })));
      const expectedUpcoming = eligible
        .sort((a, b) => a.plan.date.localeCompare(b.plan.date)
          || a.plan.time.localeCompare(b.plan.time)
          || a.teamName.localeCompare(b.teamName)
          || a.plan.opponent.localeCompare(b.plan.opponent)
          || a.plan.id.localeCompare(b.plan.id))
        .slice(0, 5);
      assert.ok(sections.upcoming.length <= 5, 'at most 5 upcoming games');
      assert.deepEqual(
        sections.upcoming.map(({ teamId, plan }) => `${teamId}:${plan.id}`),
        expectedUpcoming.map(({ teamId, plan }) => `${teamId}:${plan.id}`),
        'upcoming is exactly the earliest eligible plans',
      );
      for (let i = 1; i < sections.upcoming.length; i++) {
        const previous = sections.upcoming[i - 1].plan;
        const current = sections.upcoming[i].plan;
        assert.ok(
          `${previous.date}T${previous.time}` <= `${current.date}T${current.time}`,
          'upcoming games are in ascending date/time order',
        );
      }
      assert.ok(
        sections.upcoming.every(({ plan }) => !plan.deletedAt && plan.status === 'scheduled'),
        'cancelled and started plans are not upcoming',
      );

      // Unfinished: every non-Final game on the device, with no limit.
      const expectedUnfinished = games.filter(game => !isFinalGame(game));
      assert.equal(sections.unfinished.length, expectedUnfinished.length, 'no non-Final game is dropped');
      assert.deepEqual(
        new Set(sections.unfinished.map(game => summaryOf(game).gameId)),
        new Set(expectedUnfinished.map(game => summaryOf(game).gameId)),
        'unfinished contains exactly the non-Final device games',
      );
      assert.ok(sections.unfinished.every(game => !isFinalGame(game)), 'no Final game is in unfinished');

      // Recent: at most 5 Final games, most recent first, as the library orders them (D-99: date, then game ID with no scheduled time).
      const expectedRecent = orderGames(games.filter(isFinalGame).map(asLibraryGame))
        .slice(0, 5)
        .map(game => game.summary.gameId);
      assert.ok(sections.recent.length <= 5, 'at most 5 recent Final games');
      assert.deepEqual(
        sections.recent.map(game => summaryOf(game).gameId),
        expectedRecent,
        'recent is exactly the 5 most recent Final games',
      );
      assert.ok(sections.recent.every(isFinalGame), 'recent contains only Final games');
      for (let i = 1; i < sections.recent.length; i++) {
        const previous = summaryOf(sections.recent[i - 1]);
        const current = summaryOf(sections.recent[i]);
        assert.ok(previous.date >= current.date, 'recent Final games are in descending date order');
      }
    }),
    { numRuns: 200 },
  );
});

// ---------------------------------------------------------------------------
// Property 9 (6.2): Primary action follows state and permission.
// **Validates: Requirements 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7**
// ---------------------------------------------------------------------------
interface StateSpec {
  openGame: GameSpec | null;
  games: GameSpec[];
  plans: PlanSpec[];
  planSource: 'plans' | 'team';
  nextPlan: 'derive' | null | PlanSpec;
  finalFlag: 'derive' | boolean;
}

const stateSpecArb: fc.Arbitrary<StateSpec> = fc.record({
  openGame: fc.option(gameSpecArb, { nil: null }),
  games: fc.array(gameSpecArb, { maxLength: 5 }),
  plans: fc.array(planSpecArb, { maxLength: 5 }),
  planSource: fc.constantFrom<'plans' | 'team'>('plans', 'team'),
  nextPlan: fc.oneof(
    fc.constant<'derive'>('derive'),
    fc.constant<null>(null),
    planSpecArb,
  ),
  finalFlag: fc.oneof(fc.constant<'derive'>('derive'), fc.boolean()),
});

/**
 * Capability sets include every role, the accountable Owner, a Device_Team (local work is
 * unrestricted, no Access section), and arbitrary sets so an action is never offered while
 * the capability it needs is false.
 */
const capsArb: fc.Arbitrary<TeamCapabilities> = fc.oneof(
  fc.constantFrom(NONE, VIEWER, SCORER, CO_CAPTAIN, CAPTAIN, OWNER, DEVICE),
  fc.record({
    view: fc.boolean(),
    score: fc.boolean(),
    editRoster: fc.boolean(),
    schedule: fc.boolean(),
    manageMembers: fc.boolean(),
    assignCaptains: fc.boolean(),
    deleteTeam: fc.boolean(),
    transfer: fc.boolean(),
    access: fc.boolean(),
    restoreGames: fc.boolean(),
    manageStartedSchedule: fc.boolean(),
    keepMyGame: fc.boolean(),
  }),
);

function buildInput(spec: StateSpec): PrimaryTeamActionInput {
  const plans = spec.plans.map((plan, index) => makePlan(plan, `state-plan-${index}`));
  const input: PrimaryTeamActionInput = {
    games: spec.games.map((game, index) => makeGame(game, `state-game-${index}`)),
    openGame: spec.openGame ? makeGame(spec.openGame, 'state-open') : null,
  };
  if (spec.planSource === 'team') input.team = { scheduledGames: plans };
  else input.plans = plans;
  if (spec.nextPlan === null) input.nextPlan = null;
  else if (spec.nextPlan !== 'derive') input.nextPlan = makePlan(spec.nextPlan, 'state-next-plan');
  if (spec.finalFlag !== 'derive') input.hasFinalGame = spec.finalFlag;
  return input;
}

/**
 * Requirement 19's priority list, derived from the same public domain functions the selector
 * documents: `upcomingPlans` for the next plan and `isFinalGame` for Final games. The Scorer
 * empty-lineup case is the `!caps.schedule` arm of start (D-24).
 */
function expectedPrimaryAction(input: PrimaryTeamActionInput, caps: TeamCapabilities): PrimaryActionResult {
  const nonFinal = (input.openGame != null && !isFinalGame(input.openGame))
    || (input.games ?? []).some(game => !isFinalGame(game));
  if (nonFinal && caps.score) return 'resume';

  const next = input.nextPlan !== undefined
    ? input.nextPlan
    : upcomingPlans({ scheduledGames: [...(input.plans ?? input.team?.scheduledGames ?? [])] })[0] ?? null;
  if (next && caps.score && ((next.lineup?.length ?? 0) > 0 || !caps.schedule)) return 'start';
  if (next && (next.lineup?.length ?? 0) === 0 && caps.schedule) return 'prepare';
  if (!next && caps.schedule) return 'schedule';

  const final = input.hasFinalGame !== undefined
    ? input.hasFinalGame
    : (input.openGame != null && isFinalGame(input.openGame)) || (input.games ?? []).some(isFinalGame);
  if (final && caps.view) return 'summary';
  return null;
}

test('Property 9: Primary action follows state and permission (Requirements 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7)', () => {
  fc.assert(
    fc.property(stateSpecArb, capsArb, (stateSpec, caps) => {
      const input = buildInput(stateSpec);
      const action = primaryTeamAction(input, caps);
      assert.equal(action, expectedPrimaryAction(input, caps), 'first applicable action in the priority list');
      if (action) {
        assert.equal(
          caps[PRIMARY_ACTION_CAPABILITY[action]],
          true,
          `a ${action} action requires its capability`,
        );
      }
      // Viewer and every other set without score/schedule can only see summary or nothing.
      if (!caps.score && !caps.schedule) {
        assert.ok(action === null || action === 'summary', `Viewer-like capabilities got ${action}`);
      }
    }),
    { numRuns: 200 },
  );

  // Coverage anchors: Device_Team-compatible capabilities and Scorer empty-lineup behavior.
  const empty = makePlan({ opponent: 'Owls', date: '2026-06-10', time: '18:00', side: 'away', lineup: [], status: 'scheduled', cancelled: false }, 'anchor-empty');
  const ready = makePlan({ opponent: 'Owls', date: '2026-06-10', time: '18:00', side: 'away', lineup: ['p1'], status: 'scheduled', cancelled: false }, 'anchor-ready');
  const active = makeGame({ date: '2026-06-01', savedAt: '2026-06-01T20:00:00.000Z', status: 'active', replayed: false, withSavedAt: true, current: true, opponent: 'Owls', us: 1, them: 0 }, 'anchor-active');
  const final = makeGame({ date: '2026-06-01', savedAt: '2026-06-01T22:00:00.000Z', status: 'complete', replayed: false, withSavedAt: true, current: false, opponent: 'Owls', us: 5, them: 3 }, 'anchor-final');
  assert.equal(primaryTeamAction({ openGame: active }, DEVICE), 'resume', 'Device_Team can resume');
  assert.equal(primaryTeamAction({ plans: [ready] }, DEVICE), 'start', 'Device_Team can start');
  assert.equal(primaryTeamAction({ plans: [empty] }, DEVICE), 'prepare', 'Device_Team can prepare');
  assert.equal(primaryTeamAction({ plans: [] }, DEVICE), 'schedule', 'Device_Team can schedule');
  assert.equal(primaryTeamAction({ plans: [empty] }, SCORER), 'start', 'Scorer starts an empty lineup, not prepare (D-24)');
  assert.equal(primaryTeamAction({ plans: [empty] }, CO_CAPTAIN), 'prepare', 'Co-Captain prepares the empty lineup');
  assert.equal(primaryTeamAction({ games: [final] }, VIEWER), 'summary', 'Viewer can see the summary');
  assert.equal(primaryTeamAction({}, VIEWER), null, 'Viewer has no action without a Final game');
});

// ---------------------------------------------------------------------------
// Property 8 (5.2): Landing and navigation choice.
// **Validates: Requirements 15.1, 15.2, 15.3, 16.1, 16.2, 16.3, 16.4**
// ---------------------------------------------------------------------------
const ROUTE_LIST = [
  'home', 'setup', 'lineup', 'confirm', 'teams', 'rules', 'stats', 'account',
  'game/score', 'game/box-score', 'game/teams', 'game/stats', 'game/book', 'game/more', 'game/account', 'team',
] as const;
const GAME_ROUTES = [
  'game/score', 'game/box-score', 'game/teams', 'game/stats', 'game/book', 'game/more', 'game/account',
] as const;
const APP_NAV_ROUTES = ['home', 'teams', 'team', 'stats', 'account', 'rules'] as const;
const ROUTE_SET = new Set<AppRoute>(ROUTE_LIST);
const GAME_ROUTE_SET = new Set<AppRoute>(GAME_ROUTES);
const APP_NAV_SET = new Set<AppRoute>(APP_NAV_ROUTES);

const routeFlagsArb = fc.record({
  hasGame: fc.boolean(),
  hasBasics: fc.boolean(),
  hasAccount: fc.boolean(),
  signedIn: fc.boolean(),
  scoringHere: fc.boolean(),
});

const teamCaseArb = fc.record({
  id: fc.string({ minLength: 1, maxLength: 24, unit: 'grapheme-ascii' }),
  section: fc.option(fc.constantFrom(...TEAM_SECTIONS), { nil: undefined }),
});

const INVALID_HASHES = [
  '#/unknown',
  '#/teams/',
  '#/teams//roster',
  '#/teams/abc/',
  '#/teams/abc/settings',
  '#/teams/abc/roster/extra',
  '#/teams/%ZZ/roster',
] as const;

const validHashArb = fc.constantFrom(...ROUTE_LIST).map(route => routeHref(route));
const gameHashArb = fc.constantFrom(...GAME_ROUTES).map(route => routeHref(route));
const teamHashArb = teamCaseArb.map(({ id, section }) =>
  section === undefined ? teamHref(id) : teamHref(id, section));
const invalidHashArb = fc.oneof(
  fc.constantFrom(...INVALID_HASHES),
  fc.string({ maxLength: 24, unit: 'grapheme-ascii' }).map(value => `#/invalid/${value}`),
);
const hashArb = fc.oneof(
  { weight: 3, arbitrary: validHashArb },
  { weight: 2, arbitrary: gameHashArb },
  { weight: 3, arbitrary: teamHashArb },
  { weight: 1, arbitrary: invalidHashArb },
  { weight: 2, arbitrary: fc.string({ maxLength: 32 }) },
  { weight: 1, arbitrary: fc.constant('') },
);

test('Property 8: Landing and navigation choice (Requirements 15.1, 15.2, 15.3, 16.1, 16.2, 16.3, 16.4)', () => {
  fc.assert(
    fc.property(hashArb, routeFlagsArb, (hash, flags) => {
      const route = resolveAppRoute(hash, flags);
      assert.ok(ROUTE_SET.has(route), `resolveAppRoute(${JSON.stringify(hash)}) returns a valid route`);

      if (hash === '') {
        assert.equal(
          route,
          flags.scoringHere ? 'game/score' : 'home',
          'a bare launch resumes only a game this device scores (D-93)',
        );
      }

      // Game_Nav belongs to every game route; App_Nav belongs only to signed-in app destinations.
      for (const gameRoute of GAME_ROUTES) {
        assert.equal(navFor(gameRoute, flags.signedIn), 'game', `${gameRoute} uses Game_Nav`);
      }
      for (const candidate of ROUTE_LIST) {
        const expected = GAME_ROUTE_SET.has(candidate)
          ? 'game'
          : flags.signedIn && APP_NAV_SET.has(candidate) ? 'app' : null;
        assert.equal(
          navFor(candidate, flags.signedIn),
          expected,
          `${candidate} navigation for signedIn=${flags.signedIn}`,
        );
      }
      assert.equal(navFor(null, flags.signedIn), null, 'a missing route has no navigation');
    }),
    { numRuns: 200 },
  );

  // Team hashes round-trip through the production helpers; an omitted section defaults to overview.
  fc.assert(
    fc.property(teamCaseArb, routeFlagsArb, ({ id, section }, flags) => {
      const hash = section === undefined ? teamHref(id) : teamHref(id, section);
      const expectedSection = section ?? 'overview';
      if (section === undefined) {
        assert.equal(
          teamHref(id),
          `#/teams/${encodeURIComponent(id)}/overview`,
          'teamHref defaults to overview',
        );
      }
      assert.deepEqual(teamRouteFromHash(hash), { id, section: expectedSection }, 'team route round-trip');
      assert.equal(routeFromHash(hash), 'team', 'team hash resolves to the team route');
      assert.equal(resolveAppRoute(hash, flags), 'team', 'team dashboard resolves regardless of flags');
    }),
    { numRuns: 200 },
  );
});
// v1.3.3 D9 (D-95 (3), D-102, D-103, Requirement 28): with copy facts by team ID, Resume is only for a live game this device controls,
// and Follow only for a live game another device scores; each returned action still has its capability.
const factArb: fc.Arbitrary<TeamGameFact> = fc.record({
  gameId: fc.constantFrom('g1', 'g2', 'g3', 'g4'),
  copy: fc.constantFrom('not-here', 'scoring-here', 'following', 'device-only', 'needs-review', 'unknown'),
  holder: fc.constantFrom('this-device', 'other-device', 'nobody', 'unknown'),
  lifecycle: fc.constantFrom('live', 'final', 'discarded'),
});
test('v1.3.3: the main action from copy facts never resumes a followed game and never follows without a live game elsewhere', () => {
  fc.assert(fc.property(fc.array(factArb, { maxLength: 6 }), capsArb, fc.array(planSpecArb, { maxLength: 3 }), fc.boolean(), (facts, caps, planSpecs, hasFinalGame) => {
    const plans = planSpecs.map((spec, i) => makePlan(spec, `fact-plan-${i}`));
    const action = primaryTeamAction({ facts, plans, hasFinalGame }, caps);
    const controlled = facts.some(f => f.lifecycle === 'live' && (f.copy === 'scoring-here' || f.copy === 'device-only'));
    const elsewhere = facts.some(f => f.lifecycle === 'live' && f.copy !== 'scoring-here' && f.copy !== 'device-only' && f.holder === 'other-device');
    if (action === 'resume') assert.ok(controlled && caps.score, 'Resume needs a live game this device controls');
    if (!controlled) assert.notEqual(action, 'resume', 'a followed or listed copy never resumes');
    if (action === 'follow') assert.ok(elsewhere && caps.view, 'Follow needs a live game another device scores');
    if (action !== null) assert.equal(caps[PRIMARY_ACTION_CAPABILITY[action]], true, `${action} has its capability`);
  }), { numRuns: 300 });
});
