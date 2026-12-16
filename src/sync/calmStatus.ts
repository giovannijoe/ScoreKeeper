// v0.9.5 (B-113): a status that must persist briefly before it replaces the visible one. Failures and conflicts are immediate.
export const CALM_DELAY_MS = 400;
export interface CalmState<T> { shown: T; candidate: T | null; since: number }
export const initialCalm = <T,>(value: T): CalmState<T> => ({ shown: value, candidate: null, since: 0 });

/** Pure transition used by useCalmValue. A candidate that keeps changing restarts the wait; returning to the shown value cancels it. */
export function calmValue<T>(state: CalmState<T>, next: T, now: number, immediate: boolean, delay: number = CALM_DELAY_MS): CalmState<T> {
  if (immediate) return { shown: next, candidate: null, since: now };
  if (Object.is(next, state.shown)) return { shown: state.shown, candidate: null, since: now };
  if (state.candidate !== null && Object.is(next, state.candidate)) {
    if (now - state.since >= delay) return { shown: next, candidate: null, since: now };
    return state;
  }
  return { shown: state.shown, candidate: next, since: now };
}