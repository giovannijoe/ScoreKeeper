// B-212 (v1.0.0 clutch hitting analytics): RISP and SR3B statistics derived from the Engine's plate appearance records.
// Pure domain module: no UI, storage or sync imports. Rules: docs/project/domain-rules.md, D-59.
// Dependency is one-way: clutch.ts imports season identity from library.ts; library.ts never imports clutch.ts.
import { rates, zeroStats } from './engine.ts';
import { personKey, seasonPlayer } from './library.ts';
import type { SeasonView } from './library.ts';
import type { GameState, PlateAppearanceRecord, Player, PlayerStats } from './types.ts';

/** null = undefined rate (zero denominator), shown as a dash. Pending is a separate row flag. */
export type ClutchRate = number | null;
export interface ClutchCounters {
  PA: number; AB: number; H: number; '2B': number; '3B': number; HR: number; TB: number; BB: number; SF: number; RBI: number; GIDP: number; // RISP
  opp3B: number; sr3b: number;
  /** An included RISP record holds unresolved credit fields. */
  pending: boolean;
}
export interface ClutchRates { AVG: ClutchRate; OBP: ClutchRate; SLG: ClutchRate; OPS: ClutchRate; SR3BPct: ClutchRate }

const RISP_FIELDS = ['PA', 'AB', 'H', '2B', '3B', 'HR', 'TB', 'BB', 'SF', 'RBI', 'GIDP'] as const;

export const zeroClutch = (): ClutchCounters => ({ PA: 0, AB: 0, H: 0, '2B': 0, '3B': 0, HR: 0, TB: 0, BB: 0, SF: 0, RBI: 0, GIDP: 0, opp3B: 0, sr3b: 0, pending: false });

/** A runner on second or third immediately before the plate appearance (any number of outs). */
export function isRisp(r: PlateAppearanceRecord): boolean { return Boolean(r.basesBefore[2] || r.basesBefore[3]); }

/** A play (not an absent-slot auto-out) with a runner on third and zero or one out before it. */
export function isThirdBaseOpportunity(r: PlateAppearanceRecord): boolean { return r.kind === 'play' && Boolean(r.basesBefore[3]) && r.outsBefore <= 1; }

/** No hit, the original third runner's run did not count, and the batter was out or reached on FC or ROE (Q-27). */
export function isSr3b(r: PlateAppearanceRecord): boolean {
  if (!isThirdBaseOpportunity(r)) return false;
  const third = r.basesBefore[3]!;
  return r.credit.H === 0 && !r.countedRunIds.includes(third.runnerId) && (r.batterOut || r.outcome === 'FC' || r.outcome === 'ROE');
}

export function addRecord(c: ClutchCounters, r: PlateAppearanceRecord): ClutchCounters {
  const next = { ...c };
  if (isRisp(r)) {
    const k = r.credit;
    next.PA += k.PA; next.AB += k.AB; next.H += k.H; next['2B'] += k['2B']; next['3B'] += k['3B']; next.HR += k.HR_F + k.HR_I;
    next.TB += k.TB; next.BB += k.BB; next.SF += k.SF; next.RBI += k.RBI; next.GIDP += k.GIDP;
    if (r.pending.length > 0) next.pending = true;
  }
  if (isThirdBaseOpportunity(r)) next.opp3B += 1;
  if (isSr3b(r)) next.sr3b += 1;
  return next;
}

export function addCounters(a: ClutchCounters, b: ClutchCounters): ClutchCounters {
  const next = { ...a, opp3B: a.opp3B + b.opp3B, sr3b: a.sr3b + b.sr3b, pending: a.pending || b.pending };
  for (const f of RISP_FIELDS) next[f] = a[f] + b[f];
  return next;
}

/** The records that count toward the official figures: a game ended with the revert treatment counts only innings up to its
 *  official cut-off (like officialProjection); any other game counts every record. A state without records has none. */
export function includedRecords(state: GameState): readonly PlateAppearanceRecord[] {
  const all = state.view.plateAppearances ?? [], ended = state.view.control.ended;
  return ended?.treatment === 'revert' ? all.filter(r => r.inning <= ended.officialCutoff) : all;
}

/** One game's counters by roster player id. Only players with at least one included record have an entry, so a missing entry
 *  (no plate appearance) stays distinct from zero counters (plate appearances, none with a runner in scoring position). */
export function gameClutch(state: GameState): Readonly<Record<string, ClutchCounters>> {
  const out: Record<string, ClutchCounters> = {};
  for (const r of includedRecords(state)) out[r.batterId] = addRecord(out[r.batterId] ?? zeroClutch(), r);
  return out;
}

/** Counters for any set of games (one season or a career) by Person_Key, the same person rule as seasonView. Counters are summed
 *  before any rate is computed, and addition is commutative, so the result does not depend on the order of the games. */
export function aggregateClutch(states: readonly GameState[], keyFor: (state: GameState, player: Player) => string = (_, p) => personKey(p.name, p.number)): Map<string, ClutchCounters> {
  const out = new Map<string, ClutchCounters>();
  for (const state of states) {
    const roster = new Map(state.config.roster.map(p => [p.id, p]));
    for (const [playerId, counters] of Object.entries(gameClutch(state))) {
      const p = roster.get(playerId); if (!p) continue;
      const k = keyFor(state, p);
      out.set(k, addCounters(out.get(k) ?? zeroClutch(), counters));
    }
  }
  return out;
}

