// v0.8.0 game library and season statistics. Pure data rules (no storage, no UI).
// Each saved game is the same schema-4 backup JSON the app already writes; the library adds a small summary beside it so the list
// can be shown without replaying every game. Season figures are always recomputed from the replayed games, never stored.
import { csvCell, officialProjection } from './export.ts';
import { courtesyAllowed } from './courtesy.ts';
import { seasonStatsLabel } from './statLabels.ts';
import { rates, zeroStats } from './engine.ts';
import type { RateValue } from './engine.ts';
import { STAT_FIELDS } from './export.ts';
import type { GameState, Player, PlayerStats, RuleCategory, Side } from './types.ts';
import type { RosterPlayer, Team } from './teams.ts';

export const LIBRARY_KIND = 'diamond-ledger-library-1';
/** Library records share the 'snapshots' store with the active slot ('active'); their keys never collide with it. */
export const libraryKey = (gameId: string): string => `game:${gameId}`;
export type GameResult = 'W' | 'L' | 'T' | 'live';
export interface LibrarySummary {
  gameId: string; teamName: string; opponent: string; date: string; side: Side;
  status: 'active' | 'complete'; us: number; them: number; result: GameResult; detail: string; statLabel: 'strict' | 'custom';
}
export interface LibraryRecord extends LibrarySummary {
  kind: typeof LIBRARY_KIND; savedAt: string; json: string;
  /** The saved device team selected at Start, outside the frozen game backup. */
  deviceTeamId?: string;
}

/** The official score when the game was ended by a call (a reverted score counts as called); otherwise the score on the board. */
export function finalScore(state: GameState): { us: number; them: number } {
  const ended = state.view.control.ended;
  return ended ? { us: ended.official.us, them: ended.official.opponent } : { us: state.view.score.us, them: state.view.score.opponent };
}
export function summarize(state: GameState): LibrarySummary {
  const c = state.config, v = state.view, { us, them } = finalScore(state), done = v.status === 'complete';
  return {
    gameId: c.id, teamName: c.teamName, opponent: c.opponent, date: c.date, side: c.side, status: v.status, us, them,
    result: !done ? 'live' : us > them ? 'W' : us < them ? 'L' : 'T',
    detail: done ? (v.completionReason ?? 'Final') : `In progress · ${v.half === 'top' ? 'top' : 'bottom'} ${v.inning}`,
    statLabel: c.stat.label,
  };
}
export function libraryRecord(state: GameState, json: string, savedAt: string, deviceTeamId?: string): LibraryRecord {
  return { kind: LIBRARY_KIND, ...summarize(state), savedAt, json, ...(deviceTeamId ? { deviceTeamId } : {}) };
}
const isText = (x: unknown): x is string => typeof x === 'string';
const isCount = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
/** Anything that is not a well-formed library record (including the 'active' slot record) reads as null and is skipped. */
export function readLibraryRecord(raw: unknown): LibraryRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind !== LIBRARY_KIND || ![r.gameId, r.teamName, r.opponent, r.date, r.detail, r.savedAt, r.json].every(isText)) return null;
  if (!isCount(r.us) || !isCount(r.them) || (r.side !== 'home' && r.side !== 'away') || (r.status !== 'active' && r.status !== 'complete')) return null;
  if (!['W', 'L', 'T', 'live'].includes(r.result as string) || (r.statLabel !== 'strict' && r.statLabel !== 'custom')) return null;
  if (r.deviceTeamId !== undefined && (!isText(r.deviceTeamId) || !r.deviceTeamId)) {
    const { deviceTeamId: _invalid, ...legacy } = r;
    return legacy as unknown as LibraryRecord;
  }
  return r as unknown as LibraryRecord;
}

