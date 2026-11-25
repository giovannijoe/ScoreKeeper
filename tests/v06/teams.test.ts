// v0.6 Task 1: pure team / roster rules, import validation, merge policy, and player identity through a real game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { activePlayers, cleanTeam, createTeam, newRosterPlayer, parseTeamsImport, planImport, readTeam, teamProblems, teamsExportJson } from '../../src/domain/teams.ts';
import type { Team } from '../../src/domain/teams.ts';
import { createGame } from '../../src/domain/engine.ts';
import { backupJson, importBackup } from '../../src/domain/export.ts';
import { exec, makeConfig, play } from '../v05/helpers.ts';
const T0 = '2026-11-01T10:00:00.000Z', T1 = '2026-11-02T10:00:00.000Z';
const team = (over: Partial<Team> = {}): Team => ({ teamId: 't1', name: 'Sluggers', createdAt: T0, updatedAt: T0, players: [
  { id: 'pl-a', name: 'Ann', number: '7', category: 'F', active: true }, { id: 'pl-b', name: 'Bo', number: '12', category: 'M', active: true },
  { id: 'pl-c', name: 'Cy', number: '3', active: false }, { id: 'pl-d', name: 'Di', number: '9', category: 'F', active: true }], ...over });

test('team validation: name, player names, lengths, duplicate ids', () => {
  assert.deepEqual(teamProblems(team()), []);
  assert.match(teamProblems(createTeam('  ', 't', T0)).join(), /name/);
  const blank = team({ players: [newRosterPlayer('x')] }); assert.match(teamProblems(blank).join(), /Player 1 needs a name/);
  assert.match(teamProblems(team({ players: [{ id: 'x', name: 'A', number: '1234567890123', active: true }] })).join(), /jersey/);
  assert.match(teamProblems(team({ players: [{ id: 'x', name: 'A', number: '1', active: true }, { id: 'x', name: 'B', number: '2', active: true }] })).join(), /repeats an internal id/);
});
test('cleanTeam trims text, drops unset category, stamps updatedAt, keeps ids', () => {
  const dirty = team({ name: '  Sluggers ', players: [{ id: 'pl-a', name: ' Ann ', number: ' 7 ', category: undefined, active: true }] });
  const clean = cleanTeam(dirty, T1);
  assert.equal(clean.name, 'Sluggers'); assert.equal(clean.updatedAt, T1); assert.equal(clean.createdAt, T0);
  assert.deepEqual(clean.players, [{ id: 'pl-a', name: 'Ann', number: '7', active: true }]); assert.equal('category' in clean.players[0], false);
});
test('activePlayers keeps roster order and ids, skips inactive, carries M/F', () => {
  assert.deepEqual(activePlayers(team()), [{ id: 'pl-a', name: 'Ann', number: '7', category: 'F' }, { id: 'pl-b', name: 'Bo', number: '12', category: 'M' }, { id: 'pl-d', name: 'Di', number: '9', category: 'F' }]);
});
test('export then import round-trips every field exactly', () => {
  const teams = [team(), team({ teamId: 't2', name: 'Owls', players: [] })];
  const parsed = parseTeamsImport(teamsExportJson(teams, T1));
  assert.ok(parsed.ok); if (parsed.ok) assert.deepEqual(parsed.teams, teams);
});
test('import rejects bad files whole, with a reason, and never partially', () => {
  const good = JSON.parse(teamsExportJson([team()], T1));
  const bad = (mutate: (j: any) => void) => { const j = structuredClone(good); mutate(j); return parseTeamsImport(JSON.stringify(j)); };
  const err = (r: ReturnType<typeof parseTeamsImport>) => { assert.equal(r.ok, false); return r.ok ? '' : r.error; };
  assert.match(err(parseTeamsImport('not json')), /not valid JSON/);
  assert.match(err(parseTeamsImport('{"schemaVersion":4,"config":{}}')), /not a Diamond Ledger teams file/);
  assert.match(err(parseTeamsImport('[]')), /not a Diamond Ledger teams file/);
  assert.match(err(bad(j => { j.schema = 9; })), /Unsupported teams file schema 9/);
  assert.match(err(bad(j => { delete j.teams; })), /no team list/);
  assert.match(err(bad(j => { j.teams.push({ ...j.teams[0], teamId: 'other', players: [{ id: 'z', name: 'Z', number: '1', category: 'X', active: true }] }); })), /Team 2 .* invalid\. Nothing was imported/);
  assert.match(err(bad(j => { j.teams.push(structuredClone(j.teams[0])); })), /repeats another team's id/);
  assert.match(err(bad(j => { j.teams[0].players[0].active = 'yes'; })), /Team 1 .* invalid/);
  assert.match(err(bad(j => { j.teams[0].updatedAt = 'yesterday'; })), /Team 1 .* invalid/);
  assert.equal(readTeam({ ...team(), name: '' }), null);
});
test('planImport adds new teams, replaces only with a strictly newer copy, never deletes', () => {
  const here = [team(), team({ teamId: 't2', name: 'Owls', updatedAt: T1 })];
  const plan = planImport(here, [team({ updatedAt: T1, name: 'Sluggers 2' }), team({ teamId: 't2', name: 'Owls OLD', updatedAt: T0 }), team({ teamId: 't3', name: 'Hawks' })]);
  assert.deepEqual([plan.added, plan.updated, plan.unchanged], [1, 1, 1]);
  assert.deepEqual(plan.write.map(t => t.name), ['Sluggers 2', 'Hawks']);
  assert.deepEqual(planImport(here, here).write, [], 'importing the same file twice changes nothing');
});
test('player identity: a game from a saved team keeps roster ids through play, substitution and backup round-trip', () => {
  const roster = team({ players: Array.from({ length: 12 }, (_, i) => ({ id: `pl-${i}`, name: `Player ${i}`, number: String(i + 1), active: i !== 11 })) });
  const players = activePlayers(roster); // 11 active; pl-11 is inactive
  const base = makeConfig({ players: 10 });
  const config = { ...base, roster: players, lineup: players.slice(0, 10).map(p => ({ slotId: `slot-${p.id}`, playerId: p.id })) };
  const created = createGame(config); assert.ok(created.ok); if (!created.ok) return;
  assert.ok(!config.roster.some(p => p.id === 'pl-11'), 'inactive player is not in the game');
  let s = play(created.state, '1B');
  s = exec(s, { type: 'substitute', slotId: 'slot-pl-1', playerId: 'pl-10' });
  assert.equal(s.view.membership['slot-pl-1'], 'pl-10', 'the bench player is the same roster identity');
  assert.equal(s.config.lineup[1].slotId, 'slot-pl-1', 'slot ids stay stable');
  const restored = importBackup(backupJson(s)); assert.ok(restored.ok);
  if (restored.ok) { assert.equal(restored.state.view.membership['slot-pl-1'], 'pl-10'); assert.deepEqual(restored.state.config.roster.map(p => p.id), players.map(p => p.id)); }
});
