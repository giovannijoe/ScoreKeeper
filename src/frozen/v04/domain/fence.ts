import type { FenceHalf, GameConfig, Half, ViewState } from './types.ts';

export type FenceStatus = 'na' | 'allowed' | 'initial' | 'match' | 'wait' | 'blocked' | 'review' | 'unconfirmed';
export interface FenceGate { status: FenceStatus; enabled: boolean; reason: string; own: number | null; opponent: number | null; short: string }
/** Exact predicate from design §4.1. Unknown counts are never treated as zero. */
export function nextFenceEligibility(own: number | null, opponent: number | null, N: number, K: number): 'NEEDS_REVIEW' | 'ALLOWED_INITIAL' | 'WAIT_FOR_BOTH_INITIAL_COUNTS' | 'ALLOWED_MATCH_PHASE' | 'BLOCKED_LEAD_LIMIT' {
  if (own === null || opponent === null) return 'NEEDS_REVIEW';
  if (own < N) return 'ALLOWED_INITIAL';
  if (opponent < N) return 'WAIT_FOR_BOTH_INITIAL_COUNTS';
  if (own + 1 <= opponent + K) return 'ALLOWED_MATCH_PHASE';
  return 'BLOCKED_LEAD_LIMIT';
}
type FenceView = Pick<ViewState, 'fence' | 'inning' | 'half'>;
function inScope(config: GameConfig, view: FenceView, entry: FenceHalf): boolean {
  return config.league.gameplay.fence.scope === 'game' || entry.inning === view.inning;
}
/** Confirmed allowance count for a side in the configured scope; null when any contributing half is unknown. */
export function allowanceCount(config: GameConfig, view: FenceView, side: 'us' | 'opponent'): number | null {
  let total = 0;
  for (const entry of view.fence) if (entry.side === side && inScope(config, view, entry)) {
    if (entry.allowance === null) return null;
    total += entry.allowance;
  }
  return total;
}
export function creditedFence(view: Pick<ViewState, 'fence'>, side: 'us' | 'opponent'): { known: number; unknownHalves: number } {
  let known = 0, unknownHalves = 0;
  for (const entry of view.fence) if (entry.side === side) { if (entry.credited === null) unknownHalves++; else known += entry.credited; }
  return { known, unknownHalves };
}
export function unknownFenceHalves(view: Pick<ViewState, 'fence'>): FenceHalf[] { return view.fence.filter(e => e.allowance === null); }
export function fenceHalf(view: Pick<ViewState, 'fence'>, inning: number, half: Half): FenceHalf | undefined { return view.fence.find(e => e.inning === inning && e.half === half); }
/** HR(F) availability for our team. A gray HR(F) never blocks hits, outs, BB, End Half or End Game. */
export function fenceGate(config: GameConfig, view: FenceView): FenceGate {
  const f = config.league.gameplay.fence;
  const own = allowanceCount(config, view, 'us'), opponent = allowanceCount(config, view, 'opponent');
  const base = { own, opponent };
  switch (f.mode) {
    case 'none': return { ...base, status: 'na', enabled: false, reason: 'No fence in this league: a fence HR is not applicable. Use HR(I) for an inside-the-park home run.', short: 'No fence · N/A' };
    case 'unlimited': return { ...base, status: 'allowed', enabled: true, reason: '', short: 'Unlimited' };
    case 'unconfirmed': return { ...base, status: 'unconfirmed', enabled: false, reason: `Fence rule “${f.label}” is not defined. Record each fence ball with More → Umpire ruling; no formula is guessed.`, short: `“${f.label}” unconfirmed` };
    case 'fixed': {
      if (own === null) return { ...base, status: 'review', enabled: false, reason: 'Our fence-HR count is unresolved. Reconcile it in Game → Fence counts, or use an umpire ruling.', short: 'NEEDS REVIEW' };
      return own + 1 <= (f.total ?? 0)
        ? { ...base, status: 'allowed', enabled: true, reason: '', short: `${(f.total ?? 0) - own} left` }
        : { ...base, status: 'blocked', enabled: false, reason: `Fixed limit reached: ${own} of ${f.total} credited fence HRs used. Other batting actions remain available; an over-limit ball uses More → Umpire ruling.`, short: 'LIMIT REACHED' };
    }
    case 'match': {
      const result = nextFenceEligibility(own, opponent, f.initial ?? 0, f.lead ?? 0);
      if (result === 'NEEDS_REVIEW') return { ...base, status: 'review', enabled: false, reason: `${own === null ? 'Our' : 'The opponent’s'} fence-HR count is unknown (unknown is not zero). Reconcile it in Game → Fence counts before an automated matching decision.`, short: 'NEEDS REVIEW' };
      if (result === 'ALLOWED_INITIAL') return { ...base, status: 'initial', enabled: true, reason: '', short: 'INITIAL ALLOWANCE' };
      if (result === 'WAIT_FOR_BOTH_INITIAL_COUNTS') return { ...base, status: 'wait', enabled: false, reason: `We have ${own}; both teams must reach ${f.initial} before either may hit another fence HR (opponent has ${opponent}).`, short: 'WAIT FOR OPPONENT' };
      if (result === 'ALLOWED_MATCH_PHASE') return { ...base, status: 'match', enabled: true, reason: '', short: own === opponent ? 'MATCH PHASE · may lead by ' + f.lead : 'MATCH PHASE' };
      return { ...base, status: 'blocked', enabled: false, reason: `Our next fence HR would make ${(own ?? 0) + 1}–${opponent}: more than ${f.lead} ahead. Wait for the opponent; an over-limit ball uses More → Umpire ruling.`, short: 'LEAD LIMIT' };
    }
  }
}
