import { useEffect, useState } from 'react';
import { routeFromHash, routeHref } from './appRoute.ts';
import type { AppRoute } from './appRoute.ts';

export function useAppRoute() {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const read = () => setHash(window.location.hash);
    window.addEventListener('popstate', read);
    window.addEventListener('hashchange', read);
    read();
    return () => { window.removeEventListener('popstate', read); window.removeEventListener('hashchange', read); };
  }, []);
  const go = (route: AppRoute, replace = false) => {
    const next = routeHref(route);
    if (window.location.hash !== next) {
      if (replace) window.history.replaceState(window.history.state, '', next);
      else window.history.pushState({ diamondLedgerFrom: routeFromHash(window.location.hash) }, '', next);
    }
    setHash(next);
  };
  const back = (fallback: AppRoute, ...allowed: AppRoute[]) => {
    const prev = window.history.state?.diamondLedgerFrom;
    if ([fallback, ...allowed].includes(prev)) window.history.back();
    else go(fallback);
  };
  return { hash, go, back };
}