/** A game the Stats views can use: its replayed state and whether it is the game in the active slot. */
export interface LibraryGame { summary: LibrarySummary; state: GameState; current: boolean; savedAt: string; roster?: { teamId: string; players: ReadonlyMap<string, Player & Pick<RosterPlayer, 'rosterStatus'>> } }
/** D-99: the optional time of the scheduled game a game was started from ('' or undefined when it has none). */
export type TimeOf = (gameId: string) => string | undefined;
const NO_TIME: TimeOf = () => undefined;
/** D-99: each game's time, from the scheduled games it was started from (`startedGameId`, or `pendingStartGameId` until linked). */
export function scheduledTimes(teams: readonly Pick<Team, 'scheduledGames'>[]): TimeOf {
  const times = new Map<string, string>();
  for (const team of teams) for (const plan of team.scheduledGames ?? []) {
    if (plan.deletedAt || !plan.time) continue;
    for (const id of [plan.startedGameId, plan.pendingStartGameId]) if (id && !times.has(id)) times.set(id, plan.time);
  }
  return gameId => times.get(gameId);
}
type Ordered = LibraryGame | Pick<LibrarySummary, 'gameId' | 'date'>;
const orderFields = (g: Ordered): Pick<LibrarySummary, 'gameId' | 'date'> => 'summary' in g ? g.summary : g;
/** D-98, D-99: newest date played first. On one date, the optional scheduled-game time breaks the tie (later first), a game without
 *  a time comes after the timed games, and the game ID orders what still ties. No recorded timestamp (play, save, upload or import
 *  time) is ever read, so every device orders the same games the same way. */
export function orderGames<T extends Ordered>(games: readonly T[], timeOf: TimeOf = NO_TIME): T[] {
  return [...games].sort((x, y) => {
    const a = orderFields(x), b = orderFields(y);
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    const ta = timeOf(a.gameId) || '', tb = timeOf(b.gameId) || '';
    if (ta !== tb) return !ta ? 1 : !tb ? -1 : tb.localeCompare(ta);
    return a.gameId.localeCompare(b.gameId);
  });
}

const norm = (s: string) => s.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
/** One group of games in one calendar year (from the game date). A cloud team's season is keyed by its team ID (`SeasonScope`).
 *  `seasons` and `seasonKey` group this device's games by team name and year; Stats → Games uses them for games that belong to no
 *  cloud team. Since D-87 no season statistics are computed for those groups. */
export interface Season { key: string; teamName: string; year: string; games: number }
export const seasonKey = (teamName: string, date: string): string => `${norm(teamName)}|${date.slice(0, 4)}`;
export function seasons(games: readonly LibraryGame[]): Season[] {
  const map = new Map<string, Season>();
  for (const g of orderGames(games)) {
    const key = seasonKey(g.summary.teamName, g.summary.date), found = map.get(key);
    if (found) found.games++; else map.set(key, { key, teamName: g.summary.teamName.trim(), year: g.summary.date.slice(0, 4), games: 1 });
  }
  return [...map.values()];
}

export interface SeasonFilter { search: string; minPA: number; women: boolean; lastN: number | null; excludeCallUps?: boolean }
export const NO_FILTER: SeasonFilter = { search: '', minPA: 0, women: false, lastN: null };
export interface SeasonLine {
  key: string; name: string; number: string; category?: RuleCategory; games: number; stats: PlayerStats; pending: boolean; callUp?: boolean;
  AVG: RateValue; OBP: RateValue; SLG: RateValue; OPS: RateValue; HR: number;
  /** v0.9.4 (B-103): times this person ran as a courtesy runner (CR), across the season. */
  CR: number;
}
export interface SeasonKpis { games: number; finished: number; wins: number; losses: number; ties: number; live: number; runsFor: number; runsAgainst: number; runsPerGame: number | null; teamAVG: RateValue; teamOBP: RateValue; teamOPS: RateValue }
/** D-87: the games one cloud team's season counts, by team ID and calendar year (`teamSeasonGames` in src/sync/teamSeason.ts). */
export interface SeasonScope { teamId: string; teamName: string; year: string; gameIds: Iterable<string>; timeOf?: TimeOf }
export interface SeasonView {
  season: Season; scope: SeasonScope; games: LibraryGame[];
  /** The games filter applied (Last 5 games), which the season CSV states (#132). Null for every game of the season. */
  lastN: number | null; kpis: SeasonKpis; label: 'strict' | 'custom' | 'mixed'; pendingGames: number;
  players: SeasonLine[]; allPlayers: number; hasCoed: boolean;
  /** v0.9.4 (B-103): any game in the view allows courtesy runners. The CR column and leader measure show only then. */
  hasCourtesy: boolean;
}

