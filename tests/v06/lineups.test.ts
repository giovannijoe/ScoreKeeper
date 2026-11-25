// v0.6 Task 2: reusable batting lineups (default + presets), bench moves, substitutions, and games that never change when a team does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanTeam, parseTeamsImport, readTeam, resolveLineup, specFromPlayers, teamProblems, teamsExportJson, withDefaultLineup, withoutPreset, withPreset } from '../../src/domain/teams.ts';
import type { Team } from '../../src/domain/teams.ts';
import { createGame } from '../../src/domain/engine.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { exec, makeConfig, play } from '../v05/helpers.ts';
const T0 = '2026-11-01T10:00:00.000Z', T1 = '2026-11-02T10:00:00.000Z', T2 = '2026-11-03T10:00:00.000Z';
const ids = (list: { id: string }[]) => list.map(p => p.id);
/** Seven players; `g` is inactive. */
const team = (over: Partial<Team> = {}): Team => ({ teamId: 't1', name: 'Sluggers', createdAt: T0, updatedAt: T0, players: [
  { id: 'a', name: 'Ann', number: '7', category: 'F', active: true }, { id: 'b', name: 'Bo', number: '12', category: 'M', active: true },
  { id: 'c', name: 'Cy', number: '3', category: 'M', active: true }, { id: 'd', name: 'Di', number: '9', category: 'F', active: true },
  { id: 'e', name: 'Ed', number: '21', category: 'M', active: true }, { id: 'f', name: 'Flo', number: '5', category: 'F', active: true },
  { id: 'g', name: 'Gus', number: '44', category: 'M', active: false }], ...over });