/** Rates through the existing rates() (one OBP definition); null whenever a denominator is zero. */
export function clutchRates(c: ClutchCounters): ClutchRates {
  const stats: PlayerStats = { ...zeroStats(), PA: c.PA, AB: c.AB, H: c.H, '2B': c['2B'], '3B': c['3B'], HR_F: c.HR, TB: c.TB, BB: c.BB, SF: c.SF, RBI: c.RBI, GIDP: c.GIDP };
  const r = rates(stats);
  const AVG = c.AB > 0 ? r.AVG : null;
  const OBP = c.AB + c.BB + c.SF > 0 ? r.OBP : null;
  const SLG = c.AB > 0 ? r.SLG : null;
  const OPS = OBP !== null && SLG !== null ? OBP + SLG : null;
  return { AVG, OBP, SLG, OPS, SR3BPct: c.opp3B > 0 ? (100 * c.sr3b) / c.opp3B : null };
}

// ---- Season table view (Requirements 10 and 11) ----
/** Group minimums: rows below one keep their counts, but that group's rates are masked as below minimum (Q-32). */
export interface ClutchThresholds { minRispAB: number; min3BOpp: number }
export const DEFAULT_CLUTCH_THRESHOLDS: ClutchThresholds = { minRispAB: 0, min3BOpp: 0 };
export const RISP_AB_OPTIONS = [0, 5, 10, 20] as const;
export const OPP_3B_OPTIONS = [0, 3, 5, 10] as const;
export type ClutchColumn = 'player' | 'rispAB' | 'avg' | 'ops' | 'opp3B' | 'sr3b' | 'sr3bPct';
export interface ClutchSort { column: ClutchColumn; direction: 'asc' | 'desc' }
/** Direction used when a column becomes the sort column: Player A to Z, SR3B and SR3B% lowest first, the others highest first. */
export const DEFAULT_DIRECTION: Readonly<Record<ClutchColumn, 'asc' | 'desc'>> = { player: 'asc', rispAB: 'desc', avg: 'desc', ops: 'desc', opp3B: 'desc', sr3b: 'asc', sr3bPct: 'asc' };
export const DEFAULT_CLUTCH_SORT: ClutchSort = { column: 'ops', direction: 'desc' };
export type ClutchCell = { value: number } | { missing: 'undefined' | 'below-minimum' };
export interface ClutchRow {
  key: string; name: string; number: string; pending: boolean;
  /** True values regardless of the minimums, for exports and Codex. */
  counters: ClutchCounters; rates: ClutchRates;
  /** What the table shows. */
  rispAB: number; avg: ClutchCell; ops: ClutchCell; opp3B: number; sr3b: number; sr3bPct: ClutchCell;
}
export interface ClutchView { rows: ClutchRow[]; filteredPlayers: number }
const cell = (v: ClutchRate, meets: boolean): ClutchCell => !meets ? { missing: 'below-minimum' } : v === null ? { missing: 'undefined' } : { value: v };
/** Rows for the season's games (already limited by Last 5 games) and players (already filtered by search, Min 10 PA and Women).
 *  A player is listed with a RISP PA meeting Min RISP AB, or a 3B opportunity meeting Min 3B OPP (Requirement 11.3). */
export function clutchView(season: SeasonView, thresholds: ClutchThresholds, sort: ClutchSort): ClutchView {
  const games = new Map(season.games.map(g => [g.state, g]));
  const all = aggregateClutch(season.games.map(g => g.state), (state, player) => seasonPlayer(games.get(state), player).key);
  const rows: ClutchRow[] = [];
  for (const p of season.players) {
    const c = all.get(p.key); if (!c) continue;
    const rispOk = c.AB >= thresholds.minRispAB, oppOk = c.opp3B >= thresholds.min3BOpp;
    if (!((c.PA >= 1 && rispOk) || (c.opp3B >= 1 && oppOk))) continue;
    const r = clutchRates(c);
    rows.push({ key: p.key, name: p.name, number: p.number, pending: c.pending, counters: c, rates: r,
      rispAB: c.AB, avg: cell(r.AVG, rispOk), ops: cell(r.OPS, rispOk), opp3B: c.opp3B, sr3b: c.sr3b, sr3bPct: cell(r.SR3BPct, oppOk) });
  }
  return { rows: sortClutchRows(rows, sort), filteredPlayers: season.players.length };
}
const byPerson = (a: ClutchRow, b: ClutchRow) => a.name.localeCompare(b.name) || a.number.localeCompare(b.number);
const sortValue = (row: ClutchRow, column: Exclude<ClutchColumn, 'player'>): number | null => {
  const v = row[column]; return typeof v === 'number' ? v : 'value' in v ? v.value : null;
};
/** Missing cells (undefined or below minimum) come after every value in either direction; ties order by name, then number. */
export function sortClutchRows(rows: readonly ClutchRow[], sort: ClutchSort): ClutchRow[] {
  const sign = sort.direction === 'asc' ? 1 : -1, column = sort.column;
  if (column === 'player') return [...rows].sort((a, b) => sign * byPerson(a, b));
  return [...rows].sort((a, b) => {
    const x = sortValue(a, column), y = sortValue(b, column);
    if (x === null || y === null) return x === y ? byPerson(a, b) : x === null ? 1 : -1;
    return sign * (x - y) || byPerson(a, b);
  });
}
/** One decimal and a percent sign, e.g. 33.3%. */
export function formatPercent(v: number): string { return `${v.toFixed(1)}%`; }