/** Pending credit that counts toward the official figures (a reverted game ignores pending entries after its cut-off inning). */
export function pendingFor(state: GameState) {
  const ended = state.view.control.ended;
  return ended?.treatment === 'revert' ? state.view.pending.filter(p => p.inning <= ended.officialCutoff) : state.view.pending;
}

/** Legacy identity for games without a verified roster match. Hand-entered Setup rows can reuse player IDs. */
export const personKey = (name: string, number: string): string => `${norm(name)}#${number.trim()}`;

/** A confirmed imported ID resolves to the same identity as the saved roster ID. The game still supplies its original scoring data. */
export function seasonPlayer(game: LibraryGame | undefined, player: Player) {
  const roster = game?.roster, current = roster?.players.get(player.id);
  return current && roster
    ? { key: JSON.stringify([roster.teamId, current.id]), name: current.name, number: current.number, callUp: current.rosterStatus === 'call_up' }
    : { key: personKey(player.name, player.number), name: player.name, number: player.number };
}

/** D-87: season statistics for exactly the games in `scope` (a cloud team's counted games), in D-99 order. Null when none is here. */
export function seasonView(all: readonly LibraryGame[], scope: SeasonScope, filter: SeasonFilter = NO_FILTER): SeasonView | null {
  const ids = new Set(scope.gameIds);
  let games = orderGames(all.filter(g => ids.has(g.summary.gameId)), scope.timeOf);
  if (!games.length) return null;
  const season: Season = { key: `${scope.teamId}|${scope.year}`, teamName: scope.teamName.trim(), year: scope.year, games: games.length };
  if (filter.lastN !== null) games = games.slice(0, filter.lastN);
  const lines = new Map<string, SeasonLine>();
  const kpis: SeasonKpis = { games: games.length, finished: 0, wins: 0, losses: 0, ties: 0, live: 0, runsFor: 0, runsAgainst: 0, runsPerGame: null, teamAVG: 0, teamOBP: 0, teamOPS: 0 };
  const team = zeroStats(); let pendingGames = 0, hasCoed = false, hasCourtesy = false;
  // Oldest first, so each player's name, number and M/F come from their most recent game.
  for (const g of [...games].reverse()) {
    const s = g.summary, { stats } = officialProjection(g.state), pending = pendingFor(g.state);
    if (s.result === 'W') kpis.wins++; else if (s.result === 'L') kpis.losses++; else if (s.result === 'T') kpis.ties++; else kpis.live++;
    // Runs, like the record, come from finished games only: a game in progress would make Runs / G move with every play.
    if (s.result !== 'live') { kpis.finished++; kpis.runsFor += s.us; kpis.runsAgainst += s.them; }
    if (pending.length) pendingGames++;
    if (g.state.config.league.gameplay.coed.enabled) hasCoed = true;
    // v0.9.4 (B-103): like runs, a reverted game counts only the courtesy runs up to its official cut-off inning.
    const ended = g.state.view.control.ended, cr = courtesyAllowed(g.state.config);
    const uses = cr ? (g.state.view.courtesy ?? []).filter(u => ended?.treatment !== 'revert' || u.inning <= ended.officialCutoff) : [];
    if (cr) hasCourtesy = true;
    const played = new Set<string>();
    for (const p of g.state.config.roster) {
      const st = stats[p.id]; if (!st) continue;
      for (const f of STAT_FIELDS) team[f] += st[f];
      const ran = uses.filter(u => u.byPlayerId === p.id).length;
      // v0.9.3 (SK-11): a run alone (no plate appearance) still puts a player in the season line. v0.9.4 (B-103): so does a courtesy run.
      if (st.PA === 0 && st.R === 0 && !ran && !pending.some(x => x.playerId === p.id)) continue;
      const { key: k, name, number, callUp } = seasonPlayer(g, p), line = lines.get(k) ?? { key: k, name: '', number: '', games: 0, stats: zeroStats(), pending: false, AVG: 0, OBP: 0, SLG: 0, OPS: 0, HR: 0, CR: 0 };
      line.CR += ran;
      if (callUp) line.callUp = true;
      line.name = name; line.number = number; if (p.category) line.category = p.category; else delete line.category;
      // Two confirmed scorebook IDs can describe one person in the same game.
      if ((!g.roster?.players.has(p.id) || !played.has(k)) && (st.PA > 0 || st.R > 0 || pending.some(x => x.playerId === p.id))) {
        played.add(k);
        line.games++;
      }
      for (const f of STAT_FIELDS) line.stats[f] += st[f];
      if (pending.some(x => x.playerId === p.id)) line.pending = true;
      lines.set(k, line);
    }
  }
  for (const line of lines.values()) { const r = rates(line.stats); line.AVG = r.AVG; line.OBP = r.OBP; line.SLG = r.SLG; line.OPS = r.OPS; line.HR = line.stats.HR_F + line.stats.HR_I; }
  const tr = rates(team);
  kpis.teamAVG = tr.AVG; kpis.teamOBP = tr.OBP; kpis.teamOPS = tr.OPS;
  kpis.runsPerGame = kpis.finished ? kpis.runsFor / kpis.finished : null;
  const labels = new Set(games.map(g => g.summary.statLabel));
  const q = norm(filter.search);
  const players = [...lines.values()]
    .filter(l => !q || norm(l.name).includes(q) || l.number.trim() === q)
    .filter(l => l.stats.PA >= filter.minPA)
    .filter(l => !filter.women || l.category === 'F')
    .filter(l => !filter.excludeCallUps || !l.callUp)
    .sort((a, b) => a.name.localeCompare(b.name) || a.number.localeCompare(b.number));
  return { season, scope, games, lastN: filter.lastN, kpis, label: labels.size > 1 ? 'mixed' : labels.has('custom') ? 'custom' : 'strict', pendingGames, players, allPlayers: lines.size, hasCoed, hasCourtesy };
}

