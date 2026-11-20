export interface ReviewFocusTarget { runnerId?: string; control: string }
export interface FocusCandidate extends ReviewFocusTarget { connected: boolean }

/** Resolve logical controls after the actor rows remount; never reuse a detached node. */
export function resolveFocusTarget<T extends FocusCandidate>(target: ReviewFocusTarget | null, candidates: readonly T[]): T | undefined {
  const available = candidates.filter(candidate => candidate.connected);
  if (target?.runnerId) {
    const actor = available.filter(candidate => candidate.runnerId === target.runnerId);
    return actor.find(candidate => candidate.control === target.control)
      ?? actor.find(candidate => candidate.control === 'details')
      ?? actor[0]
      ?? available.find(candidate => candidate.control === 'cancel')
      ?? available[0];
  }
  return available.find(candidate => candidate.control === target?.control && !candidate.runnerId)
    ?? available.find(candidate => candidate.control === 'cancel')
    ?? available[0];
}
