// v0.6 saved teams and rosters. Pure data rules (no storage, no UI). Stored in the 'teams' object store of the existing database.
// A roster player's `id` is the game Player id: it never changes, so one person keeps one identity across games and substitutions.
import type { Player, RuleCategory } from './types.ts';

export const TEAMS_FORMAT = 'diamond-ledger-teams';
export const TEAMS_SCHEMA = 1;
export const MAX_NAME = 100, MAX_NUMBER = 12, MAX_PLAYERS = 60, MAX_TEAMS = 200;

export interface RosterPlayer { id: string; name: string; number: string; category?: RuleCategory; active: boolean }
/** `players` order is the default batting order when the team is loaded into Setup. */
export interface Team { teamId: string; name: string; players: RosterPlayer[]; createdAt: string; updatedAt: string }
export interface TeamsExport { format: typeof TEAMS_FORMAT; schema: number; exportedAt: string; teams: Team[] }

export function createTeam(name: string, teamId: string, now: string): Team { return { teamId, name: name.trim(), players: [], createdAt: now, updatedAt: now }; }
export function newRosterPlayer(id: string): RosterPlayer { return { id, name: '', number: '', active: true }; }

/** Returns user-facing problems; an empty list means the team may be saved. */
export function teamProblems(team: Team): string[] {
  const problems: string[] = [];
  if (!team.name.trim()) problems.push('Give the team a name.');
  if (team.name.length > MAX_NAME) problems.push(`Team name is longer than ${MAX_NAME} characters.`);
  if (team.players.length > MAX_PLAYERS) problems.push(`A roster holds at most ${MAX_PLAYERS} players.`);
  const ids = new Set<string>();
  team.players.forEach((p, i) => {
    if (!p.name.trim()) problems.push(`Player ${i + 1} needs a name.`);
    if (p.name.length > MAX_NAME) problems.push(`Player ${i + 1}: name is too long.`);
    if (p.number.length > MAX_NUMBER) problems.push(`Player ${i + 1}: jersey number is too long.`);
    if (ids.has(p.id)) problems.push(`Player ${i + 1} repeats an internal id.`);
    ids.add(p.id);
  });
  return problems;
}
/** Trim text fields; drop an unset category instead of storing `undefined`. */
export function cleanTeam(team: Team, now: string): Team {
  return { ...team, name: team.name.trim(), updatedAt: now, players: team.players.map(p => ({ id: p.id, name: p.name.trim(), number: p.number.trim(), ...(p.category ? { category: p.category } : {}), active: p.active })) };
}
/** Active players, in roster order, as game Players. Ids are preserved (identity across games). */
export function activePlayers(team: Team): Player[] {
  return team.players.filter(p => p.active).map(p => ({ id: p.id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}) }));
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isoTime = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
function readPlayer(raw: unknown): RosterPlayer | null {
  if (!isObject(raw)) return null;
  const { id, name, number, category, active } = raw;
  if (typeof id !== 'string' || !id || id.length > 100 || typeof name !== 'string' || typeof number !== 'string') return null;
  if (category !== undefined && category !== 'M' && category !== 'F') return null;
  if (typeof active !== 'boolean') return null;
  return { id, name, number, ...(category ? { category } : {}), active };
}
/** Strict structural check used for imported files and for records read back from storage. */
export function readTeam(raw: unknown): Team | null {
  if (!isObject(raw)) return null;
  const { teamId, name, players, createdAt, updatedAt } = raw;
  if (typeof teamId !== 'string' || !teamId || teamId.length > 100 || typeof name !== 'string' || !isoTime(createdAt) || !isoTime(updatedAt) || !Array.isArray(players)) return null;
  const read = players.map(readPlayer);
  if (read.some(p => p === null)) return null;
  const team: Team = { teamId, name, players: read as RosterPlayer[], createdAt, updatedAt };
  return teamProblems(team).length ? null : team;
}

export function teamsExportJson(teams: readonly Team[], now: string): string {
  const body: TeamsExport = { format: TEAMS_FORMAT, schema: TEAMS_SCHEMA, exportedAt: now, teams: [...teams] };
  return JSON.stringify(body, null, 2);
}
export type TeamsImport = { ok: true; teams: Team[] } | { ok: false; error: string };
/** All-or-nothing: one invalid team rejects the whole file, so a damaged export never half-imports. */
export function parseTeamsImport(text: string): TeamsImport {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'This file is not valid JSON.' }; }
  if (!isObject(raw) || raw.format !== TEAMS_FORMAT) return { ok: false, error: 'This is not a Diamond Ledger teams file. (A game backup restores through "Restore / open JSON backup".)' };
  if (raw.schema !== TEAMS_SCHEMA) return { ok: false, error: `Unsupported teams file schema ${String(raw.schema)}. This version reads schema ${TEAMS_SCHEMA}.` };
  if (!Array.isArray(raw.teams)) return { ok: false, error: 'The teams file has no team list.' };
  if (raw.teams.length > MAX_TEAMS) return { ok: false, error: `The teams file holds more than ${MAX_TEAMS} teams.` };
  const teams: Team[] = [], seen = new Set<string>();
  for (let i = 0; i < raw.teams.length; i++) {
    const team = readTeam(raw.teams[i]);
    if (!team) return { ok: false, error: `Team ${i + 1} in the file is invalid. Nothing was imported.` };
    if (seen.has(team.teamId)) return { ok: false, error: `Team ${i + 1} repeats another team's id. Nothing was imported.` };
    seen.add(team.teamId); teams.push(team);
  }
  return { ok: true, teams };
}
export interface MergePlan { write: Team[]; added: number; updated: number; unchanged: number }
/** A team already here (same teamId) is replaced only by a strictly newer copy; an older or identical copy is left alone. Nothing is ever deleted. */
export function planImport(existing: readonly Team[], incoming: readonly Team[]): MergePlan {
  const byId = new Map(existing.map(t => [t.teamId, t]));
  const plan: MergePlan = { write: [], added: 0, updated: 0, unchanged: 0 };
  for (const team of incoming) {
    const here = byId.get(team.teamId);
    if (!here) { plan.write.push(team); plan.added++; }
    else if (Date.parse(team.updatedAt) > Date.parse(here.updatedAt)) { plan.write.push(team); plan.updated++; }
    else plan.unchanged++;
  }
  return plan;
}