/** Reuse official season aggregation for each opponent within the selected game window. */
export function opponentViews(view: Pick<SeasonView, 'scope' | 'games'>): { key: string; opponent: string; view: SeasonView }[] {
  const groups = new Map<string, LibraryGame[]>();
  for (const game of orderGames(view.games, view.scope.timeOf)) {
    const key = norm(game.summary.opponent), group = groups.get(key);
    if (group) group.push(game); else groups.set(key, [game]);
  }
  return [...groups].map(([key, games]) => ({
    key,
    opponent: games[0].summary.opponent.trim() || 'Unknown opponent',
    view: seasonView(games, { ...view.scope, gameIds: games.map(g => g.summary.gameId) })!,
  })).sort((a, b) => a.opponent.localeCompare(b.opponent, 'en', { sensitivity: 'base' }));
}

export type LeaderMetric = 'OBP' | 'OPS' | 'AVG' | 'H' | 'R' | 'RBI' | 'HR' | 'CR';
export const LEADER_METRICS: readonly LeaderMetric[] = ['OBP', 'OPS', 'AVG', 'H', 'R', 'RBI', 'HR', 'CR'];
/** v0.9.4 (B-103): CR is offered only for a season in which courtesy runners are allowed. */
export const leaderMetrics = (view: Pick<SeasonView, 'hasCourtesy'>): readonly LeaderMetric[] => view.hasCourtesy ? LEADER_METRICS : LEADER_METRICS.filter(m => m !== 'CR');
export const leaderValue = (l: SeasonLine, m: LeaderMetric): number => m === 'AVG' || m === 'OBP' || m === 'OPS' ? (l[m] ?? 0) : m === 'HR' ? l.HR : m === 'CR' ? l.CR : l.stats[m];
/** Top players for one measure. Rates need at least one at-bat (AVG) or one plate appearance (OBP/OPS); counts need at least one. Ties keep name order. */
export function leaders(lines: readonly SeasonLine[], metric: LeaderMetric, n = 5): { line: SeasonLine; value: number }[] {
  const eligible = lines.filter(l => metric === 'AVG' ? l.stats.AB > 0 : metric === 'OBP' || metric === 'OPS' ? l.stats.AB + l.stats.BB + l.stats.SF > 0 : leaderValue(l, metric) > 0);
  return eligible.map(line => ({ line, value: leaderValue(line, metric) })).sort((a, b) => b.value - a.value || a.line.name.localeCompare(b.line.name)).slice(0, n);
}
export const formatLeader = (value: number, metric: LeaderMetric): string => metric === 'AVG' || metric === 'OBP' || metric === 'OPS' ? formatRate(value) : String(value);
/** Baseball style: .375, 1.000. */
export function formatRate(value: RateValue): string {
  if (value === null) return '…';
  const text = value.toFixed(3);
  return text.startsWith('0') ? text.slice(1) : text;
}

