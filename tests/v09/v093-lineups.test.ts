// v0.9.3 (F5): the team lineup editor keeps an Inactive player's saved place (found in the independent review).
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepInactive } from '../../src/domain/teams.ts';

test('team lineup editor: an Inactive player keeps their saved place in the list they were in; everyone else follows the edit', () => {
  const team = { players: [{ id: 'a', active: true }, { id: 'b', active: false }, { id: 'c', active: true }, { id: 'd', active: true }, { id: 'e', active: false }] } as Parameters<typeof keepInactive>[0];
  const before = { lineup: ['a', 'b', 'c'], bench: ['d', 'e'] };
  assert.deepEqual(keepInactive(team, before, { lineup: ['c', 'a'], bench: ['d'] }), { lineup: ['c', 'b', 'a'], bench: ['d', 'e'] });
  assert.deepEqual(keepInactive(team, before, { lineup: ['d'], bench: ['c', 'a'] }), { lineup: ['d', 'b'], bench: ['c', 'e', 'a'] }, 'at its old position, or at the end of a shorter list');
  assert.deepEqual(keepInactive(team, undefined, { lineup: ['a'], bench: [] }), { lineup: ['a'], bench: [] }, 'a new lineup has nothing to keep');
});
