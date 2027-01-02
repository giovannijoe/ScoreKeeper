// v0.6 saved teams and rosters. Pure data rules (no storage, no UI). Stored in the 'teams' object store of the existing database.
// A roster player's `id` is the game Player id: it never changes, so one person keeps one identity across games and substitutions.
import type { Player, RuleCategory, Side } from './types.ts';

export const TEAMS_FORMAT = 'diamond-ledger-teams';
export const TEAMS_SCHEMA = 1;
export const MAX_NAME = 100, MAX_NUMBER = 12, MAX_PLAYERS = 60, MAX_TEAMS = 200, MAX_PRESETS = 20, MAX_SCHEDULED = 200;

/** v0.9.2 (SK-08): a team's type. It only sets what a NEW player starts as; it never rewrites a player already on the roster. */
export type TeamType = 'mens' | 'womens' | 'coed';
export const TEAM_TYPES: readonly TeamType[] = ['mens', 'womens', 'coed'];
export const TEAM_TYPE_LABEL: Record<TeamType, string> = { mens: 'Men\u2019s', womens: 'Women\u2019s', coed: 'Co-ed' };
/** Men's teams start new players as M, Women's as F, Co-ed as M (one tap to F). No type: nothing is assumed. */
export const defaultCategory = (type: TeamType | undefined): RuleCategory | undefined => type === 'mens' || type === 'coed' ? 'M' : type === 'womens' ? 'F' : undefined;
/** v0.9.2 (SK-07): a player's relationship to the TEAM. Game-day participation (starter, bench, not attending) is a separate choice made
 *  in game setup; neither stands in for the other. */
export type RosterStatus = 'regular' | 'call_up' | 'inactive';
export const ROSTER_STATUSES: readonly RosterStatus[] = ['regular', 'call_up', 'inactive'];
export const ROSTER_STATUS_LABEL: Record<RosterStatus, string> = { regular: 'Regular', call_up: 'Call-up', inactive: 'Inactive' };
/** A player's status. Records made before v0.9.2 have none: an active player is Regular and an inactive one is Inactive. */
export const rosterStatusOf = (p: { active: boolean; rosterStatus?: RosterStatus }): RosterStatus => p.rosterStatus ?? (p.active ? 'regular' : 'inactive');
/** Changing the status keeps `active` in step with it (a call-up can start a game; only Inactive stays out of new games). */
export const withRosterStatus = (p: RosterPlayer, status: RosterStatus): RosterPlayer => ({ ...p, rosterStatus: status, active: status !== 'inactive' });

export interface RosterPlayer { id: string; name: string; number: string; category?: RuleCategory; active: boolean; rosterStatus?: RosterStatus; importedPlayerIds?: string[] }
/** `players` order is the default batting order when the team is loaded into Setup. */
export interface Team { teamId: string; name: string; players: RosterPlayer[]; createdAt: string; updatedAt: string; teamType?: TeamType; roeDefault?: boolean; defaultLineup?: LineupSpec; presets?: LineupPreset[]; scheduledGames?: ScheduledPlan[] }
/** v0.9.5 (SK-10): a prepared game. Metadata and a per-game lineup only; the active play log is a separate game once started.
 *  `pendingStartGameId` is local only: the game was started offline and its plan link still needs the cloud. */
export interface ScheduledPlan {
  id: string; opponent: string; date: string; time: string; side: Side; profileId: string; profileVersion: number;
  lineup: string[]; bench: string[]; notAttending: string[];
  status: 'scheduled' | 'started'; startedGameId?: string;
  deletedAt?: string; pendingStartGameId?: string;
}
/** A game the Server lists for a started scheduled game's Link action (no domain dependency on the gateway row). */
export interface StartedGameLinkTarget { id: string; game_date: string | null; discarded_at?: string | null }
/**
 * #125 (D-110): eligible games for "Link to a different game". Discarded games, the plan's current game and a game already used by
 * another live started scheduled row are excluded. The scheduled game's date comes first; both groups keep the Server's order.
 */