export type GamesFilter = 'all' | 'W' | 'L' | 'live';
/** v0.9.2 (SK-13): narrow the list without typing an exact spelling: one opponent (picked from the list), and/or games from and to a date (inclusive, YYYY-MM-DD). */
export interface GamesRange { opponent?: string; from?: string; to?: string }
export function filterGames(games: readonly LibraryGame[], search: string, filter: GamesFilter, range: GamesRange = {}, timeOf?: TimeOf): LibraryGame[] {
  const q = norm(search), opponent = range.opponent ? norm(range.opponent) : '';
  return orderGames(games, timeOf).filter(g => (filter === 'all' || g.summary.result === filter)
    && (!q || norm(g.summary.opponent).includes(q) || norm(g.summary.teamName).includes(q) || g.summary.date.includes(q))
    && (!opponent || norm(g.summary.opponent) === opponent)
    && (!range.from || g.summary.date >= range.from) && (!range.to || g.summary.date <= range.to));
}
/** Every opponent that appears in the games, once each (spelling and capitalization differences count as the same opponent), A to Z. */
export function opponentsOf(games: readonly LibraryGame[]): string[] {
  const seen = new Map<string, string>();
  for (const g of orderGames(games)) { const key = norm(g.summary.opponent); if (key && !seen.has(key)) seen.set(key, g.summary.opponent.trim()); }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
}
/** True when `next` continues `previous`: the same events in the same order, possibly followed by more (the event log is append-only;
 *  undo appends too). A backup that is not a continuation of the saved copy would replace plays the device has. */
export function isContinuation(previous: readonly { id: string }[], next: readonly { id: string }[]): boolean {
  return next.length >= previous.length && previous.every((e, i) => next[i].id === e.id);
}
/** "vs Northside Owls" at home, "@ Northside Owls" away. */
export const matchup = (s: Pick<LibrarySummary, 'side' | 'opponent'>): string => `${s.side === 'home' ? 'vs' : '@'} ${s.opponent}`;

