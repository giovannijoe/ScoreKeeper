import { confirmationAction, editDestination, reconcileOrders } from './controller.ts';
import { availableActions, currentCap, proposePlay, transition } from './engine.ts';
import { baseNumber, canReorderOut, destinationOptions, forceActive, groundForceDP, hitCreditOptions, HIT_BASES, isCaught, timingRunOptions, validatePlayRules } from './rules.ts';
import type { PlayAction } from './rules.ts';
import type { Destination, GameState, Movement, Outcome, Participant, PlayProposal } from './types.ts';

export interface ReviewDraft { action: PlayAction; timingAcknowledgment?: string; validationError?: string | null }
export function shouldReviewPlay(proposal: PlayProposal): boolean { return proposal.requiresConfirmation || !!HIT_BASES[proposal.outcome] || proposal.outcome === 'ROE'; }
export const reviewRows = (proposal: PlayProposal): Participant[] => [...proposal.participants].sort((a, b) => a.from === 0 ? -1 : b.from === 0 ? 1 : b.from - a.from);
export function fixedDestinationRepair(state: GameState, proposal: PlayProposal, actor: Participant, action: PlayAction): Destination | undefined {
  const legal = destinationOptions(state, proposal, actor).filter(o => o.enabled);
  return legal.length === 1 && action.movements.find(m => m.runnerId === actor.runner.id)?.to !== legal[0].value ? legal[0].value : undefined;
}
export function reviewControls({ busy, accepted, stale, legacy = false }: { busy: boolean; accepted: boolean; stale: boolean; legacy?: boolean }) {
  return { canEdit: !busy && !accepted && !stale && !legacy, canCancel: !busy && !accepted, canRetry: accepted && !busy && !stale, backupNeeded: accepted || stale };
}
export const destinationLabel = (to: Destination) => typeof to === 'number' ? `${to}B` : to === 'home' ? 'Home' : 'Out';
export const kindLabel = (kind: Movement['outKind']) => ({ force: 'Force', tag: 'Tag', appeal: 'Tag-up appeal', caught: 'Catch', strikeout: 'Strikeout', 'infield-fly': 'Infield fly', 'batter-before-first': 'Batter before first' }[kind ?? 'tag']);
export function reviewProposal(proposal: PlayProposal, draft: ReviewDraft): PlayProposal { return { ...proposal, outcome: draft.action.outcome }; }
export function fcStatement(proposal: PlayProposal, action: PlayAction): string {
  const actor = proposal.participants.find(p => p.runner.id === action.fcAttempt?.runnerId);
  const m = action.movements.find(m => m.runnerId === actor?.runner.id);
  if (!actor || !m) return 'Choose the existing runner the defense attempted to retire instead of the batter.';
  const result = m.to === 'out' ? `out at ${destinationLabel(m.outAt ?? actor.from as Destination)} (${kindLabel(m.outKind)})` : `safe at ${destinationLabel(m.to)}; attempted retirement failed`;
  return `Scorer decision: defense chose ${actor.label.replace(/ · on [123]B$/, '')} rather than the batter: ${result}.`;
}
function generatedFC(proposal: PlayProposal, action: PlayAction): PlayAction {
  return action.outcome === 'FC' && action.fcAttempt ? { ...action, fcAttempt: { runnerId: action.fcAttempt.runnerId, explanation: fcStatement(proposal, action).slice(0, 300) } } : action;
}
export function appealCreditLimit(proposal: PlayProposal, action: PlayAction): number {
  return Math.max(0, ...timingRunOptions(proposal, action).filter(o => o.enabled).map(o => o.value));
}
export function fixedAppealNullification(proposal: PlayProposal, action: PlayAction): boolean {
  return action.scoringOrder.length > 0 && action.movements.find(m => m.runnerId === action.thirdOut?.runnerId)?.outKind === 'appeal' && appealCreditLimit(proposal, action) === 0;
}
export function reviewTimingOptions(proposal: PlayProposal, action: PlayAction) {
  const third = action.movements.find(m => m.runnerId === action.thirdOut?.runnerId);
  return Array.from({ length: action.scoringOrder.length + 1 }, (_, value) => ({ value, enabled: ['tag', 'appeal'].includes(third?.outKind ?? ''), reason: 'Physical timing applies only to tag / supported retouch-appeal third outs.' }));
}
export function timingKey(state: GameState, proposal: PlayProposal, action: PlayAction): string | undefined {
  const third = action.movements.find(m => m.runnerId === action.thirdOut?.runnerId);
  if (!action.scoringOrder.length || !['tag', 'appeal'].includes(third?.outKind ?? '') || fixedAppealNullification(proposal, action)) return undefined;
  return JSON.stringify([state.version, state.view.outs, action.outcome, action.caughtKind, proposal.participants.map(p => [p.runner.id, p.from]), action.scoringOrder, action.outOrder,
    action.movements.map(({ rbi: _rbi, ...facts }) => facts)]);
}
function finishEdit(state: GameState, proposal: PlayProposal, old: ReviewDraft, action: PlayAction): ReviewDraft {
  const p = { ...proposal, outcome: action.outcome };
  const ordered = generatedFC(p, reconcileOrders(state, p, action));
  const reconciled = fixedAppealNullification(p, ordered) ? { ...ordered, thirdOut: { runnerId: ordered.thirdOut!.runnerId, countedRunIds: [] } } : ordered;
  const key = timingKey(state, p, reconciled);
  const { observedBeforeThirdOutIds: _observed, ...withoutObservation } = reconciled;
  const retained = key && key === old.timingAcknowledgment;
  const next = retained ? reconciled : withoutObservation;
  const result = { action: next, ...(retained ? { timingAcknowledgment: key } : {}) };
  return { ...result, validationError: reviewError(state, p, result) };
}
export function createReview(state: GameState, proposal: PlayProposal): ReviewDraft {
  return finishEdit(state, proposal, { action: confirmationAction(proposal) }, confirmationAction(proposal));
}
export function reviewDestination(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string, to: Destination): ReviewDraft {
  const p = reviewProposal(proposal, draft), before = draft.action.movements.find(m => m.runnerId === runnerId);
  if (!before || before.to === to) return draft;
  const edited = editDestination(state, p, draft.action, runnerId, to);
  if (edited === draft.action) return draft;
  const action = { ...edited, movements: edited.movements.map(m => {
    if (m.runnerId !== runnerId) return m;
    // Keep observed attribution when changing only the final destination, not a hit credit.
    return { ...m, ...(before.advanceCause ? { advanceCause: before.advanceCause } : {}),
      ...(to !== 'out' && before.advanceCause === 'error' && before.wouldBeOutAt ? { wouldBeOutAt: before.wouldBeOutAt } : {}) };
  }) };
  return finishEdit(state, proposal, draft, action);
}
export function reviewMovement(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string, changes: Partial<Movement>): ReviewDraft {
  return finishEdit(state, proposal, draft, { ...draft.action, movements: draft.action.movements.map(m => m.runnerId === runnerId ? { ...m, ...changes } : m) });
}
export function reviewTarget(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string): ReviewDraft {
  if (draft.action.outcome !== 'FC' || !proposal.participants.some(p => p.from > 0 && p.runner.id === runnerId)) return draft;
  return finishEdit(state, proposal, draft, { ...draft.action, fcAttempt: { runnerId, explanation: '' } });
}
export function reviewSequence(state: GameState, proposal: PlayProposal, draft: ReviewDraft, index: number, step: number): ReviewDraft {
  const p = reviewProposal(proposal, draft);
  if (!canReorderOut(p, draft.action, index, step)) return draft;
  const order = [...draft.action.outOrder!]; [order[index], order[index + step]] = [order[index + step], order[index]];
  // Classification remains the scorer's observation, even when this makes a force invalid.
  return finishEdit(state, proposal, draft, { ...draft.action, outOrder: order });
}
export function reviewTiming(state: GameState, proposal: PlayProposal, draft: ReviewDraft, count: number): ReviewDraft {
  const p = reviewProposal(proposal, draft), key = timingKey(state, p, draft.action);
  if (!key || !reviewTimingOptions(p, draft.action).find(o => o.value === count)?.enabled) return draft;
  const result = { action: { ...draft.action, observedBeforeThirdOutIds: draft.action.scoringOrder.slice(0, count), thirdOut: { runnerId: draft.action.thirdOut!.runnerId, countedRunIds: draft.action.scoringOrder.slice(0, Math.min(count, appealCreditLimit(p, draft.action))) } }, timingAcknowledgment: key };
  return { ...result, validationError: reviewError(state, p, result) };
}
export function reviewOutcome(state: GameState, proposal: PlayProposal, draft: ReviewDraft, outcome: Outcome, eventId: string): ReviewDraft {
  if (!availableActions(state).find(o => o.value === outcome)?.enabled) return draft;
  if (outcome === draft.action.outcome) return draft;
  const fresh = confirmationAction(proposePlay(state, outcome, eventId));
  const movements = fresh.movements.map(m => {
    const actor = proposal.participants.find(p => p.runner.id === m.runnerId)!;
    const observed = draft.action.movements.find(old => old.runnerId === m.runnerId)!;
    if (actor.from === 0 && ['caught', 'strikeout', 'infield-fly', 'batter-before-first'].includes(m.outKind ?? '')) return m;
    if (actor.from === 0 && ['caught', 'strikeout', 'infield-fly', 'batter-before-first'].includes(observed.outKind ?? '')) return m;
    return { ...observed, ...(['SF', 'HR'].includes(outcome) && observed.to === 'home' ? { rbi: true } : {}) };
  });
  return finishEdit(state, proposal, draft, { ...fresh, movements, outOrder: draft.action.outOrder, ...(draft.action.note ? { note: draft.action.note } : {}) });
}
export function reviewHit(state: GameState, proposal: PlayProposal, draft: ReviewDraft, outcome: Outcome): ReviewDraft {
  if (!hitCreditOptions(reviewProposal(proposal, draft), draft.action).find(o => o.value === outcome)?.enabled) return draft;
  return finishEdit(state, proposal, draft, { ...draft.action, outcome });
}
export function reviewCatch(state: GameState, proposal: PlayProposal, draft: ReviewDraft, caughtKind: 'fly' | 'line'): ReviewDraft {
  return finishEdit(state, proposal, draft, { ...draft.action, caughtKind });
}
export function reviewNote(state: GameState, proposal: PlayProposal, draft: ReviewDraft, note: string): ReviewDraft {
  const { note: _note, ...action } = draft.action;
  return finishEdit(state, proposal, draft, { ...action, ...(note ? { note: note.slice(0, 300) } : {}) });
}
export interface SequenceChoice { id: 'conventional' | 'reverse'; label: string; draft: ReviewDraft; error: string | null }
export function dpChoices(state: GameState, proposal: PlayProposal, draft: ReviewDraft): SequenceChoice[] {
  if (draft.action.outcome !== 'GIDP') return [];
  const batter = proposal.participants.find(p => p.from === 0)!, runner = proposal.participants.find(p => p.from === 1)!;
  return (['conventional', 'reverse'] as const).map(id => {
    const action = { ...draft.action, outOrder: id === 'conventional' ? [runner.runner.id, batter.runner.id] : [batter.runner.id, runner.runner.id],
      movements: draft.action.movements.map(m => m.runnerId === runner.runner.id ? { runnerId: m.runnerId, to: 'out' as const, outAt: 2 as const, outKind: id === 'conventional' ? 'force' as const : 'tag' as const, rbi: false } : m.runnerId === batter.runner.id ? { runnerId: m.runnerId, to: 'out' as const, outAt: 1 as const, outKind: 'batter-before-first' as const, rbi: false } : { ...m, rbi: false }) };
    const next = finishEdit(state, proposal, draft, action);
    return { id, label: id === 'conventional' ? `${runner.label}: force at 2B → batter before first` : `Batter before first → ${runner.label}: tag at 2B (force removed)`, draft: next, error: validatePlayRules(state, reviewProposal(proposal, next), next.action) };
  });
}
export function selectDP(state: GameState, proposal: PlayProposal, draft: ReviewDraft, id: SequenceChoice['id']): ReviewDraft {
  const choice = dpChoices(state, proposal, draft).find(c => c.id === id);
  return choice && !choice.error ? choice.draft : draft;
}
export function namedConflict(proposal: PlayProposal, action: PlayAction): string | null {
  for (const base of [1, 2, 3] as const) {
    const actors = proposal.participants.filter(p => action.movements.find(m => m.runnerId === p.runner.id)?.to === base);
    if (actors.length > 1) return `${actors.map(p => p.label).join(' and ')} both at ${base}B. Edit one destination; nobody was moved.`;
  }
  return null;
}
export function reviewError(state: GameState, proposal: PlayProposal, draft: ReviewDraft): string | null {
  const p = reviewProposal(proposal, draft), key = timingKey(state, p, draft.action);
  const unsupportedAppeal = p.participants.some(actor => draft.action.movements.some(m => m.runnerId === actor.runner.id && m.to === 'out' && m.outKind === 'appeal' && m.outAt !== actor.from));
  return namedConflict(p, draft.action) ?? (unsupportedAppeal ? 'Only retouch appeals at the runner’s source base are supported; missed-base and other appeals are unsupported.' : null) ?? (key && key !== draft.timingAcknowledgment ? 'Choose actual crossing timing before saving.' : null) ?? validatePlayRules(state, p, draft.action);
}
export interface CreditPreview { crossed: number; credited: number; outs: number; rbi: number; hitBases: number; creditedRunIds: readonly string[]; summary: string }
export function reviewPreview(state: GameState, proposal: PlayProposal, draft: ReviewDraft, eventId: string): CreditPreview | null {
  if (reviewError(state, proposal, draft)) return null;
  const result = transition(state, { ...draft.action, eventId, expectedVersion: state.version, at: '2000-01-01T00:00:00Z' });
  if (!result.ok) return null;
  const ids = result.state.view.creditedRuns[eventId] ?? [], crossed = draft.action.scoringOrder.length;
  const before = state.view.stats[draft.action.batterId], after = result.state.view.stats[draft.action.batterId];
  const reasons: string[] = [];
  const third = draft.action.movements.find(m => m.runnerId === draft.action.thirdOut?.runnerId);
  const timingEligible = third ? (['tag', 'appeal'].includes(third.outKind ?? '') ? draft.action.thirdOut!.countedRunIds.length : 0) : crossed;
  const appealLimit = third?.outKind === 'appeal' ? appealCreditLimit(reviewProposal(proposal, draft), draft.action) : crossed;
  if (third?.outKind === 'appeal' && appealLimit < crossed) reasons.push('preceding runner tag-up appeal nullifies following runs');
  if (timingEligible < Math.min(crossed, appealLimit)) reasons.push(`third out ${kindLabel(third?.outKind).toLowerCase()}`);
  const cap = currentCap(state.config, state.view);
  const afterCap = Math.min(timingEligible, cap === null ? timingEligible : Math.max(0, cap - state.view.halfRuns));
  if (afterCap < timingEligible) reasons.push('inning cap');
  const walkoff = state.config.side === 'home' && state.view.half === 'bottom' && state.view.inning === state.config.rules.innings && draft.action.outcome !== 'HR';
  if (walkoff && Math.max(0, state.view.score.opponent - state.view.score.us + 1) < afterCap) reasons.push('winning run limit');
  const hitBases = after.TB - before.TB;
  if (HIT_BASES[draft.action.outcome] && hitBases < HIT_BASES[draft.action.outcome]!) reasons.push(`winning hit credited ${hitBases}B`);
  if (groundForceDP(reviewProposal(proposal, draft), draft.action)) reasons.push('No RBI · force DP');
  return { crossed, credited: ids.length, outs: (result.state.view.outs ?? 0) - (state.view.outs ?? 0), creditedRunIds: ids, rbi: after.RBI - before.RBI, hitBases,
    summary: `${crossed} crossed · ${ids.length} credited${reasons.length ? ` · ${reasons.join(' · ')}` : ''}` };
}
export function needsCause(proposal: PlayProposal, actor: Participant, m: Movement): boolean {
  if (actor.from === 0) return !!HIT_BASES[proposal.outcome] && proposal.outcome !== 'HR' && (m.to === 'out' || baseNumber(m.to) > HIT_BASES[proposal.outcome]!);
  return isCaught(proposal.outcome) && m.to !== 'out' && baseNumber(m.to) > actor.from;
}
export function needsReachedObservation(proposal: PlayProposal, actor: Participant, m: Movement, action: PlayAction): boolean {
  return actor.from > 0 && m.to === 'out' && ['force', 'tag'].includes(m.outKind ?? '') && baseNumber(m.outAt) === actor.from + 1
    && Array.from({ length: actor.from }, (_, i) => i + 1).every(base => proposal.participants.some(p => p.from === base))
    && (forceActive(proposal, actor, action.movements, action.outOrder ?? []) || !!HIT_BASES[proposal.outcome]);
}