export function startedGameLinkTargets<T extends StartedGameLinkTarget>(
  games: readonly T[],
  plan: Pick<ScheduledPlan, 'id' | 'date' | 'startedGameId'>,
  plans: readonly Pick<ScheduledPlan, 'id' | 'status' | 'deletedAt' | 'startedGameId'>[],
): T[] {
  const used = new Set(plans
    .filter(p => p.id !== plan.id && p.status === 'started' && !p.deletedAt && !!p.startedGameId)
    .map(p => p.startedGameId as string));
  const current = plan.startedGameId ?? plans.find(p => p.id === plan.id)?.startedGameId;
  const eligible = games.filter(g => !g.discarded_at && g.id !== current && !used.has(g.id));
  return [...eligible.filter(g => g.game_date === plan.date), ...eligible.filter(g => g.game_date !== plan.date)];
}
/** v0.6 Task 2: a saved batting order and bench as roster player ids only (names, numbers and M/F always come from the roster).
 *  Optional on Team, so Task 1 records and exports stay valid. */
export interface LineupSpec { lineup: string[]; bench: string[] }
export interface LineupPreset extends LineupSpec { id: string; name: string }
export interface TeamsExport { format: typeof TEAMS_FORMAT; schema: number; exportedAt: string; teams: Team[] }

export function createTeam(name: string, teamId: string, now: string, teamType?: TeamType): Team { return { teamId, name: name.trim(), players: [], createdAt: now, updatedAt: now, ...(teamType ? { teamType } : {}) }; }
/** A blank row for a new player; the team type picks M or F (observation 13). */
export function newRosterPlayer(id: string, teamType?: TeamType): RosterPlayer { const category = defaultCategory(teamType); return { id, name: '', number: '', ...(category ? { category } : {}), active: true }; }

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
  const names = new Set<string>(), presetIds = new Set<string>();
  if ((team.presets?.length ?? 0) > MAX_PRESETS) problems.push(`A team holds at most ${MAX_PRESETS} lineup presets.`);
  for (const preset of team.presets ?? []) {
    const key = preset.name.trim().toLowerCase();
    if (!key) problems.push('Every lineup preset needs a name.');
    else if (preset.name.length > MAX_NAME) problems.push('A lineup preset name is too long.');
    else if (names.has(key)) problems.push(`Two lineup presets are both named "${preset.name.trim()}".`);
    names.add(key);
    if (!preset.id || presetIds.has(preset.id)) problems.push('A lineup preset has a missing or repeated id.');
    presetIds.add(preset.id);
  }
  const planIds = new Set<string>();
  if ((team.scheduledGames?.length ?? 0) > MAX_SCHEDULED) problems.push(`A team holds at most ${MAX_SCHEDULED} scheduled games.`);
  for (const plan of team.scheduledGames ?? []) {
    if (!plan.id || planIds.has(plan.id)) problems.push('A scheduled game has a missing or repeated id.');
    planIds.add(plan.id);
    if (!plan.opponent.trim() || plan.opponent.length > MAX_NAME) problems.push('A scheduled game needs an opponent.');
    if (plan.profileId.length > MAX_NAME) problems.push('A scheduled game has an invalid league profile.');
    if (!Number.isSafeInteger(plan.profileVersion) || plan.profileVersion < 1 || plan.profileVersion > 100000) problems.push('A scheduled game has an invalid profile version.');
    const ids = [...plan.lineup, ...plan.bench, ...plan.notAttending];
    if (new Set(ids).size !== ids.length) problems.push('A scheduled game lists a player more than once.');
    if (ids.length > MAX_PLAYERS * 2) problems.push('A scheduled game lineup is too large.');
  }
  return problems;
}
/** Keep only ids that are on the roster, first occurrence only, and never the same player in both lists. */
export function pruneSpec(spec: LineupSpec, team: Pick<Team, 'players'>): LineupSpec {
  const known = new Set(team.players.map(p => p.id)), seen = new Set<string>();
  const keep = (ids: string[]) => ids.filter(id => known.has(id) && !seen.has(id) && (seen.add(id), true));
  const lineup = keep(spec.lineup); return { lineup, bench: keep(spec.bench) };
}
/** Trim text fields; drop an unset category instead of storing `undefined`. */
export function cleanTeam(team: Team, now: string): Team {
  const { defaultLineup, presets, scheduledGames, ...rest } = team;
  const cleaned: Team = { ...rest, name: team.name.trim(), updatedAt: now, players: team.players.map(p => ({ ...(p.importedPlayerIds?.length ? { importedPlayerIds: [...p.importedPlayerIds] } : {}), id: p.id, name: p.name.trim(), number: p.number.trim(), ...(p.category ? { category: p.category } : {}), active: p.rosterStatus ? p.rosterStatus !== 'inactive' : p.active, ...(p.rosterStatus ? { rosterStatus: p.rosterStatus } : {}) })) };
  // Removing a player from the roster also removes them from saved lineups; an inactive player keeps their saved place for when they return.
  if (defaultLineup) cleaned.defaultLineup = pruneSpec(defaultLineup, cleaned);
  if (presets?.length) cleaned.presets = presets.map(x => ({ id: x.id, name: x.name.trim(), ...pruneSpec(x, cleaned) }));
  if (scheduledGames?.length) {
    const known = new Set(cleaned.players.map(p => p.id));
    const keep = (ids: string[]) => ids.filter(id => known.has(id));
    cleaned.scheduledGames = scheduledGames.map(p => ({ ...p, lineup: keep(p.lineup), bench: keep(p.bench), notAttending: keep(p.notAttending) }));
  }
  return cleaned;
}
/** The game's starting lineup and bench for a team. No saved spec: every active player bats in roster order (Task 1 behaviour).
 *  With a spec: saved order is kept, inactive and removed players are dropped, and active players the spec never mentioned (added later) start on the bench. */
