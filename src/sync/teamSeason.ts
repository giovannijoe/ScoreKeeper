// v1.3.2 WP-4 (#68, D-79, D-87): which games a cloud team's season counts. A pure read of the game index (src/sync/gameIndex.ts):
// no store, no network, no stored totals. Every device signed in to the team counts the same games after a sync, whatever team names
// its own games carry, because only the team's cloud record (by team ID) is read. Statistics stay derived from the counted games' plays.
import type { GameIndex, GameIndexEntry } from './gameIndex.ts';

/** The date each game was played (YYYY-MM-DD): this device's copy, or the cloud row when the copy is not here. Null when unknown. */
export type DateOf = (gameId: string) => string | null;
export interface TeamSeasonGames {
  /** D-79, D-105: every Final, not discarded game of the team's cloud record in that year, whatever this device holds. */
  counted: string[];
  /** The counted games whose accepted log is not this device's copy (none here, removed here, behind, unproven or with unsent plays):
   *  the engine fetches these into its sync cache each sync, and `engine.seasonStates` replays them, also offline. */
  fetch: { gameId: string; version: number }[];
}

/** A listed game of the team: a cloud row (`acceptedVersion` is set) of this team. */
const listedFor = (entry: GameIndexEntry, teamId: string): boolean => entry.teamId === teamId && entry.acceptedVersion !== null;
/** D-79: a game counts when the team's row is Final and not discarded. A reopened game (D-104) is live again until Final. */
export const countsForSeason = (entry: GameIndexEntry): boolean => entry.lifecycle === 'final' && entry.acceptedVersion !== null;
/** This device's copy holds exactly the plays the team accepted, with none unsent: the season can use it as it is. */
export const acceptedHere = (entry: GameIndexEntry): boolean =>
  entry.acceptedVersion !== null && entry.localPlays === entry.acceptedVersion && entry.unsent === 0;

/** D-87 (1), D-105: the season of one cloud team for one calendar year. */
export function teamSeasonGames(index: GameIndex | null | undefined, teamId: string, year: string, dateOf: DateOf): TeamSeasonGames {
  const out: TeamSeasonGames = { counted: [], fetch: [] };
  for (const entry of index?.values() ?? []) {
    if (!listedFor(entry, teamId) || !countsForSeason(entry) || dateOf(entry.gameId)?.slice(0, 4) !== year) continue;
    out.counted.push(entry.gameId);
    if (!acceptedHere(entry)) out.fetch.push({ gameId: entry.gameId, version: entry.acceptedVersion! });
  }
  out.counted.sort();
  out.fetch.sort((x, y) => x.gameId.localeCompare(y.gameId));
  return out;
}
/** D-105: the counted games the season view may read here. A game this device holds exactly as accepted uses its own copy; any other
 *  counted game needs the accepted copy from the sync cache (`held`). This device's copy of such a game (another history of the same
 *  length, a behind copy, or one with unsent plays) never stands in for the team's accepted log, so it is left out until the
 *  accepted copy is cached (#68 review). */
export function seasonGameIds(season: TeamSeasonGames, held: { has(gameId: string): boolean }): string[] {
  const fetch = new Set(season.fetch.map(f => f.gameId));
  return season.counted.filter(id => !fetch.has(id) || held.has(id));
}
/** D-105: every counted game of every team in the index that this device must fetch (all years). */
export function seasonFetches(index: GameIndex | null | undefined): { gameId: string; version: number }[] {
  const out: { gameId: string; version: number }[] = [];
  for (const entry of index?.values() ?? []) if (countsForSeason(entry) && !acceptedHere(entry)) out.push({ gameId: entry.gameId, version: entry.acceptedVersion! });
  return out.sort((x, y) => x.gameId.localeCompare(y.gameId));
}

/** The calendar years of a cloud team's record, newest first (any listed game, live or Final). */
export function teamSeasonYears(index: GameIndex | null | undefined, teamId: string, dateOf: DateOf): string[] {
  const years = new Set<string>();
  for (const entry of index?.values() ?? []) {
    const year = listedFor(entry, teamId) && entry.lifecycle !== 'discarded' ? dateOf(entry.gameId)?.slice(0, 4) : undefined;
    if (year) years.add(year);
  }
  return [...years].sort((a, b) => b.localeCompare(a));
}

/** One entry of the Stats "Team and season" picker. A cloud team's season (by team ID and year) has season statistics; a group of
 *  games that belong to no cloud team (by team name and year, the way this device groups them) lists its games only (D-87 (2)). */
export type StatsChoice =
  | { kind: 'cloud'; key: string; teamId: string; teamName: string; year: string; season: TeamSeasonGames; gameIds: string[] }
  | { kind: 'device'; key: string; teamName: string; year: string; gameIds: string[] };
export interface StatsGame { gameId: string; teamName: string; date: string }
export interface StatsChoicesInput {
  /** The games on this device (library copies and the open game). */
  games: readonly StatsGame[];
  index: GameIndex | null | undefined;
  /** This account's cloud teams (none signed out). */
  cloudTeams: readonly { teamId: string; name: string }[];
  /** The cloud team a game on this device belongs to (its team binding or the index), or null for a device-only or guest game. */
  cloudTeamOf: (gameId: string) => string | null;
  dateOf: DateOf;
}
const norm = (s: string) => s.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
/** D-87: cloud seasons first (newest year, then team name), then this device's other games by name and year (newest game first). */
export function statsChoices(input: StatsChoicesInput): StatsChoice[] {
  const names = new Map(input.cloudTeams.map(t => [t.teamId, t.name.trim()]));
  const byTeam = new Map<string, StatsGame[]>(), device = new Map<string, { teamName: string; year: string; games: StatsGame[] }>();
  const newestFirst = [...input.games].sort((a, b) => b.date.localeCompare(a.date) || a.gameId.localeCompare(b.gameId));
  for (const g of newestFirst) {
    const teamId = input.cloudTeamOf(g.gameId);
    if (teamId) {
      if (!names.has(teamId)) names.set(teamId, g.teamName.trim());
      byTeam.set(teamId, [...byTeam.get(teamId) ?? [], g]);
      continue;
    }
    const key = `${norm(g.teamName)}|${g.date.slice(0, 4)}`, group = device.get(key);
    if (group) group.games.push(g); else device.set(key, { teamName: g.teamName.trim(), year: g.date.slice(0, 4), games: [g] });
  }
  const cloud: StatsChoice[] = [];
  for (const [teamId, teamName] of names) {
    const here = byTeam.get(teamId) ?? [];
    const years = new Set([...teamSeasonYears(input.index, teamId, input.dateOf), ...here.map(g => g.date.slice(0, 4))]);
    for (const year of years) cloud.push({ kind: 'cloud', key: `team:${teamId}|${year}`, teamId, teamName, year,
      season: teamSeasonGames(input.index, teamId, year, input.dateOf), gameIds: here.filter(g => g.date.startsWith(year)).map(g => g.gameId) });
  }
  cloud.sort((a, b) => b.year.localeCompare(a.year) || a.teamName.localeCompare(b.teamName) || a.key.localeCompare(b.key));
  return [...cloud, ...[...device].map(([key, g]): StatsChoice => ({ kind: 'device', key: `device:${key}`, teamName: g.teamName, year: g.year,
    gameIds: g.games.map(x => x.gameId) }))];
}
