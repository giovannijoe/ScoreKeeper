const PATHS = {
  home: '/home', setup: '/setup', lineup: '/setup/lineup', confirm: '/setup/confirm',
  teams: '/teams', rules: '/rules', stats: '/stats', account: '/account',
  'game/score': '/game/score', 'game/box-score': '/game/box-score', 'game/teams': '/game/teams', 'game/stats': '/game/stats',
  'game/book': '/game/book', 'game/more': '/game/more', 'game/account': '/game/account',
} as const;
export const TEAM_SECTIONS = ['overview', 'roster', 'games', 'access'] as const;
export type TeamSection = typeof TEAM_SECTIONS[number];
export type AppRoute = keyof typeof PATHS | 'team';
export type TeamRoute = { id: string; section: TeamSection };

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

export const routeHref = (route: AppRoute): string => route === 'team' ? '#/teams' : `#${PATHS[route]}`;
export function routeFromHash(hash: string): AppRoute | null {
  const route = (Object.keys(PATHS) as AppRoute[]).find(route => routeHref(route) === hash);
  if (route) return route;
  return teamRouteFromHash(hash) ? 'team' : null;
}

export function resolveAppRoute(hash: string, { hasGame, hasBasics, hasAccount }: {
  hasGame: boolean; hasBasics: boolean; hasAccount: boolean; signedIn: boolean;
}): AppRoute {
  // signedIn is part of the route contract (Property 8). App.tsx renders route 'home'
  // as Setup for guests and as Home_Dashboard for signed-in accounts.
  // Only a bare launch from an older bookmark/install retains the old active-slot boot behavior.
  if (!hash) return hasGame ? 'game/score' : 'home';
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
export function navFor(route: AppRoute | null, signedIn: boolean): 'game' | 'app' | null {
  if (!route) return null;
  if (route.startsWith('game/')) return 'game';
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