export function resolveLineup(team: Team, spec?: LineupSpec): { lineup: Player[]; bench: Player[] } {
  const asPlayer = (p: RosterPlayer): Player => ({ id: p.id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}) });
  const active = new Map(team.players.filter(p => p.active).map(p => [p.id, p]));
  if (!spec) return { lineup: [...active.values()].map(asPlayer), bench: [] };
  const used = new Set<string>();
  const take = (ids: string[]) => ids.flatMap(id => { const p = active.get(id); if (!p || used.has(id)) return []; used.add(id); return [asPlayer(p)]; });
  const lineup = take(spec.lineup), bench = take(spec.bench);
  return { lineup, bench: [...bench, ...[...active.values()].filter(p => !used.has(p.id)).map(asPlayer)] };
}
/** Turn the lineup being edited into ids. Players typed in for one game only (not on the roster) cannot be saved and are counted in `skipped`. */
export function specFromPlayers(team: Team, lineup: readonly Player[], bench: readonly Player[]): { spec: LineupSpec; skipped: number } {
  const known = new Set(team.players.map(p => p.id));
  const ids = (list: readonly Player[]) => list.filter(p => known.has(p.id)).map(p => p.id);
  return { spec: { lineup: ids(lineup), bench: ids(bench) }, skipped: lineup.length + bench.length - ids(lineup).length - ids(bench).length };
}
/** v0.9.3 (F5): Inactive players are not shown in the lineup editor, but they keep their saved place for when they return (as cleanTeam does):
 *  each goes back into the list it was in, at its old position (or at the end when the list is now shorter). */
export function keepInactive(team: Pick<Team, 'players'>, before: LineupSpec | undefined, edited: LineupSpec): LineupSpec {
  if (!before) return edited;
  const inactive = new Set(team.players.filter(p => !p.active).map(p => p.id));
  const restore = (old: string[], now: string[]) => { const out = now.filter(id => !inactive.has(id)); old.forEach((id, i) => { if (inactive.has(id) && !out.includes(id)) out.splice(Math.min(i, out.length), 0, id); }); return out; };
  return { lineup: restore(before.lineup, edited.lineup), bench: restore(before.bench, edited.bench) };
}
export const withDefaultLineup = (team: Team, spec: LineupSpec, now: string): Team => ({ ...team, defaultLineup: pruneSpec(spec, team), updatedAt: now });
/** v0.9.4 (B-105): the saved lineup a Setup "Save as default lineup" / "Save as preset" replaces (the default, or the preset with the same name
 *  ignoring case), so the save can keep Inactive players' places the same way the Teams editor does (keepInactive). */
