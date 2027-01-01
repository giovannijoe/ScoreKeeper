// v0.9.6 (B-206): pure selectors for the Home dashboard and the Team_Dashboard.
// No React, storage, clock, network or Server access: the caller supplies the teams and the
// games this device holds, and (for the primary action) the capability mirror from
// `src/sync/permissions.ts`. The Server remains the authority; these only choose what to offer.
import { orderGames } from './library.ts';
import type { LibraryGame, LibrarySummary, TimeOf } from './library.ts';
import { upcomingPlans } from './teams.ts';
import type { ScheduledPlan, Team } from './teams.ts';
import type { Role } from '../sync/gateway.ts';
import type { TeamCapabilities } from '../sync/permissions.ts';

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
}

export interface UpcomingHomeGame {
  teamId: string;
  teamName: string;
  plan: ScheduledPlan;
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
  const upcoming = teams
    .flatMap(({ team }) => upcomingPlans(team).map(plan => ({ teamId: team.teamId, teamName: team.name, plan })))
    .sort(upcomingFirst)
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

export const PRIMARY_ACTIONS = ['resume', 'start', 'prepare', 'schedule', 'summary'] as const;
export type PrimaryAction = typeof PRIMARY_ACTIONS[number];
export type PrimaryActionResult = PrimaryAction | null;

/** The capability each action needs. `null` means no action, so no capability. */
export const PRIMARY_ACTION_CAPABILITY: Readonly<Record<PrimaryAction, keyof TeamCapabilities>> = {
  resume: 'score',
  start: 'score',
  prepare: 'schedule',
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
}

/** The next upcoming plan: cancelled and started plans are never upcoming. */
function nextUpcoming(input: PrimaryTeamActionInput): ScheduledPlan | null {
  if (input.nextPlan !== undefined) return input.nextPlan;
  const plans = input.plans ?? input.team?.scheduledGames ?? [];
  return upcomingPlans({ scheduledGames: [...plans] })[0] ?? null;
}

function hasNonFinal(input: PrimaryTeamActionInput): boolean {
  if (input.openGame && !isFinalGame(input.openGame)) return true;
  return (input.games ?? []).some(game => !isFinalGame(game));
}

function hasFinal(input: PrimaryTeamActionInput): boolean {
  if (input.hasFinalGame !== undefined) return input.hasFinalGame;
  if (input.openGame && isFinalGame(input.openGame)) return true;
  return (input.games ?? []).some(isFinalGame);
}

/**
 * Requirement 19, first match wins:
 * 1. resume: a non-Final game of this team is open or in the library, and `caps.score`;
 * 2. start: the next upcoming plan has a batting lineup, and `caps.score`;
 * 3. prepare: the next upcoming plan has an empty batting lineup, and `caps.schedule`;
 * 4. schedule: no upcoming plan, and `caps.schedule`;
 * 5. summary: a Final game of this team is on this device, and `caps.view`;
 * 6. none (`null`).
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
  if (!next && caps.schedule) return 'schedule';
  if (hasFinal(input) && caps.view) return 'summary';
  return null;
}
