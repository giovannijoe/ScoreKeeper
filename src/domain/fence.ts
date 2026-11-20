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
export type FenceSide = 'us' | 'opponent';
/** HR(F) availability for the batting side (v0.5: the same predicate now gates the opponent, whose counts mirror ours).
 *  A gray HR(F) never blocks hits, outs, BB, End Half or End Game. */
export function fenceGate(config: GameConfig, view: FenceView, side: FenceSide = 'us'): FenceGate {
  const f = config.league.gameplay.fence;
  const other: FenceSide = side === 'us' ? 'opponent' : 'us';
  const own = allowanceCount(config, view, side), opponent = allowanceCount(config, view, other);
  const base = { own, opponent };
  const we = side === 'us' ? 'We' : config.opponent, ours = side === 'us' ? 'Our' : `${config.opponent}’s`, them = side === 'us' ? config.opponent : 'we';
  const overLimit = side === 'us' ? 'an over-limit ball uses More → Umpire ruling' : 'an over-limit ball is recorded as an out (or an umpire-allowed HR with a note)';
  switch (f.mode) {
    case 'none': return { ...base, status: 'na', enabled: false, reason: 'No fence in this league: a fence HR is not applicable. Use HR(I) for an inside-the-park home run.', short: 'No fence · N/A' };
    case 'unlimited': return { ...base, status: 'allowed', enabled: true, reason: '', short: 'Unlimited' };
    case 'unconfirmed': return { ...base, status: 'unconfirmed', enabled: false, reason: `Fence rule “${f.label}” is not defined. Record each fence ball as an umpire ruling; no formula is guessed.`, short: `“${f.label}” unconfirmed` };
    case 'fixed': {
      if (own === null) return { ...base, status: 'review', enabled: false, reason: `${ours} fence-HR count is unresolved. Reconcile it in Game → Fence counts, or use an umpire ruling.`, short: 'NEEDS REVIEW' };
      return own + 1 <= (f.total ?? 0)
        ? { ...base, status: 'allowed', enabled: true, reason: '', short: `${(f.total ?? 0) - own} left` }
        : { ...base, status: 'blocked', enabled: false, reason: `Fixed limit reached: ${own} of ${f.total} fence HRs used. Other batting actions remain available; ${overLimit}.`, short: 'LIMIT REACHED' };
    }
    case 'match': {
      const result = nextFenceEligibility(own, opponent, f.initial ?? 0, f.lead ?? 0);
      if (result === 'NEEDS_REVIEW') return { ...base, status: 'review', enabled: false, reason: `${own === null ? ours : side === 'us' ? 'The opponent’s' : 'Our'} fence-HR count is unknown (unknown is not zero). Reconcile it in Game → Fence counts before an automated matching decision.`, short: 'NEEDS REVIEW' };
      if (result === 'ALLOWED_INITIAL') return { ...base, status: 'initial', enabled: true, reason: '', short: 'INITIAL ALLOWANCE' };
      if (result === 'WAIT_FOR_BOTH_INITIAL_COUNTS') return { ...base, status: 'wait', enabled: false, reason: `${we} ha${side === 'us' ? 've' : 's'} ${own}; both teams must reach ${f.initial} before either may hit another fence HR (${them} ha${side === 'us' ? 's' : 've'} ${opponent}). ${overLimit[0].toUpperCase()}${overLimit.slice(1)}.`, short: side === 'us' ? 'WAIT FOR OPPONENT' : 'WAIT FOR US' };
      if (result === 'ALLOWED_MATCH_PHASE') return { ...base, status: 'match', enabled: true, reason: '', short: own === opponent ? 'MATCH PHASE · may lead by ' + f.lead : 'MATCH PHASE' };
      return { ...base, status: 'blocked', enabled: false, reason: `${side === 'us' ? 'Our' : `${config.opponent}’s`} next fence HR would make ${(own ?? 0) + 1}–${opponent}: more than ${f.lead} ahead. ${side === 'us' ? 'Wait for the opponent; ' : ''}${overLimit}.`, short: 'LEAD LIMIT' };
    }
  }
}
/** Most additional fence HRs the batting side may legally hit in this half (the other side's count is fixed while it fields). null = no automated limit. */
export function fenceHeadroom(config: GameConfig, view: FenceView, side: FenceSide): number | null {
  const f = config.league.gameplay.fence;
  if (f.mode === 'unlimited' || f.mode === 'unconfirmed') return null;
  if (f.mode === 'none') return 0;
  const own = allowanceCount(config, view, side), other = allowanceCount(config, view, side === 'us' ? 'opponent' : 'us');
  if (own === null || (f.mode === 'match' && other === null)) return null;
  if (f.mode === 'fixed') return Math.max(0, (f.total ?? 0) - own);
  let count = own;
  while (count - own < 99) { const r = nextFenceEligibility(count, other, f.initial ?? 0, f.lead ?? 0); if (r !== 'ALLOWED_INITIAL' && r !== 'ALLOWED_MATCH_PHASE') break; count++; }
  return count - own;
}
