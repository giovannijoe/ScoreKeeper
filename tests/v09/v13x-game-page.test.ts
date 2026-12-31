// v1.3.1 WP-6 (Requirements 8, 13, 16): where the Game page reads its game from.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gamePageSource } from '../../src/sync/gamePage.ts';

const base = {
  gameId: 'g1',
  readable: true,
  slotGameId: null as string | null,
  libraryGameIds: [] as string[],
  index: { teamId: 't1', copy: 'not-here' as const, lifecycle: 'final' as const },
  online: true,
};

test('the open game comes first, then the library copy, then the cloud', () => {
  assert.equal(gamePageSource({ ...base, slotGameId: 'g1', libraryGameIds: ['g1'] }), 'slot');
  assert.equal(gamePageSource({ ...base, slotGameId: 'other', libraryGameIds: ['g1'] }), 'library');
  assert.equal(gamePageSource({ ...base, online: true }), 'cloud');
});

test('a listed game not on this device reads from the cloud online and shows the listed state offline', () => {
  assert.equal(gamePageSource({ ...base, online: true }), 'cloud');
  assert.equal(gamePageSource({ ...base, online: false }), 'listed');
});

test('an account that cannot read the game gets the unavailable state, even if a copy is on the device', () => {
  assert.equal(gamePageSource({ ...base, readable: false, slotGameId: 'g1', libraryGameIds: ['g1'] }), 'unavailable');
  assert.equal(gamePageSource({ ...base, readable: false }), 'unavailable');
});

test('an unknown game with no local copy and no team listing is unavailable', () => {
  assert.equal(gamePageSource({ ...base, index: null }), 'unavailable');
  assert.equal(gamePageSource({ ...base, index: null, online: false }), 'unavailable');
});