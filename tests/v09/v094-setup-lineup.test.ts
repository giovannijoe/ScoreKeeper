// v0.9.4 (B-105): Setup's "Save this lineup" keeps an Inactive player's saved place, like the Teams editor (v0.9.3 F5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { keepInactive, lineupBeingReplaced, resolveLineup, specFromPlayers, withDefaultLineup, withPreset } from '../../src/domain/teams.ts';
import type { Team } from '../../src/domain/teams.ts';

const p = (id: string, active = true) => ({ id, name: id.toUpperCase(), number: '', active });
const team = {
  teamId: 't', name: 'T', players: [p('a'), p('b', false), p('c'), p('d'), p('e', false)],
  defaultLineup: { lineup: ['a', 'b', 'c'], bench: ['d', 'e'] },
  presets: [{ id: 'p1', name: 'Lefties', lineup: ['e', 'c', 'a'], bench: ['d', 'b'] }],
} as unknown as Team;

test('Setup save as default lineup: Inactive players keep their saved places; the edited order is saved for everyone else', () => {
  const today = resolveLineup(team, team.defaultLineup);
  assert.deepEqual(today.lineup.map(x => x.id), ['a', 'c'], 'Inactive players are not in today\'s lineup');
  const { spec } = specFromPlayers(team, [today.lineup[1], today.lineup[0]], today.bench);
  const saved = withDefaultLineup(team, keepInactive(team, lineupBeingReplaced(team, 'default'), spec), 'now');
  assert.deepEqual(saved.defaultLineup, { lineup: ['c', 'b', 'a'], bench: ['d', 'e'] });
});

test('Setup save as preset: an existing preset of the same name (any case) keeps its Inactive players; a new name has nothing to keep', () => {
  assert.equal(lineupBeingReplaced(team, 'preset', '  lefties '), team.presets?.[0]);
  assert.equal(lineupBeingReplaced(team, 'preset', 'Righties'), undefined);
  const edited = { lineup: ['a', 'c'], bench: ['d'] };
  const same = withPreset(team, 'LEFTIES', keepInactive(team, lineupBeingReplaced(team, 'preset', 'LEFTIES'), edited), 'new-id', 'now');
  assert.deepEqual(same.presets?.[0], { id: 'p1', name: 'LEFTIES', lineup: ['e', 'a', 'c'], bench: ['d', 'b'] });
  const fresh = withPreset(team, 'Righties', keepInactive(team, lineupBeingReplaced(team, 'preset', 'Righties'), edited), 'new-id', 'now');
  assert.deepEqual(fresh.presets?.[1], { id: 'new-id', name: 'Righties', lineup: ['a', 'c'], bench: ['d'] });
});