// ---- v0.8.1: one file for every saved game (back up and move the whole library) ----
export const LIBRARY_EXPORT_KIND = 'diamond-ledger-games-1';
export interface LibraryExportGame { gameId: string; savedAt: string; json: string }
/** Every library copy in one JSON file. Each game is the same backup JSON a single-game backup holds. */
export function libraryExportJson(records: readonly Pick<LibraryRecord, 'gameId' | 'savedAt' | 'json'>[], exportedAt: string): string {
  const games: LibraryExportGame[] = [...records].sort((a, b) => a.gameId.localeCompare(b.gameId)).map(r => ({ gameId: r.gameId, savedAt: r.savedAt, json: r.json }));
  return JSON.stringify({ kind: LIBRARY_EXPORT_KIND, exportedAt, games }, null, 2);
}
export interface ParsedLibraryGame { state: GameState; json: string; savedAt: string }
/** Reads an all-games file. Every game must replay; a single game's backup file is accepted too. Nothing is trusted that does not replay. */
export function parseLibraryImport(text: string, replay: (json: string) => { ok: true; state: GameState } | { ok: false; error: { message: string } }, now: string): { ok: true; games: ParsedLibraryGame[] } | { ok: false; error: string } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, error: 'This file is not a games backup: it is not valid JSON.' }; }
  const list: { json: string; savedAt: string }[] = [];
  if (raw && typeof raw === 'object' && (raw as { kind?: unknown }).kind === LIBRARY_EXPORT_KIND) {
    const games = (raw as { games?: unknown }).games;
    if (!Array.isArray(games)) return { ok: false, error: 'This games backup has no game list.' };
    for (const g of games) {
      if (!g || typeof g !== 'object' || typeof (g as LibraryExportGame).json !== 'string') return { ok: false, error: 'A game in this backup is unreadable. Nothing was imported.' };
      list.push({ json: (g as LibraryExportGame).json, savedAt: typeof (g as LibraryExportGame).savedAt === 'string' ? (g as LibraryExportGame).savedAt : now });
    }
  } else list.push({ json: text, savedAt: now });
  const out: ParsedLibraryGame[] = [];
  for (const [i, g] of list.entries()) {
    const r = replay(g.json);
    if (!r.ok) return { ok: false, error: list.length === 1 ? `This file is not a game or games backup: ${r.error.message}` : `Game ${i + 1} in this backup does not replay (${r.error.message}). Nothing was imported.` };
    out.push({ state: r.state, json: g.json, savedAt: g.savedAt });
  }
  if (new Set(out.map(g => g.state.config.id)).size !== out.length) return { ok: false, error: 'This backup lists the same game twice. Nothing was imported.' };
  return { ok: true, games: out };
}
export interface LibraryImportResult { added: number; updated: number; unchanged: number; kept: number; skippedActive: number;
  /** D-67: with `linkReadable`, the games of the file that now belong to the chosen team (newly linked or already in it). */ linked?: number }
/** What importing one game does to the library copy this device holds. 'kept': the device copy has plays the file does not, so it stays. */
export function importDecision(existing: readonly { id: string }[] | null, incoming: readonly { id: string }[]): 'add' | 'update' | 'unchanged' | 'kept' {
  if (!existing) return 'add';
  if (existing.length === incoming.length && isContinuation(existing, incoming)) return 'unchanged';
  return isContinuation(existing, incoming) ? 'update' : 'kept';
}

// ---- v0.8.1: the games the Stats views and exports use, and the season stats CSV ----
function rosterForStats(team: Team) {
  const players = new Map(team.players.map(player => [player.id, player]));
  const aliases = new Map<string, RosterPlayer | null>();
  for (const player of team.players) {
    for (const id of player.importedPlayerIds ?? []) {
      if (players.has(id)) continue; // An existing roster identity always wins.
      const previous = aliases.get(id);
      aliases.set(id, previous === undefined || previous === player ? player : null);
    }
  }
  for (const [id, player] of aliases) {
    if (player) players.set(id, player); // Conflicting claims keep their historical identity.
  }
  return { teamId: team.teamId, players };
}

