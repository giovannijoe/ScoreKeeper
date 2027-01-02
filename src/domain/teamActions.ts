// v0.9.6 (B-206): pure selectors for the Home dashboard and the Team_Dashboard.
// No React, storage, clock, network or Server access: the caller supplies the teams and the
// games this device holds, and (for the primary action) the capability mirror from
// `src/sync/permissions.ts`. The Server remains the authority; these only choose what to offer.
import { orderGames } from './library.ts';
import type { LibraryGame, LibrarySummary, TimeOf } from './library.ts';
import { isPastPlan, upcomingPlans } from './teams.ts';
import type { ScheduledPlan, Team } from './teams.ts';
import type { Role } from '../sync/gateway.ts';
import type { GameCopyState, GameHolder, GameLifecycle, TeamCapabilities } from '../sync/permissions.ts';

/**
 * A game on this device, in either shape the app already holds:
 * - a `LibrarySummary` (a `LibraryRecord` adds `json`/`savedAt`), or
 * - a replayed `LibraryGame` from `libraryGames`/`seasonView`.
 */
export type DeviceGame = (LibrarySummary & { savedAt?: string }) | LibraryGame;

/** The team fields the selectors need. A full `Team` is assignable. */
export type TeamActionTeam = Pick<Team, 'teamId' | 'name' | 'scheduledGames'>;

export interface HomeTeamInput {
  team: TeamActionTeam;
  /** The account's Team_Role; null for a non-member. Database role `owner` is the Captain. */
  role?: Role | null;
  /** True only when `teams.owned_by` is this account (the accountable Owner). */
  isOwner?: boolean;
  /** A Device_Team: local only, no membership and no Access section. */
  deviceOnly?: boolean;
}

export interface HomeSectionsInput {
  /** The account's cloud teams and Device_Teams, in the order My Teams should show them. */
  teams?: readonly HomeTeamInput[];
  /** Every game on this device (library records/games, including the open game when present). */
  games?: readonly DeviceGame[];
  /** D-99: the time of the scheduled game each game was started from (`scheduledTimes`), for games on one date. */
  timeOf?: TimeOf;
  /** D-95 (2): this device's calendar day (YYYY-MM-DD). Scheduled games before it list last, marked Not started. */
  today?: string;
}

export interface UpcomingHomeGame {
  teamId: string;
  teamName: string;
  plan: ScheduledPlan;
  /** D-95 (2): its date has passed and it was not started ("Not started · <date>"); it stays startable. */
  past?: boolean;
}

export type TeamBadge = 'Owner' | 'Captain' | 'Co-Captain' | 'Scorer' | 'Viewer' | 'On this device only';

export interface HomeTeam {
  team: TeamActionTeam;
  role: Role | null;
  isOwner: boolean;
  deviceOnly: boolean;
  /** Owner badge for the accountable Owner; otherwise the Team_Role, or Device_Team. */
  badge: TeamBadge | null;
}

/** One-line empty states for the Home component (Requirement 17.6). */
export interface HomeEmptyStates {
  upcoming: boolean;
  unfinished: boolean;
  recent: boolean;
  myTeams: boolean;
}

export interface HomeSections {
  /** Up to 5 upcoming scheduled games, earliest date/time first. */
  upcoming: UpcomingHomeGame[];
  /** Every non-Final game on this device (no limit), most recent first. */
  unfinished: DeviceGame[];
  /** Up to 5 Final games, most recent first. */
  recent: DeviceGame[];
  /** The account's teams, in input order, with Owner/Team_Role badges. */
  myTeams: HomeTeam[];
  /** True when that section has nothing to render. */
  empty: HomeEmptyStates;
}

export const summaryOf = (game: DeviceGame): LibrarySummary =>
  'summary' in game ? game.summary : game;

export const isFinalGame = (game: DeviceGame): boolean => summaryOf(game).status === 'complete';

/**
 * Audit M1 (D-95 (3), D-99, D-104): the game "View Game Summary" opens: the team's latest Final in the D-99 order (date, then the
 * scheduled-game time, then game ID), as the lists show it. The open game has no precedence, and a reopened game (shown in progress)
 * is never a summary. `shown` applies D-104 to a summary; the default shows it as stored.
 */