export function lineupBeingReplaced(team: Pick<Team, 'defaultLineup' | 'presets'>, kind: 'default' | 'preset', presetName = ''): LineupSpec | undefined {
  if (kind === 'default') return team.defaultLineup;
  const key = presetName.trim().toLowerCase();
  return team.presets?.find(x => x.name.trim().toLowerCase() === key);
}
/** A preset with the same name (ignoring case) is replaced in place and keeps its id; otherwise a new preset is added. */
export function withPreset(team: Team, name: string, spec: LineupSpec, newPresetId: string, now: string): Team {
  const trimmed = name.trim(), key = trimmed.toLowerCase(), presets = [...(team.presets ?? [])];
  const at = presets.findIndex(x => x.name.trim().toLowerCase() === key);
  const preset: LineupPreset = { id: at >= 0 ? presets[at].id : newPresetId, name: trimmed, ...pruneSpec(spec, team) };
  if (at >= 0) presets[at] = preset; else presets.push(preset);
  return { ...team, presets, updatedAt: now };
}
/** v0.9.5 (SK-10): insert or replace one prepared game, keeping its id. */
export function withScheduledPlan(team: Team, plan: ScheduledPlan, now: string): Team {
  const plans = [...(team.scheduledGames ?? [])];
  const at = plans.findIndex(p => p.id === plan.id);
  if (at >= 0) plans[at] = plan; else plans.push(plan);
  return { ...team, scheduledGames: plans, updatedAt: now };
}
/** Cancelling is a syncable tombstone, not a local deletion: the cloud row is soft-deleted and other devices follow. */
export function withScheduledPlanCancelled(team: Team, planId: string, now: string): Team {
  const plans = (team.scheduledGames ?? []).map(p => p.id === planId ? { ...p, deletedAt: p.deletedAt ?? now } : p);
  return { ...team, scheduledGames: plans, updatedAt: now };
}
/** v1.2.2 (#97, D-68): the changes in a team draft other than its scheduled games, in plain words. Save scheduled game and
 *  Cancel game save the whole draft; this names what else is saved with them. Empty when there is nothing else. */
export function draftChanges(baseline: Team | null, draft: Team): string[] {
  const label = (p: RosterPlayer) => p.name.trim() || 'Unnamed player';
  if (!baseline) return [`The new team ${draft.name.trim() || 'Unnamed team'}, its roster and lineups`];
  const out: string[] = [];
  if (baseline.name.trim() !== draft.name.trim()) out.push(`Team name: ${baseline.name.trim()} → ${draft.name.trim()}`);
  if ((baseline.teamType ?? null) !== (draft.teamType ?? null)) out.push('Team type');
  if ((baseline.roeDefault ?? null) !== (draft.roeDefault ?? null)) out.push('ROE default');
  const before = new Map(baseline.players.map(p => [p.id, p])), after = new Map(draft.players.map(p => [p.id, p]));
  const facts = (p: RosterPlayer) => JSON.stringify([p.name.trim(), p.number.trim(), p.category ?? null, rosterStatusOf(p)]);
  const added = draft.players.filter(p => !before.has(p.id)), removed = baseline.players.filter(p => !after.has(p.id));
  const changed = baseline.players.filter(p => after.has(p.id) && facts(p) !== facts(after.get(p.id)!));
  out.push(...added.map(p => `Added ${label(p)}`), ...removed.map(p => `Removed ${label(p)}`), ...changed.map(p => `Changed ${label(after.get(p.id)!)}`));
  const common = (list: RosterPlayer[], other: Map<string, RosterPlayer>) => list.filter(p => other.has(p.id)).map(p => p.id).join('|');
  if (!added.length && !removed.length && !changed.length && common(baseline.players, after) !== common(draft.players, before)) out.push('Roster order');
  if (JSON.stringify(baseline.defaultLineup ?? null) !== JSON.stringify(draft.defaultLineup ?? null)) out.push('Default lineup');
  const was = new Map((baseline.presets ?? []).map(x => [x.id, x])), now = new Map((draft.presets ?? []).map(x => [x.id, x]));
  for (const x of draft.presets ?? []) if (!was.has(x.id)) out.push(`Added lineup “${x.name.trim()}”`);
  for (const x of baseline.presets ?? []) if (!now.has(x.id)) out.push(`Removed lineup “${x.name.trim()}”`);
  for (const x of draft.presets ?? []) { const old = was.get(x.id); if (old && JSON.stringify([old.name.trim(), old.lineup, old.bench]) !== JSON.stringify([x.name.trim(), x.lineup, x.bench])) out.push(`Changed lineup “${x.name.trim()}”`); }
  return out;
}
/** Prepared games to show: cancelled and started-pending records stay out of the Upcoming list. With `today` (YYYY-MM-DD, the
 *  device's calendar day), scheduled games whose date has passed list after today's and future ones (D-95 (2), D-102): they stay
 *  startable and are never removed automatically. */