/** Every saved game, replayed, plus the game in memory (always the newest copy of itself). Unreadable records are counted, never repaired. */
export function libraryGames(records: readonly Pick<LibraryRecord, 'gameId' | 'json' | 'savedAt' | 'deviceTeamId'>[] | null, current: GameState | null, replay: (json: string) => { ok: true; state: GameState } | { ok: false }, rosterSource?: { teams: readonly Team[]; gameTeamIds: ReadonlyMap<string, string> }): { games: LibraryGame[]; unreadable: number } {
  const rosters = new Map(rosterSource?.teams.map(team => [team.teamId, rosterForStats(team)]));
  const rosterFor = (id: string, deviceTeamId?: string) => {
    const teamId = rosterSource?.gameTeamIds.get(id) ?? deviceTeamId;
    return teamId ? rosters.get(teamId) : undefined;
  };
  const list: LibraryGame[] = []; let bad = 0;
  for (const r of records ?? []) {
    if (current && r.gameId === current.config.id) continue;
    const replayed = replay(r.json);
    if (replayed.ok) list.push({ summary: summarize(replayed.state), state: replayed.state, current: false, savedAt: r.savedAt, roster: rosterFor(replayed.state.config.id, r.gameId === replayed.state.config.id ? r.deviceTeamId : undefined) }); else bad++;
  }
  if (current) list.push({ summary: summarize(current), state: current, current: true, savedAt: '9999', roster: rosterFor(current.config.id, records?.find(r => r.gameId === current.config.id)?.deviceTeamId) });
  return { games: orderGames(list), unreadable: bad };
}
/** D-105: the team's accepted copy of a game (from the sync cache) stands in for this device's copy, or is added when this device has
 *  none, so every device counts and lists the same team record. A copy keeps the open game's `current` mark and its roster identity. */
export function withAcceptedCopies(games: readonly LibraryGame[], copies: ReadonlyMap<string, GameState>,
  rosterSource?: { teams: readonly Team[]; teamOf: (gameId: string) => string | null }): LibraryGame[] {
  if (!copies.size) return [...games];
  const rosters = new Map(rosterSource?.teams.map(team => [team.teamId, rosterForStats(team)]));
  const byId = new Map(games.map(g => [g.summary.gameId, g]));
  for (const [id, state] of copies) {
    if (state.config.id !== id) continue;
    const was = byId.get(id), teamId = rosterSource?.teamOf(id);
    byId.set(id, { summary: summarize(state), state, current: was?.current ?? false, savedAt: was?.savedAt ?? '', roster: was?.roster ?? (teamId ? rosters.get(teamId) : undefined) });
  }
  return orderGames([...byId.values()]);
}
/** Season batting as a spreadsheet: one row per season player, the team record above it. The first row states the team, the season
 *  year, the games filter ("All games" or "Last 5 games") and how many games the file covers (#132). */
export function seasonCsv(view: SeasonView): string {
  const k = view.kpis, rate = (v: RateValue) => formatRate(v);
  const rows: (string | number)[][] = [
    ['SEASON STATISTICS', view.season.teamName, view.season.year, view.lastN === null ? 'All games' : `Last ${view.lastN} games`, `${view.games.length} game${view.games.length === 1 ? '' : 's'}`],
    ['Games', k.games, 'Record', `${k.wins}-${k.losses}${k.ties ? `-${k.ties}` : ''}`, 'Statistics', seasonStatsLabel(view.label, true)],
    ...(view.pendingGames ? [['Incomplete', `${view.pendingGames} game${view.pendingGames === 1 ? '' : 's'} with pending credit (marked …)`]] : []),
    [],
    ['Player', '#', 'G', 'PA', 'AB', 'H', '2B', '3B', 'HR', 'R', 'RBI', 'BB', 'SF', 'OBP', 'OPS', 'SLG', 'AVG', ...(view.hasCourtesy ? ['CR'] : [])],
    ...view.players.map(l => [`${l.name}${l.pending ? ' …' : ''}`, l.number, l.games, l.stats.PA, l.stats.AB, l.stats.H, l.stats['2B'], l.stats['3B'], l.HR, l.stats.R, l.stats.RBI, l.stats.BB, l.stats.SF, rate(l.OBP), rate(l.OPS), rate(l.SLG), rate(l.AVG), ...(view.hasCourtesy ? [l.CR] : [])]),
  ];
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