export function latestFinal<T extends DeviceGame>(games: readonly T[], shown: (summary: LibrarySummary) => LibrarySummary = s => s, timeOf?: TimeOf): T | null {
  return orderGames(games, timeOf).find(game => shown(summaryOf(game)).status === 'complete') ?? null;
}

/** D-98, D-99: newest first in the library's `orderGames` order (date, then scheduled-game time, then game ID). */
const recentFirst = (games: readonly DeviceGame[], timeOf?: TimeOf): DeviceGame[] => orderGames(games, timeOf);

const upcomingFirst = (a: UpcomingHomeGame, b: UpcomingHomeGame): number =>
  a.plan.date.localeCompare(b.plan.date)
  || a.plan.time.localeCompare(b.plan.time)
  || a.teamName.localeCompare(b.teamName)
  || a.plan.opponent.localeCompare(b.plan.opponent)
  || a.plan.id.localeCompare(b.plan.id);

const ROLE_BADGE: Record<Role, TeamBadge> = {
  owner: 'Captain',
  co_captain: 'Co-Captain',
  scorer: 'Scorer',
  viewer: 'Viewer',
};

/**
 * Requirement 17.4 badge: the accountable Owner is shown as Owner, otherwise the
 * Team_Role. A Device_Team has no role and reads "On this device only" (D-100).
 */
export function teamBadge(input: Pick<HomeTeamInput, 'role' | 'isOwner' | 'deviceOnly'>): TeamBadge | null {
  if (input.isOwner) return 'Owner';
  if (input.deviceOnly) return 'On this device only';
  return input.role ? ROLE_BADGE[input.role] ?? null : null;
}

/**
 * Requirement 17: the Home sections. Upcoming uses the existing `upcomingPlans` rule
 * (cancelled and started plans are not upcoming), then takes the earliest 5. Non-Final
 * games are all kept; Final games keep the 5 most recent. Empty input is valid.
 */
export function homeSections(input: HomeSectionsInput = {}): HomeSections {
  const teams = input.teams ?? [];
  const games = input.games ?? [];
  const today = input.today;
  const upcoming = teams
    .flatMap(({ team }) => upcomingPlans(team, today).map(plan => ({ teamId: team.teamId, teamName: team.name, plan, ...(today ? { past: isPastPlan(plan, today) } : {}) })))
    .sort((a, b) => Number(!!a.past) - Number(!!b.past) || upcomingFirst(a, b))
    .slice(0, 5);
  const unfinished = recentFirst(games.filter(game => !isFinalGame(game)), input.timeOf);
  const recent = recentFirst(games.filter(isFinalGame), input.timeOf).slice(0, 5);
  const myTeams: HomeTeam[] = teams.map(({ team, role = null, isOwner = false, deviceOnly = false }) => ({
    team,
    role,
    isOwner,
    deviceOnly,
    badge: teamBadge({ role, isOwner, deviceOnly }),
  }));
  return {
    upcoming,
    unfinished,
    recent,
    myTeams,
    empty: {
      upcoming: upcoming.length === 0,
      unfinished: unfinished.length === 0,
      recent: recent.length === 0,
      myTeams: myTeams.length === 0,
    },
  };
}

// ---- Primary action (Requirement 19) ----

export const PRIMARY_ACTIONS = ['resume', 'start', 'prepare', 'follow', 'schedule', 'summary'] as const;
export type PrimaryAction = typeof PRIMARY_ACTIONS[number];
export type PrimaryActionResult = PrimaryAction | null;

/** The capability each action needs. `null` means no action, so no capability. */
export const PRIMARY_ACTION_CAPABILITY: Readonly<Record<PrimaryAction, keyof TeamCapabilities>> = {
  resume: 'score',
  start: 'score',
  prepare: 'schedule',
  follow: 'view',
  schedule: 'schedule',
  summary: 'view',
};