export const upcomingPlans = (team: Pick<Team, 'scheduledGames'>, today?: string): ScheduledPlan[] =>
  (team.scheduledGames ?? []).filter(p => !p.deletedAt && p.status === 'scheduled')
    .sort((a, b) => Number(isPastPlan(a, today)) - Number(isPastPlan(b, today))
      || a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.opponent.localeCompare(b.opponent) || a.id.localeCompare(b.id));
/** A scheduled game whose date is before `today` (and was not started): shown as "Not started · <date>". */
export const isPastPlan = (plan: Pick<ScheduledPlan, 'date'>, today?: string): boolean => !!today && plan.date < today;
export function withoutPreset(team: Team, presetId: string, now: string): Team {
  const { presets, ...rest } = team, left = (presets ?? []).filter(x => x.id !== presetId);
  return { ...rest, ...(left.length ? { presets: left } : {}), updatedAt: now };
}
/** Active players, in roster order, as game Players. Ids are preserved (identity across games). */
export function activePlayers(team: Team): Player[] {
  return team.players.filter(p => p.active).map(p => ({ id: p.id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}) }));
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isoTime = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
function readPlayer(raw: unknown): RosterPlayer | null {
  if (!isObject(raw)) return null;
  const { id, name, number, category, active, rosterStatus, importedPlayerIds } = raw;
  // Ignore unusable alias metadata so a malformed entry cannot hide the entire saved team.
  const aliases = Array.isArray(importedPlayerIds)
    ? importedPlayerIds.filter((value): value is string => typeof value === 'string' && !!value.trim() && value.length <= 100)
    : [];
  if (typeof id !== 'string' || !id || id.length > 100 || typeof name !== 'string' || typeof number !== 'string') return null;
  if (category !== undefined && category !== 'M' && category !== 'F') return null;
  if (typeof active !== 'boolean') return null;
  if (rosterStatus !== undefined && !ROSTER_STATUSES.includes(rosterStatus as RosterStatus)) return null;
  // `active` always follows an explicit status, so an edited or imported file cannot hold two answers.
  return { ...(aliases.length ? { importedPlayerIds: aliases } : {}), id, name, number, ...(category ? { category } : {}), active: rosterStatus ? rosterStatus !== 'inactive' : active, ...(rosterStatus ? { rosterStatus: rosterStatus as RosterStatus } : {}) };
}
/** Strict structural check used for imported files and for records read back from storage. */
export function readTeam(raw: unknown): Team | null {
  if (!isObject(raw)) return null;
  const { teamId, name, players, createdAt, updatedAt, teamType, roeDefault } = raw;
  if (typeof teamId !== 'string' || !teamId || teamId.length > 100 || typeof name !== 'string' || !isoTime(createdAt) || !isoTime(updatedAt) || !Array.isArray(players)) return null;
  const read = players.map(readPlayer);
  if (read.some(p => p === null)) return null;
  if (teamType !== undefined && !TEAM_TYPES.includes(teamType as TeamType)) return null;
  if (roeDefault !== undefined && typeof roeDefault !== 'boolean') return null;
  const team: Team = { ...(typeof roeDefault === 'boolean' ? { roeDefault } : {}), teamId, name, players: read as RosterPlayer[], createdAt, updatedAt, ...(teamType ? { teamType: teamType as TeamType } : {}) };
  // Saved lineups (Task 2) are optional. A malformed one invalidates the team; ids of players no longer on the roster are simply dropped.
  if (raw.defaultLineup !== undefined) { const spec = readSpec(raw.defaultLineup); if (!spec) return null; team.defaultLineup = pruneSpec(spec, team); }
  if (raw.presets !== undefined) {
    if (!Array.isArray(raw.presets)) return null;
    const presets: LineupPreset[] = [];
    for (const item of raw.presets) {
      const spec = isObject(item) ? readSpec(item) : null;
      if (!isObject(item) || !spec || typeof item.id !== 'string' || typeof item.name !== 'string') return null;
      presets.push({ id: item.id, name: item.name, ...pruneSpec(spec, team) });
    }
    if (presets.length) team.presets = presets;
  }
  if (raw.scheduledGames !== undefined) {
    if (!Array.isArray(raw.scheduledGames) || raw.scheduledGames.length > MAX_SCHEDULED) return null;
    const plans: ScheduledPlan[] = [];
    for (const item of raw.scheduledGames) {
      const plan = readScheduledPlan(item);
      if (!plan) return null;
      plans.push(plan);
    }
    if (plans.length) team.scheduledGames = plans;
  }
  return teamProblems(team).length ? null : team;
}
function readSpec(raw: unknown): LineupSpec | null {
  if (!isObject(raw)) return null;
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_PLAYERS && v.every(x => typeof x === 'string');
  return strings(raw.lineup) && strings(raw.bench) ? { lineup: raw.lineup, bench: raw.bench } : null;
}
const isPlanId = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '' && v.length <= 100;
const isPlanIds = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_PLAYERS && v.every(isPlanId);
function readScheduledPlan(raw: unknown): ScheduledPlan | null {
  if (!isObject(raw)) return null;
  const { id, opponent, date, time, side, profileId, profileVersion, lineup, bench, notAttending, status, startedGameId, deletedAt, pendingStartGameId } = raw;
  if (!isPlanId(id) || typeof opponent !== 'string' || !opponent.trim() || opponent.length > MAX_NAME) return null;
  if (typeof date !== 'string' || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date)) return null;
  if (typeof time !== 'string' || (time !== '' && !/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time))) return null;
  if (side !== 'away' && side !== 'home') return null;
  if (!isPlanId(profileId) || typeof profileVersion !== 'number' || !Number.isSafeInteger(profileVersion) || profileVersion < 1 || profileVersion > 100000) return null;
  if (!isPlanIds(lineup) || !isPlanIds(bench) || !isPlanIds(notAttending)) return null;
  if (status !== 'scheduled' && status !== 'started') return null;
  if (status === 'started' && !isPlanId(startedGameId)) return null;
  if (status === 'scheduled' && startedGameId !== undefined) return null;
  if (deletedAt !== undefined && !isoTime(deletedAt)) return null;
  if (pendingStartGameId !== undefined && !isPlanId(pendingStartGameId)) return null;
  return { id, opponent: opponent.trim(), date, time, side, profileId, profileVersion: profileVersion as number,
    lineup: [...lineup], bench: [...bench], notAttending: [...notAttending], status,
    ...(status === 'started' ? { startedGameId: startedGameId as string } : {}),
    ...(deletedAt !== undefined ? { deletedAt } : {}),
    ...(pendingStartGameId !== undefined ? { pendingStartGameId } : {}) };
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
