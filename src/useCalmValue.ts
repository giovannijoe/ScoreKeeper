import { useEffect, useRef, useState } from 'react';
import { CALM_DELAY_MS, calmValue, initialCalm } from './sync/calmStatus.ts';
import type { CalmState } from './sync/calmStatus.ts';

/** Holds the shown value until a replacement has been stable for `delay` ms. `immediate` is for failures/conflicts. */
export function useCalmValue<T>(next: T, immediate: boolean, delay: number = CALM_DELAY_MS): T {
  const [state, setState] = useState<CalmState<T>>(() => initialCalm(next));
  const ref = useRef(state);
  useEffect(() => {
    const now = Date.now();
    const updated = calmValue(ref.current, next, now, immediate, delay);
    ref.current = updated;
    setState(updated);
    if (updated.candidate === null) return;
    const wait = Math.max(0, delay - (now - updated.since));
    const timer = setTimeout(() => {
      const settled = calmValue(ref.current, next, Date.now(), immediate, delay);
      ref.current = settled;
      setState(settled);
    }, wait);
    return () => clearTimeout(timer);
  }, [next, immediate, delay]);
  // Urgent states (local save progress, failures, conflicts) must be visible in the same render as the state that caused them.
  return immediate ? next : state.shown;
}
