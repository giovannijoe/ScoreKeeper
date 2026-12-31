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
  /** Navigate to a hash, remembering the full address it was opened from (D-91). */
  const goHref = (href: string, replace = false) => {
    if (window.location.hash !== href) {
      if (replace) window.history.replaceState(window.history.state, '', href);
      else window.history.pushState({
        diamondLedgerFrom: routeFromHash(window.location.hash),
        diamondLedgerFromHash: window.location.hash,
      }, '', href);
    }
    setHash(href);
  };
  const go = (route: AppRoute, replace = false) => goHref(routeHref(route), replace);
  const back = (fallback: AppRoute, ...allowed: AppRoute[]) => {
    const prev = window.history.state?.diamondLedgerFrom;
    if ([fallback, ...allowed].includes(prev)) window.history.back();
    else go(fallback);
  };
  return { hash, go, goHref, replaceHref: (href: string) => goHref(href, true), back };
}