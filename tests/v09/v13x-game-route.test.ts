// v1.3.1 WP-6 (Requirements 6, 9, 17): the Game page address, its shell from the origin, and D-93's launch landing.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  gamePageFromHash, gamePageHref, navFor, resolveAppRoute, routeFromHash,
} from '../../src/appRoute.ts';

const noData = { hasGame: false, hasBasics: false, hasAccount: false, signedIn: false };
const established = { ...noData, hasGame: true };

test('game page addresses name the game and a view, and an unknown view opens summary', () => {
  assert.equal(gamePageHref('game 1'), '#/games/game%201/summary');
  assert.equal(gamePageHref('a/b', 'plays'), '#/games/a%2Fb/plays');
  assert.deepEqual(gamePageFromHash(gamePageHref('game 1')), { gameId: 'game 1', view: 'summary' });
  assert.deepEqual(gamePageFromHash('#/games/g/plays'), { gameId: 'g', view: 'plays' });
  assert.deepEqual(gamePageFromHash('#/games/g/file'), { gameId: 'g', view: 'file' });
  assert.deepEqual(gamePageFromHash('#/games/g/unknown'), { gameId: 'g', view: 'summary' });
  assert.deepEqual(gamePageFromHash('#/games/g'), { gameId: 'g', view: 'summary' });
  assert.equal(gamePageFromHash('#/games/'), null);
  assert.equal(gamePageFromHash('#/games/%E0%A4%A/summary'), null);
  assert.equal(gamePageFromHash('#/game/score'), null);
  assert.equal(routeFromHash('#/games/g/plays'), 'game-page');
  assert.equal(resolveAppRoute('#/games/g/plays', noData), 'game-page');
});

test('the Game page keeps Game_Nav when opened from a game screen, and App_Nav otherwise', () => {
  assert.equal(navFor('game-page', true, '#/game/stats'), 'game');
  assert.equal(navFor('game-page', true, '#/game/score'), 'game');
  assert.equal(navFor('game-page', true, '#/stats'), 'app');
  assert.equal(navFor('game-page', true, '#/teams/t/games'), 'app');
  assert.equal(navFor('game-page', true, ''), 'app');
  assert.equal(navFor('game-page', false, '#/game/score'), 'game');
  assert.equal(navFor('game-page', false, '#/stats'), null);
  assert.equal(navFor('game-page', false, ''), null);
  // Existing routes keep their behaviour.
  assert.equal(navFor('game/score', true), 'game');
  assert.equal(navFor('stats', true), 'app');
  assert.equal(navFor('home', false), null);
});

test('a bare launch returns to Score only while this device scores an unfinished game (D-93)', () => {
  assert.equal(resolveAppRoute('', { ...established, scoringHere: true }), 'game/score');
  assert.equal(resolveAppRoute('', { ...established, scoringHere: false }), 'home');
  assert.equal(resolveAppRoute('', { ...noData, scoringHere: true }), 'game/score');
  assert.equal(resolveAppRoute('', { ...noData, scoringHere: false }), 'home');
  // Callers that do not supply scoringHere keep the old behaviour for a held game.
  assert.equal(resolveAppRoute('', established), 'game/score');
  assert.equal(resolveAppRoute('', noData), 'home');
});