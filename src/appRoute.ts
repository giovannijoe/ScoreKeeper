const PATHS = {
  home: '/home', setup: '/setup', lineup: '/setup/lineup', confirm: '/setup/confirm',
  teams: '/teams', rules: '/rules', stats: '/stats', account: '/account',
  'game/score': '/game/score', 'game/box-score': '/game/box-score', 'game/teams': '/game/teams', 'game/stats': '/game/stats',
  'game/book': '/game/book', 'game/more': '/game/more', 'game/account': '/game/account',
} as const;
export const TEAM_SECTIONS = ['overview', 'roster', 'games', 'access'] as const;
export type TeamSection = typeof TEAM_SECTIONS[number];
export type AppRoute = keyof typeof PATHS | 'team' | 'game-page';
export type TeamRoute = { id: string; section: TeamSection };
export const GAME_PAGE_VIEWS = ['summary', 'plays', 'file'] as const;
export type GamePageView = typeof GAME_PAGE_VIEWS[number];
export type GamePageRoute = { gameId: string; view: GamePageView };

/**
 * A read-only Game page link (D-91). The id is encoded so it stays one path segment.
 * A missing or unknown view opens summary.
 */
export const gamePageHref = (gameId: string, view: GamePageView = 'summary'): string =>
  `#/games/${encodeURIComponent(gameId)}/${view}`;

/** The game and view named by a Game page hash, or null when the hash is not a Game page address. */
export function gamePageFromHash(hash: string): GamePageRoute | null {
  const match = /^#\/games\/([^/]+)(?:\/([^/]+))?$/.exec(hash);
  if (!match) return null;
  const [, encodedId, view] = match;
  try {
    const gameId = decodeURIComponent(encodedId);
    if (!gameId) return null;
    return { gameId, view: (GAME_PAGE_VIEWS as readonly string[]).includes(view ?? '') ? view as GamePageView : 'summary' };
  } catch {
    return null;
  }
}

/**
 * Requirements 9 and 20: where a screen's "← Back" goes. With an in-app origin (the address the entry was opened from, kept in
 * history state by goHref) it follows history; opened from a link with no origin, it opens the fallback address.
 */
export const backTarget = (originHash: string | null | undefined, fallbackHref: string): 'history' | string =>
  typeof originHash === 'string' && originHash.startsWith('#/') ? 'history' : fallbackHref;
/** A Team_Dashboard link. The id is encoded so it stays one path segment. */
export const teamHref = (id: string, section: TeamSection = 'overview'): string =>
  `#/teams/${encodeURIComponent(id)}/${section}`;

/** The parameterized part of a team route, or null for an invalid team hash. */
export function teamRouteFromHash(hash: string): TeamRoute | null {
  const match = /^#\/teams\/([^/]+)(?:\/([^/]+))?$/.exec(hash);
  if (!match) return null;
  const [, encodedId, section] = match;
  if (section !== undefined && !(TEAM_SECTIONS as readonly string[]).includes(section)) return null;
  try {
    const id = decodeURIComponent(encodedId);
    return id ? { id, section: (section as TeamSection | undefined) ?? 'overview' } : null;
  } catch {
    return null; // malformed percent-encoding
  }
}

export const routeHref = (route: AppRoute): string =>
  route === 'team' ? '#/teams' : route === 'game-page' ? '#/games' : `#${PATHS[route]}`;
export function routeFromHash(hash: string): AppRoute | null {
  const route = (Object.keys(PATHS) as AppRoute[]).find(route => routeHref(route) === hash);
  if (route) return route;
  if (gamePageFromHash(hash)) return 'game-page';
  return teamRouteFromHash(hash) ? 'team' : null;
}

export function resolveAppRoute(hash: string, { hasGame, hasBasics, hasAccount, scoringHere }: {
  hasGame: boolean; hasBasics: boolean; hasAccount: boolean; signedIn: boolean;
  /** D-93: this device scores an unfinished game. Falls back to hasGame for callers that do not supply it. */
  scoringHere?: boolean;
}): AppRoute {
  // signedIn is part of the route contract (Property 8). App.tsx renders route 'home'
  // as Setup for guests and as Home_Dashboard for signed-in accounts.
  // Only a bare launch from an older bookmark/install retains the old active-slot boot behavior.
  if (!hash) return (scoringHere ?? hasGame) ? 'game/score' : 'home';
  const route = routeFromHash(hash);
  if (route === 'confirm' && !hasBasics) return 'setup';
  if (route === 'game/account') return hasAccount ? hasGame ? route : 'account' : hasGame ? 'game/more' : 'home';
  if (route === 'account' && !hasAccount) return 'home';
  if (!hasGame) {
    if (route === 'game/stats') return 'stats';
    if (route === 'game/teams') return 'teams';
    if (route?.startsWith('game/')) return 'home';
  }
  return route ?? 'home';
}

/** Which bottom navigation belongs to this route. Hiding a nav is presentation, never security. */
export function navFor(route: AppRoute | null, signedIn: boolean, originHash = ''): 'game' | 'app' | null {
  if (!route) return null;
  if (route.startsWith('game/')) return 'game';
  if (route === 'game-page') {
    // D-91: a Game page keeps the shell it was opened from.
    if (originHash.startsWith('#/game/')) return 'game';
    return signedIn ? 'app' : null;
  }
  return signedIn && appDestinationFor(route) ? 'app' : null;
}

/** The App_Nav destination for a signed-in route: a team dashboard keeps TEAMS current and rule profiles sit under ACCOUNT. */
export type AppDestination = 'home' | 'teams' | 'stats' | 'account';
export function appDestinationFor(route: AppRoute | null): AppDestination | null {
  if (route === 'home') return 'home';
  if (route === 'teams' || route === 'team') return 'teams';
  if (route === 'stats') return 'stats';
  if (route === 'account' || route === 'rules') return 'account';
  return null;
}