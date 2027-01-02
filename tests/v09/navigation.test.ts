import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { appDestinationFor, backTarget, navFor, resolveAppRoute, routeFromHash, routeHref, teamHref, teamRouteFromHash, TEAM_SECTIONS } from '../../src/appRoute.ts';

const noData = { hasGame: false, hasBasics: false, hasAccount: false, signedIn: false, scoringHere: false };
const established = { ...noData, hasGame: true, scoringHere: true };

test('legacy bare entry can resume, but explicit Home and standalone screens never depend on the active slot', () => {
  assert.equal(resolveAppRoute('', noData), 'home');
  assert.equal(resolveAppRoute('', established), 'game/score');
  for (const route of ['home', 'setup', 'lineup', 'teams', 'stats'] as const) {
    assert.equal(routeFromHash(routeHref(route)), route);
    assert.equal(resolveAppRoute(routeHref(route), established), route);
  }
});

test('unusable and unknown deep links fall back without interpreting a URL as active-slot intent', () => {
  assert.equal(resolveAppRoute('#/unknown', established), 'home');
  assert.equal(resolveAppRoute('#/game/score', noData), 'home');
  assert.equal(resolveAppRoute('#/game/box-score', noData), 'home');
  assert.equal(resolveAppRoute('#/game/box-score', established), 'game/box-score');
  assert.equal(resolveAppRoute('#/game/stats', noData), 'stats');
  assert.equal(resolveAppRoute('#/game/teams', noData), 'teams');
  assert.equal(resolveAppRoute('#/setup/confirm', established), 'setup');
  assert.equal(resolveAppRoute('#/setup/confirm', { ...established, hasBasics: true }), 'confirm');
  assert.equal(resolveAppRoute('#/game/account', established), 'game/more');
  assert.equal(resolveAppRoute('#/game/account', { ...noData, hasAccount: true }), 'account');
});

test('bare landing and app destinations do not depend on signedIn; the shell chooses the guest or signed-in Home', () => {
  for (const signedIn of [false, true]) {
    assert.equal(resolveAppRoute('', { ...noData, signedIn }), 'home');
    assert.equal(resolveAppRoute('', { ...established, signedIn }), 'game/score');
    assert.equal(resolveAppRoute('#/teams', { ...established, signedIn }), 'teams');
    assert.equal(resolveAppRoute('#/rules', { ...established, signedIn }), 'rules');
  }
});

test('team routes carry encoded ids and only overview, roster, games or access sections', () => {
  assert.equal(teamHref('team 1'), '#/teams/team%201/overview');
  assert.equal(teamHref('a/b', 'access'), '#/teams/a%2Fb/access');
  assert.deepEqual(teamRouteFromHash(teamHref('team 1')), { id: 'team 1', section: 'overview' });
  assert.deepEqual(teamRouteFromHash(teamHref('a/b', 'games')), { id: 'a/b', section: 'games' });
  for (const section of TEAM_SECTIONS) {
    const hash = `#/teams/t%2F1/${section}`;
    assert.deepEqual(teamRouteFromHash(hash), { id: 't/1', section });
    assert.equal(routeFromHash(hash), 'team');
    assert.equal(resolveAppRoute(hash, { ...established, signedIn: true }), 'team');
    assert.equal(resolveAppRoute(hash, { ...established, signedIn: false }), 'team');
  }
  assert.deepEqual(teamRouteFromHash('#/teams/abc'), { id: 'abc', section: 'overview' });
  assert.equal(routeFromHash('#/teams'), 'teams');
});

test('invalid team sections and malformed hashes fall back to Home', () => {
  const invalid = [
    '#/teams/', '#/teams//roster', '#/teams/abc/', '#/teams/abc/settings',
    '#/teams/abc/roster/extra', '#/teams/%ZZ/roster',
  ];
  for (const hash of invalid) {
    assert.equal(teamRouteFromHash(hash), null, hash);
    assert.equal(routeFromHash(hash), null, hash);
    assert.equal(resolveAppRoute(hash, established), 'home', hash);
  }
});

test('navFor picks Game_Nav for every game route and App_Nav only for a signed-in app destination', () => {
  for (const route of ['game/score', 'game/box-score', 'game/teams', 'game/stats', 'game/book', 'game/more', 'game/account'] as const) {
    assert.equal(navFor(route, false), 'game');
    assert.equal(navFor(route, true), 'game');
  }
  for (const route of ['home', 'teams', 'team', 'stats', 'account', 'rules'] as const) {
    assert.equal(navFor(route, true), 'app');
    assert.equal(navFor(route, false), null);
  }
  for (const route of ['setup', 'lineup', 'confirm'] as const) {
    assert.equal(navFor(route, true), null);
    assert.equal(navFor(route, false), null);
  }
  assert.equal(navFor(null, true), null);
});

test('appDestinationFor marks Home, Teams, Stats and Account, with team dashboards and rule profiles mapped', () => {
  assert.equal(appDestinationFor('home'), 'home');
  assert.equal(appDestinationFor('teams'), 'teams');
  assert.equal(appDestinationFor('team'), 'teams');
  assert.equal(appDestinationFor('stats'), 'stats');
  assert.equal(appDestinationFor('account'), 'account');
  assert.equal(appDestinationFor('rules'), 'account');
  for (const route of ['setup', 'lineup', 'confirm', 'game/score', 'game/box-score', 'game/teams', 'game/stats', 'game/book', 'game/more', 'game/account'] as const) {
    assert.equal(appDestinationFor(route), null, route);
  }
  assert.equal(appDestinationFor(null), null);
});test('v1.3.3 (Requirement 20): the team screen\'s Back follows history to Home, TEAMS or Account, and opens TEAMS from a link with no origin', () => {
  const fallback = routeHref('teams');
  for (const origin of [routeHref('home'), routeHref('teams'), routeHref('account'), teamHref('t 1', 'games'), '#/games/g%201/summary'] as const) {
    assert.equal(backTarget(origin, fallback), 'history', origin);
  }
  for (const origin of [undefined, null, '', 'home', 'https://example.com/#/home'] as const) {
    assert.equal(backTarget(origin, fallback), '#/teams', String(origin));
  }
  // A section change replaces the address and keeps the entry's origin, so the section never becomes the origin.
  assert.equal(routeFromHash(teamHref('t 1', 'access')), 'team');
});
