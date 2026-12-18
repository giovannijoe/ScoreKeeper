// B-212 (v1.0.0 clutch hitting analytics): RISP and SR3B statistics derived from the Engine's plate appearance records.
// Pure domain module: no UI, storage or sync imports. Rules: docs/project/domain-rules.md, D-59.
// Dependency is one-way: clutch.ts imports personKey from library.ts; library.ts never imports clutch.ts.
import { rates, zeroStats } from './engine.ts';
import { personKey } from './library.ts';
import type { GameState, PlateAppearanceRecord, PlayerStats } from './types.ts';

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
export function aggregateClutch(states: readonly GameState[]): Map<string, ClutchCounters> {
  const out = new Map<string, ClutchCounters>();
  for (const state of states) {
    const roster = new Map(state.config.roster.map(p => [p.id, p]));
    for (const [playerId, counters] of Object.entries(gameClutch(state))) {
      const p = roster.get(playerId); if (!p) continue;
      const k = personKey(p.name, p.number);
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

/** One decimal and a percent sign, e.g. 33.3%. */
export function formatPercent(v: number): string { return `${v.toFixed(1)}%`; }