export interface PrimaryTeamActionInput {
  /** This team; supplies `scheduledGames` when `plans` is not given. */
  team?: Pick<Team, 'scheduledGames'>;
  /** This team's scheduled plans. Cancelled and started plans are ignored. */
  plans?: readonly ScheduledPlan[];
  /** This team's games on this device (library records/games). */
  games?: readonly DeviceGame[];
  /** The team's open game on this device, even when it is not in `games` yet. */
  openGame?: DeviceGame | null;
  /** The next upcoming plan when the caller already selected it; null means none. */
  nextPlan?: ScheduledPlan | null;
  /** Whether this team has a Final game on this device, when `games` is not supplied. */
  hasFinalGame?: boolean;
  /**
   * D-95 (3), D-102, Requirement 28: the copy facts of this team's games, selected by team ID (the game index, this device's open game
   * and its Device_Team games). When given, they decide Resume and Follow instead of `games` and `openGame`: only a game this device
   * controls resumes, and a live game another device scores is followed. A same-name game of no team or another team is never here.
   */
  facts?: readonly TeamGameFact[];
}

/** One game of the team as the team screen sees it (the index entry's copy, holder and lifecycle, D-104 applied). */
export interface TeamGameFact {
  gameId: string;
  copy: GameCopyState;
  holder: GameHolder;
  lifecycle: GameLifecycle;
}

/** D-103: this device controls the game: it scores it, or the game exists only on this device. Only those resume. */
export const controlsGame = (fact: Pick<TeamGameFact, 'copy'>): boolean => fact.copy === 'scoring-here' || fact.copy === 'device-only';
/** The live game this device resumes, if any. */
export const resumableGame = (facts: readonly TeamGameFact[]): TeamGameFact | null =>
  facts.find(f => f.lifecycle === 'live' && controlsGame(f)) ?? null;
/** The live game another device scores, which this device follows on its Game page. */
export const followedGame = (facts: readonly TeamGameFact[]): TeamGameFact | null =>
  facts.find(f => f.lifecycle === 'live' && !controlsGame(f) && f.holder === 'other-device') ?? null;

/** The next upcoming plan: cancelled and started plans are never upcoming. */
function nextUpcoming(input: PrimaryTeamActionInput): ScheduledPlan | null {
  if (input.nextPlan !== undefined) return input.nextPlan;
  const plans = input.plans ?? input.team?.scheduledGames ?? [];
  return upcomingPlans({ scheduledGames: [...plans] })[0] ?? null;
}

function hasNonFinal(input: PrimaryTeamActionInput): boolean {
  if (input.facts) return resumableGame(input.facts) !== null;
  if (input.openGame && !isFinalGame(input.openGame)) return true;
  return (input.games ?? []).some(game => !isFinalGame(game));
}

function hasFinal(input: PrimaryTeamActionInput): boolean {
  if (input.hasFinalGame !== undefined) return input.hasFinalGame;
  if (input.openGame && isFinalGame(input.openGame)) return true;
  return (input.games ?? []).some(isFinalGame);
}

/**
 * Requirement 19, with D-95 (3) and D-102 (Requirement 28), first match wins:
 * 1. resume: a non-Final game of this team that this device controls (with `facts`: scoring here, or device-only), and `caps.score`;
 * 2. start: the next upcoming plan has a batting lineup, and `caps.score`;
 * 3. prepare: the next upcoming plan has an empty batting lineup, and `caps.schedule`;
 * 4. follow: with `facts`, a live game of this team that another device scores, and `caps.view` (it opens the Game page);
 * 5. schedule: no upcoming plan, and `caps.schedule`;
 * 6. summary: a Final game of this team is on this device, and `caps.view`;
 * 7. none (`null`).
 *
 * A Scorer with an empty plan lineup gets `start`: game-only lineup changes happen at
 * setup (D-24), and a Scorer has no `schedule` capability to prepare the saved plan.
 * A Viewer therefore reaches only `summary` or `null`.
 */
export function primaryTeamAction(input: PrimaryTeamActionInput, caps: TeamCapabilities, canStart = caps.score): PrimaryActionResult {
  if (hasNonFinal(input) && caps.score) return 'resume';
  const next = nextUpcoming(input);
  if (next && caps.score && canStart && ((next.lineup?.length ?? 0) > 0 || !caps.schedule)) return 'start';
  if (next && (next.lineup?.length ?? 0) === 0 && caps.schedule) return 'prepare';
  if (input.facts && followedGame(input.facts) && caps.view) return 'follow';
  if (!next && caps.schedule) return 'schedule';
  if (hasFinal(input) && caps.view) return 'summary';
  return null;
}
