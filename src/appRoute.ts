const PATHS = {
  home: '/home', setup: '/setup', lineup: '/setup/lineup', confirm: '/setup/confirm',
  teams: '/teams', rules: '/rules', stats: '/stats', account: '/account',
  'game/score': '/game/score', 'game/teams': '/game/teams', 'game/stats': '/game/stats',
  'game/book': '/game/book', 'game/more': '/game/more', 'game/account': '/game/account',
} as const;
export type AppRoute = keyof typeof PATHS;
export const routeHref = (route: AppRoute): string => `#${PATHS[route]}`;
export function routeFromHash(hash: string): AppRoute | null {
  return (Object.keys(PATHS) as AppRoute[]).find(route => routeHref(route) === hash) ?? null;
}

export function resolveAppRoute(hash: string, { hasGame, hasBasics, hasAccount }: {
  hasGame: boolean; hasBasics: boolean; hasAccount: boolean;
}): AppRoute {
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