test('no saved lineup: every active player bats in roster order, bench empty (Task 1 behaviour)', () => {
  const r = resolveLineup(team());
  assert.deepEqual(ids(r.lineup), ['a', 'b', 'c', 'd', 'e', 'f']); assert.deepEqual(r.bench, []);
});
test('saved lineup: order and bench are restored, with number and M/F taken from the roster', () => {
  const r = resolveLineup(team(), { lineup: ['d', 'a', 'c', 'b'], bench: ['f', 'e'] });
  assert.deepEqual(ids(r.lineup), ['d', 'a', 'c', 'b']); assert.deepEqual(ids(r.bench), ['f', 'e']);
  assert.deepEqual(r.lineup[0], { id: 'd', name: 'Di', number: '9', category: 'F' });
});
test('a roster edit after saving is reflected: renamed/renumbered players show new details, inactive and removed players drop out, new players start on the bench', () => {
  const saved = { lineup: ['d', 'a', 'g', 'zz', 'b'], bench: ['c', 'a'] };
  const edited = team({ players: [...team().players.map(p => p.id === 'a' ? { ...p, name: 'Annie', number: '17' } : p), { id: 'h', name: 'Hal', number: '8', active: true }] });
  const r = resolveLineup(edited, saved);
  assert.deepEqual(ids(r.lineup), ['d', 'a', 'b'], 'inactive g, unknown zz and the duplicate of a are dropped');
  assert.equal(r.lineup[1].name, 'Annie'); assert.equal(r.lineup[1].number, '17');
  assert.deepEqual(ids(r.bench), ['c', 'e', 'f', 'h'], 'saved bench first, then active players the saved lineup never mentioned');
});
test('a reactivated player returns to the saved place', () => {
  const t = team({ defaultLineup: { lineup: ['a', 'g', 'b'], bench: [] } });
  assert.deepEqual(ids(resolveLineup(t, t.defaultLineup).lineup), ['a', 'b']);
  const back = { ...t, players: t.players.map(p => p.id === 'g' ? { ...p, active: true } : p) };
  assert.deepEqual(ids(resolveLineup(back, back.defaultLineup).lineup), ['a', 'g', 'b']);
});
test('specFromPlayers keeps order and counts game-only players it cannot save', () => {
  const t = team(), r = resolveLineup(t);
  const guest = { id: 'guest-1', name: 'Guest', number: '99' };
  const { spec, skipped } = specFromPlayers(t, [r.lineup[2], guest, r.lineup[0]], [r.lineup[1]]);
  assert.deepEqual(spec, { lineup: ['c', 'a'], bench: ['b'] }); assert.equal(skipped, 1);
});
test('default lineup and presets: save, replace by name (case-insensitive, same id), delete; roster untouched', () => {
  const base = team(), spec1 = { lineup: ['b', 'a'], bench: ['c'] }, spec2 = { lineup: ['a', 'b', 'c'], bench: [] };
  const d = withDefaultLineup(base, spec1, T1);
  assert.deepEqual(d.defaultLineup, spec1); assert.equal(d.updatedAt, T1); assert.deepEqual(d.players, base.players); assert.equal(base.defaultLineup, undefined, 'input not mutated');
  const p1 = withPreset(d, '  Vs Lefties ', spec1, 'p-1', T1); assert.deepEqual(p1.presets, [{ id: 'p-1', name: 'Vs Lefties', ...spec1 }]);
  const p2 = withPreset(p1, 'vs lefties', spec2, 'p-IGNORED', T2); assert.equal(p2.presets!.length, 1); assert.deepEqual(p2.presets![0], { id: 'p-1', name: 'vs lefties', ...spec2 });
  const p3 = withPreset(p2, 'Night games', spec1, 'p-2', T2); assert.deepEqual(p3.presets!.map(x => x.id), ['p-1', 'p-2']);
  const gone = withoutPreset(p3, 'p-1', T2); assert.deepEqual(gone.presets!.map(x => x.id), ['p-2']);
  assert.equal('presets' in withoutPreset(gone, 'p-2', T2), false); assert.deepEqual(gone.defaultLineup, spec1);
  assert.deepEqual(teamProblems(p3), []);
});
test('preset validation: names required, unique ignoring case, bounded', () => {
  const t = team({ presets: [{ id: 'x', name: 'A', lineup: [], bench: [] }, { id: 'y', name: ' a ', lineup: [], bench: [] }] });
  assert.match(teamProblems(t).join(), /both named/);
  assert.match(teamProblems(team({ presets: [{ id: 'x', name: ' ', lineup: [], bench: [] }] })).join(), /needs a name/);
  assert.match(teamProblems(team({ presets: [{ id: 'x', name: 'A', lineup: [], bench: [] }, { id: 'x', name: 'B', lineup: [], bench: [] }] })).join(), /repeated id/);
});
test('removing a player from the roster removes them from saved lineups; making them inactive does not', () => {
  const t = team({ defaultLineup: { lineup: ['a', 'g', 'b'], bench: ['c'] }, presets: [{ id: 'p', name: 'P', lineup: ['c', 'a'], bench: ['b'] }] });
  const removed = cleanTeam({ ...t, players: t.players.filter(p => p.id !== 'a' && p.id !== 'b') }, T1);
  assert.deepEqual(removed.defaultLineup, { lineup: ['g'], bench: ['c'] }); assert.deepEqual(removed.presets![0], { id: 'p', name: 'P', lineup: ['c'], bench: [] });
  const inactive = cleanTeam({ ...t, players: t.players.map(p => p.id === 'a' ? { ...p, active: false } : p) }, T1);
  assert.deepEqual(inactive.defaultLineup, t.defaultLineup);
});
test('export/import round-trips lineups exactly; a Task 1 team without lineups is still valid; bad lineups reject the file', () => {
  const full = team({ defaultLineup: { lineup: ['b', 'a'], bench: ['c'] }, presets: [{ id: 'p', name: 'Night', lineup: ['a'], bench: ['b', 'c'] }] });
  const parsed = parseTeamsImport(teamsExportJson([full, team({ teamId: 't2' })], T1));
  assert.ok(parsed.ok); if (parsed.ok) { assert.deepEqual(parsed.teams[0], full); assert.equal('defaultLineup' in parsed.teams[1], false); }
  const unknown = readTeam({ ...full, defaultLineup: { lineup: ['b', 'nobody'], bench: [] } }); assert.deepEqual(unknown!.defaultLineup, { lineup: ['b'], bench: [] });
  for (const bad of [{ defaultLineup: 'x' }, { defaultLineup: { lineup: [1], bench: [] } }, { defaultLineup: { lineup: [] } }, { presets: 'x' }, { presets: [{ id: 'p', lineup: [], bench: [] }] }, { presets: [{ id: 'p', name: 'N', lineup: 'a', bench: [] }] }]) assert.equal(readTeam({ ...team(), ...bad }), null, JSON.stringify(bad));
});
test('a game started from a saved lineup: slot ids stay stable through a bench substitution, and the bench player keeps their roster identity', () => {
  const t = team({ defaultLineup: { lineup: ['d', 'a', 'c', 'b', 'e', 'f'], bench: [] } }), r = resolveLineup(t, t.defaultLineup);
  const roster = [...r.lineup, ...resolveLineup(t, { lineup: [], bench: ['b'] }).bench.filter(p => !ids(r.lineup).includes(p.id))];
  const config = { ...makeConfig({ players: 6 }), roster, lineup: r.lineup.map(p => ({ slotId: `slot-${p.id}`, playerId: p.id })) };
  const created = createGame(config); assert.ok(created.ok); if (!created.ok) return;
  assert.deepEqual(created.state.config.lineup.map(l => l.slotId), ['slot-d', 'slot-a', 'slot-c', 'slot-b', 'slot-e', 'slot-f'], 'batting order = slot order');
  let s = play(created.state, '1B');
  const benchPlayer = { id: 'h', name: 'Hal', number: '8' };
  const withBench = createGame({ ...config, roster: [...roster, benchPlayer] }); assert.ok(withBench.ok); if (!withBench.ok) return;
  s = exec(play(withBench.state, '1B'), { type: 'substitute', slotId: 'slot-a', playerId: 'h' });
  assert.equal(s.view.membership['slot-a'], 'h'); assert.equal(s.view.membership['slot-d'], 'd');
  assert.deepEqual(s.config.lineup.map(l => l.slotId), config.lineup.map(l => l.slotId), 'slot ids never change');
});
test('past games are unaffected when the team, its roster or its saved lineups change afterwards', () => {
  let t = team({ defaultLineup: { lineup: ['a', 'b', 'c', 'd'], bench: ['e'] } });
  const r = resolveLineup(t, t.defaultLineup);
  const config = { ...makeConfig({ players: 4 }), roster: [...r.lineup, ...r.bench], lineup: r.lineup.map(p => ({ slotId: `slot-${p.id}`, playerId: p.id })) };
  const created = createGame(config); assert.ok(created.ok); if (!created.ok) return;
  const json = backupJson(play(created.state, '1B')), before = importBackup(json); assert.ok(before.ok); if (!before.ok) return;
  // Change everything about the team afterwards.
  t = withDefaultLineup(t, { lineup: ['d', 'c'], bench: ['a'] }, T2);
  t = withPreset(t, 'New', { lineup: ['e'], bench: [] }, 'p', T2);
  t = cleanTeam({ ...t, name: 'Renamed', players: t.players.filter(p => p.id !== 'b').map(p => p.id === 'a' ? { ...p, name: 'Annie', number: '99' } : p) }, T2);
  const after = importBackup(json); assert.ok(after.ok); if (!after.ok) return;
  assert.deepEqual(after.state.config, before.state.config);
  assert.deepEqual(after.state.config.roster.map(p => [p.id, p.name, p.number]), [['a', 'Ann', '7'], ['b', 'Bo', '12'], ['c', 'Cy', '3'], ['d', 'Di', '9'], ['e', 'Ed', '21'], ['f', 'Flo', '5']]);
  assert.deepEqual(after.state.config.lineup.map(l => l.slotId), ['slot-a', 'slot-b', 'slot-c', 'slot-d']);
  assert.deepEqual(after.state.view, before.state.view);
});
