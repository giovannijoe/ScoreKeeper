import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { resolveAppRoute, routeFromHash, routeHref } from '../../src/appRoute.ts';

const noData = { hasGame: false, hasBasics: false, hasAccount: false };
const established = { ...noData, hasGame: true };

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
  assert.equal(resolveAppRoute('#/game/stats', noData), 'stats');
  assert.equal(resolveAppRoute('#/game/teams', noData), 'teams');
  assert.equal(resolveAppRoute('#/setup/confirm', established), 'setup');
  assert.equal(resolveAppRoute('#/setup/confirm', { ...established, hasBasics: true }), 'confirm');
  assert.equal(resolveAppRoute('#/game/account', established), 'game/more');
  assert.equal(resolveAppRoute('#/game/account', { ...noData, hasAccount: true }), 'account');
});
