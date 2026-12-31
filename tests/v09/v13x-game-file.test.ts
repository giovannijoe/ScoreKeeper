// v1.3.1 WP-6 (#55, D-92): one game file name on every path.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gameFileName } from '../../src/domain/export.ts';
import { makeConfig } from '../v05/helpers.ts';

const state = (opponent: string) => ({ config: { ...makeConfig(), date: '2026-11-12', opponent } }) as Parameters<typeof gameFileName>[0];

test('a game file is named by date and opponent', () => {
  assert.equal(gameFileName(state('Harbour Hawks')), 'diamond-ledger-2026-11-12-Harbour-Hawks.json');
});

test('punctuation, accents and repeated separators become single hyphens; an empty opponent stays a game', () => {
  assert.equal(gameFileName(state('  Outcasts & Co. ')), 'diamond-ledger-2026-11-12-Outcasts-Co.json');
  assert.equal(gameFileName(state('Équipe locale')), 'diamond-ledger-2026-11-12-quipe-locale.json');
  assert.equal(gameFileName(state('!!!')), 'diamond-ledger-2026-11-12-game.json');
});
