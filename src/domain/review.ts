import { confirmationAction, editDestination, reconcileOrders } from './controller.ts';
import { availableActions, capFor, proposePlay, transition } from './engine.ts';
import { baseNumber, canReorderOut, causeChoices, defaultRbi, destinationOptions, forceActive, groundForceDP, hitCreditOptions, HIT_BASES, isCaught, isThirdToFirstDP, needsCause as ruleNeedsCause, sacFlyEligible, sacFlyRuleOf, timingRunOptions, TIMING_KINDS, validatePlayRules } from './rules.ts';
import type { AdvanceCause, AppealKind, Base, CaughtBy, CaughtKind, CountEffect, Destination, GameState, Movement, Outcome, Participant, PlayAction, PlayProposal } from './types.ts';

export interface ReviewDraft { action: PlayAction; timingAcknowledgment?: string; validationError?: string | null; displayOutcome?: 'GIDP' }
/** v0.5: Review opens only when the proposal needs a scorer fact (see needsConfirmation / docs/v0.5-confirm-audit.md). Everything else saves at once with Edit / Undo. */
export function shouldReviewPlay(proposal: PlayProposal): boolean { return proposal.requiresConfirmation; }
export const reviewRows = (proposal: PlayProposal): Participant[] => [...proposal.participants].sort((a, b) => a.from === 0 ? -1 : b.from === 0 ? 1 : b.from - a.from);
export function fixedDestinationRepair(state: GameState, proposal: PlayProposal, actor: Participant, action: PlayAction): Destination | undefined {
  const legal = destinationOptions(state, proposal, actor).filter(o => o.enabled);
  return legal.length === 1 && action.movements.find(m => m.runnerId === actor.runner.id)?.to !== legal[0].value ? legal[0].value : undefined;
}
export function reviewControls({ busy, accepted, stale, legacy = false }: { busy: boolean; accepted: boolean; stale: boolean; legacy?: boolean }) {
  return { canEdit: !busy && !accepted && !stale && !legacy, canCancel: !busy && !accepted, canRetry: accepted && !busy && !stale, backupNeeded: accepted || stale };
}
export const destinationLabel = (to: Destination) => typeof to === 'number' ? `${to}B` : to === 'home' ? 'Home' : 'Out';
export const kindLabel = (kind: Movement['outKind']) => ({ force: 'Force', tag: 'Tag', appeal: 'Appeal (failed to retouch)', caught: 'Catch', strikeout: 'Strikeout', 'infield-fly': 'Infield fly', 'batter-before-first': 'Batter before first', ruling: 'Umpire ruling' }[kind ?? 'tag']);
export const causeLabel = (cause: AdvanceCause) => ({ 'batted-ball': 'On hit', 'tag-up': 'Legal tag-up', throw: 'On throw', error: 'On error', award: 'Umpire award' }[cause]);
export const needsCause = (proposal: PlayProposal, actor: Participant, m: Movement) => ruleNeedsCause(proposal.outcome, actor, m);
export function reviewProposal(proposal: PlayProposal, draft: ReviewDraft): PlayProposal { return { ...proposal, outcome: draft.action.outcome, award: draft.action.award, elected: draft.action.elected, umpireOverride: draft.action.umpireOverride }; }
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
export function reviewTimingOptions(_proposal: PlayProposal, action: PlayAction) {
  const third = action.movements.find(m => m.runnerId === action.thirdOut?.runnerId);
  return Array.from({ length: action.scoringOrder.length + 1 }, (_, value) => ({ value, enabled: TIMING_KINDS.includes(third?.outKind ?? 'force'), reason: 'Physical timing applies only to tag / retouch-appeal / umpire-ruling third outs.' }));
}
export function timingKey(state: GameState, proposal: PlayProposal, action: PlayAction): string | undefined {
  const third = action.movements.find(m => m.runnerId === action.thirdOut?.runnerId);
  if (!action.scoringOrder.length || !TIMING_KINDS.includes(third?.outKind ?? 'force') || fixedAppealNullification(proposal, action)) return undefined;
  return JSON.stringify([state.version, state.view.outs, action.outcome, action.caughtKind, proposal.participants.map(p => [p.runner.id, p.from]), action.scoringOrder, action.outOrder,
    action.movements.map(({ rbi: _rbi, ...facts }) => facts)]);
}
function finishEdit(state: GameState, proposal: PlayProposal, old: ReviewDraft, action: PlayAction): ReviewDraft {
  const p = { ...proposal, outcome: action.outcome, award: action.award };
  const ordered = generatedFC(p, reconcileOrders(state, p, action));
  const reconciled = fixedAppealNullification(p, ordered) ? { ...ordered, thirdOut: { runnerId: ordered.thirdOut!.runnerId, countedRunIds: [] } } : ordered;
  const key = timingKey(state, p, reconciled);
  const { observedBeforeThirdOutIds: _observed, ...withoutObservation } = reconciled;
  const retained = key && key === old.timingAcknowledgment;
  const next = retained ? reconciled : withoutObservation;
  const result: ReviewDraft = { action: next, ...(retained ? { timingAcknowledgment: key } : {}),
    ...(old.displayOutcome && isThirdToFirstDP(next) ? { displayOutcome: old.displayOutcome } : {}) };
  return { ...result, validationError: reviewError(state, p, result) };
}
export function createReview(state: GameState, proposal: PlayProposal): ReviewDraft {
  // v0.5 speed: visible proposed causes (on the hit / legal tag-up) start confirmed; the scorer only changes exceptions.
  return acceptProposedCauses(state, proposal, finishEdit(state, proposal, { action: confirmationAction(proposal) }, confirmationAction(proposal)));
}
/** v0.5 Edit: start Review from the play exactly as saved (destinations, outs, catch, timing, note), with its batter id remapped to the new event. */
export function reviewFromSaved(state: GameState, proposal: PlayProposal, saved: PlayAction, savedId: string, eventId: string): ReviewDraft {
  const from = `${savedId}:b`, to = `${eventId}:b`, map = (id: string) => id === from ? to : id;
  const action: PlayAction = { ...saved, movements: saved.movements.map(m => ({ ...m, runnerId: map(m.runnerId) })), scoringOrder: saved.scoringOrder.map(map),
    ...(saved.outOrder ? { outOrder: saved.outOrder.map(map) } : {}), ...(saved.thirdOut ? { thirdOut: { runnerId: map(saved.thirdOut.runnerId), countedRunIds: saved.thirdOut.countedRunIds.map(map) } } : {}),
    ...(saved.observedBeforeThirdOutIds ? { observedBeforeThirdOutIds: saved.observedBeforeThirdOutIds.map(map) } : {}),
    ...(saved.fcAttempt ? { fcAttempt: { ...saved.fcAttempt, runnerId: map(saved.fcAttempt.runnerId) } } : {}) };
  const key = action.observedBeforeThirdOutIds ? timingKey(state, reviewProposal(proposal, { action }), action) : undefined;
  const draft: ReviewDraft = { action, ...(key ? { timingAcknowledgment: key } : {}) };
  return { ...draft, validationError: reviewError(state, proposal, draft) };
}
export function reviewDestination(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string, to: Destination): ReviewDraft {
  const p = reviewProposal(proposal, draft), before = draft.action.movements.find(m => m.runnerId === runnerId);
  if (!before || before.to === to) return draft;
  const edited = editDestination(state, p, draft.action, runnerId, to);
  if (edited === draft.action) return draft;
  const dp = groundForceDP(p, edited);
  const action = { ...edited, movements: edited.movements.map(m => {
    if (m.runnerId !== runnerId) return m;
    // Keep an observed cause when only the destination changes; a hold needs no cause.
    const actor = p.participants.find(a => a.runner.id === runnerId)!;
    const keepCause = before.advanceCause && m.to !== actor.from && causeChoices(p.outcome, actor, m).find(o => o.value === before.advanceCause)?.enabled;
    const next: Movement = { ...m, ...(keepCause ? { advanceCause: before.advanceCause } : {}),
      ...(m.to !== 'out' && before.advanceCause === 'error' && before.wouldBeOutAt ? { wouldBeOutAt: before.wouldBeOutAt } : {}) };
    if (!keepCause && m.advanceCause && m.to === actor.from) delete next.advanceCause;
    // v0.5 speed: a newly moving runner gets the visible proposed cause (on the hit / tag-up); batter extra bases still need throw or error.
    if (!next.advanceCause && ruleNeedsCause(p.outcome, actor, next)) { const cause = proposedCause(p, actor, next); if (cause) next.advanceCause = cause; }
    if (next.to !== 'out') delete next.appealKind;
    return { ...next, rbi: defaultRbi(state, p.outcome, next, dp) };
  }) };
  return finishEdit(state, proposal, draft, action);
}
export function reviewMovement(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string, changes: Partial<Movement>): ReviewDraft {
  return finishEdit(state, proposal, draft, { ...draft.action, movements: draft.action.movements.map(m => m.runnerId === runnerId ? { ...m, ...changes } : m) });
}
/** Inline cause confirmation; recomputes the default RBI intent for that crossing from the stat snapshot. */
export function reviewCause(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string, cause: AdvanceCause): ReviewDraft {
  const p = reviewProposal(proposal, draft), dp = groundForceDP(p, draft.action);
  return finishEdit(state, proposal, draft, { ...draft.action, movements: draft.action.movements.map(m => {
    if (m.runnerId !== runnerId) return m;
    const next: Movement = { ...m, advanceCause: cause }; if (cause !== 'error') delete next.wouldBeOutAt;
    return { ...next, rbi: defaultRbi(state, p.outcome, next, dp) };
  }) });
}
/** Unconfirmed causes on moving actors: the proposal is visible but is not an observation until confirmed. */
export function unconfirmedCauses(proposal: PlayProposal, draft: ReviewDraft): Participant[] {
  const p = reviewProposal(proposal, draft);
  return reviewRows(p).filter(actor => { const m = draft.action.movements.find(m => m.runnerId === actor.runner.id)!; return needsCause(p, actor, m) && !m.advanceCause; });
}
export function proposedCause(proposal: PlayProposal, actor: Participant, m: Movement): AdvanceCause | undefined {
  if (isCaught(proposal.outcome)) return 'tag-up';
  if (actor.from === 0) return undefined; // beyond the hit: throw vs error is an observation only the scorer can make
  return m.to === 'out' ? 'batted-ball' : 'batted-ball';
}
/** One explicit tap confirms every visible proposed cause (on hit / legal tag-up). Batter extra bases still need a choice. */
export function acceptProposedCauses(state: GameState, proposal: PlayProposal, draft: ReviewDraft): ReviewDraft {
  let next = draft;
  for (const actor of unconfirmedCauses(proposal, draft)) {
    const m = next.action.movements.find(m => m.runnerId === actor.runner.id)!, cause = proposedCause(reviewProposal(proposal, next), actor, m);
    if (cause) next = reviewCause(state, proposal, next, actor.runner.id, cause);
  }
  return next;
}
export function reviewTarget(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string): ReviewDraft {
  if (draft.action.outcome !== 'FC' || !proposal.participants.some(p => p.from > 0 && p.runner.id === runnerId)) return draft;
  return finishEdit(state, proposal, draft, { ...draft.action, fcAttempt: { runnerId, explanation: '' } });
}
export function reviewSequence(state: GameState, proposal: PlayProposal, draft: ReviewDraft, index: number, step: number): ReviewDraft {
  const p = reviewProposal(proposal, draft);
  if (!canReorderOut(p, draft.action, index, step)) return draft;
  const order = [...draft.action.outOrder!]; [order[index], order[index + step]] = [order[index + step], order[index]];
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
  if (isThirdToFirstDP(draft.action) && (outcome === 'groundout' || outcome === 'GIDP')) {
    return { ...draft, displayOutcome: outcome === 'GIDP' ? 'GIDP' : undefined };
  }
  if (outcome === draft.action.outcome) return draft;
  const fresh = confirmationAction(proposePlay(state, outcome, eventId));
  const freshP = { ...proposal, outcome, award: fresh.award };
  const fixedAward = ['BB', 'HR', 'HRI'].includes(outcome);
  const movements = fresh.movements.map(m => {
    const actor = proposal.participants.find(p => p.runner.id === m.runnerId)!;
    const observed = draft.action.movements.find(old => old.runnerId === m.runnerId)!;
    if (fixedAward) return m;
    if (actor.from === 0 && ['caught', 'strikeout', 'infield-fly', 'batter-before-first', 'ruling'].includes(m.outKind ?? '')) return m;
    if (actor.from === 0 && ['caught', 'strikeout', 'infield-fly', 'batter-before-first', 'ruling'].includes(observed.outKind ?? '')) return m;
    const kept = { ...observed };
    if (kept.advanceCause && !causeChoices(outcome, actor, kept).find(o => o.value === kept.advanceCause)?.enabled) delete kept.advanceCause;
    return { ...kept, rbi: defaultRbi(state, outcome, kept, false) };
  });
  void freshP;
  return finishEdit(state, proposal, draft, { ...fresh, movements, outOrder: fixedAward ? fresh.outOrder : draft.action.outOrder, ...(draft.action.note ? { note: draft.action.note } : {}) });
}
export function reviewHit(state: GameState, proposal: PlayProposal, draft: ReviewDraft, outcome: Outcome): ReviewDraft {
  if (!hitCreditOptions(reviewProposal(proposal, draft), draft.action).find(o => o.value === outcome)?.enabled) return draft;
  return finishEdit(state, proposal, draft, { ...draft.action, outcome });
}
/** Fly / line / pop and who caught it. A pop-up defaults to an infield catch; fly and line default to the outfield (sacrifice-fly eligible). */
export function reviewCaught(state: GameState, proposal: PlayProposal, draft: ReviewDraft, changes: { caughtKind?: CaughtKind; caughtBy?: CaughtBy }): ReviewDraft {
  if (!isCaught(draft.action.outcome)) return draft;
  const caughtKind = changes.caughtKind ?? draft.action.caughtKind ?? 'fly';
  const caughtBy = changes.caughtBy ?? (changes.caughtKind ? (changes.caughtKind === 'pop' ? 'infield' : 'outfield') : draft.action.caughtBy ?? 'outfield');
  const next = finishEdit(state, proposal, draft, { ...draft.action, caughtKind, caughtBy });
  // Sacrifice-fly RBI is fixed; an infield catch makes RBI an editable judgment again (default YES).
  return sacFlyEligible(state.view.outs ?? 0, next.action, sacFlyRuleOf(state.config)) ? finishEdit(state, proposal, next, { ...next.action, movements: next.action.movements.map(m => m.to === 'home' ? { ...m, rbi: true } : m) }) : next;
}
export type CaughtOutChoice = 'thrown-out' | AppealKind;
export const CAUGHT_OUT_LABELS: Record<CaughtOutChoice, { label: string; help: string }> = {
  'thrown-out': { label: 'Thrown out advancing', help: 'Tagged up, tried for the next base and was tagged out (a time play).' },
  'doubled-off': { label: 'Doubled off', help: 'Could not get back to the base before the throw beat them after the catch.' },
  'left-early': { label: 'Left early · appeal', help: 'Left the base before the catch; called out on the defence’s appeal.' },
};
/** Which caught-ball runner-out descriptions apply to this runner, and which one is selected. */
export function caughtOutOptions(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string): { value: CaughtOutChoice; enabled: boolean; selected: boolean; reason: string }[] {
  const p = reviewProposal(proposal, draft), actor = p.participants.find(a => a.runner.id === runnerId);
  if (!actor || actor.from === 0 || !isCaught(p.outcome)) return [];
  const m = draft.action.movements.find(x => x.runnerId === runnerId)!;
  const outOk = !!destinationOptions(state, p, actor).find(o => o.value === 'out')?.enabled;
  return (['thrown-out', 'doubled-off', 'left-early'] as const).map(value => ({ value, enabled: outOk, reason: outOk ? '' : 'No out remains for this runner on this play.',
    selected: m.to === 'out' && (value === 'thrown-out' ? m.outKind === 'tag' : m.outKind === 'appeal' && m.appealKind === value) }));
}
/** One tap: mark an existing runner out after the catch, in plain softball terms. */
export function reviewCaughtOut(state: GameState, proposal: PlayProposal, draft: ReviewDraft, runnerId: string, choice: CaughtOutChoice): ReviewDraft {
  const actor = proposal.participants.find(a => a.runner.id === runnerId);
  if (!actor || actor.from === 0 || !isCaught(draft.action.outcome) || !caughtOutOptions(state, proposal, draft, runnerId).find(o => o.value === choice)?.enabled) return draft;
  const out = reviewDestination(state, proposal, draft, runnerId, 'out');
  if (out.action.movements.find(m => m.runnerId === runnerId)?.to !== 'out') return draft;
  const from = actor.from as Base, next: Destination = from === 3 ? 'home' : (from + 1) as Base;
  const movement: Movement = choice === 'thrown-out' ? { runnerId, to: 'out', outKind: 'tag', outAt: next as Base | 'home', rbi: false } : { runnerId, to: 'out', outKind: 'appeal', outAt: from, appealKind: choice, rbi: false };
  return finishEdit(state, proposal, out, { ...out.action, movements: out.action.movements.map(m => m.runnerId === runnerId ? movement : m) });
}
export function reviewNote(state: GameState, proposal: PlayProposal, draft: ReviewDraft, note: string): ReviewDraft {
  const { note: _note, ...action } = draft.action;
  return finishEdit(state, proposal, draft, { ...action, ...(note ? { note: note.slice(0, 300) } : {}) });
}
export function reviewRuling(state: GameState, proposal: PlayProposal, draft: ReviewDraft, changes: { note?: string; countEffect?: CountEffect }): ReviewDraft {
  if (draft.action.outcome !== 'XFR') return draft;
  const current = draft.action.ruling ?? { note: '', countEffect: undefined as unknown as CountEffect };
  const ruling = { ...current, ...changes, note: (changes.note ?? current.note).slice(0, 300) };
  return finishEdit(state, proposal, draft, { ...draft.action, ruling });
}
export function reviewOverride(state: GameState, proposal: PlayProposal, draft: ReviewDraft, note: string): ReviewDraft {
  if (draft.action.outcome !== 'HR' || draft.action.umpireOverride === undefined) return draft;
  return finishEdit(state, proposal, draft, { ...draft.action, umpireOverride: note.slice(0, 300) });
}
export interface SequenceChoice { id: string; label: string; draft: ReviewDraft; error: string | null }
export function dpChoices(state: GameState, proposal: PlayProposal, draft: ReviewDraft): SequenceChoice[] {
  const { outcome } = draft.action;
  const batter = proposal.participants.find(p => p.from === 0), runner = proposal.participants.find(p => p.from === 1);
  const second = proposal.participants.find(p => p.from === 2);
  if (!batter || !runner || (state.view.outs ?? 0) >= 2) return [];
  const thirdToFirst = second && proposal.participants.length === 3 && (outcome === 'groundout' || outcome === 'GIDP');
  const choices: SequenceChoice[] = [];
  if (outcome === 'GIDP' || (thirdToFirst && isThirdToFirstDP(draft.action))) {
    for (const id of ['conventional', 'reverse'] as const) {
      const action: PlayAction = { ...draft.action, outcome: 'GIDP', outOrder: id === 'conventional' ? [runner.runner.id, batter.runner.id] : [batter.runner.id, runner.runner.id],
        movements: draft.action.movements.map(m => {
          if (m.runnerId === runner.runner.id) return { runnerId: m.runnerId, to: 'out', outAt: 2, outKind: id === 'conventional' ? 'force' : 'tag', rbi: false };
          if (m.runnerId === batter.runner.id) return { runnerId: m.runnerId, to: 'out', outAt: 1, outKind: 'batter-before-first', rbi: false };
          if (outcome === 'groundout' && m.runnerId === second?.runner.id) return { runnerId: m.runnerId, to: 2, rbi: false };
          return { ...m, rbi: false };
        }) };
      const next = finishEdit(state, proposal, draft, action);
      choices.push({ id, label: id === 'conventional' ? `${runner.label}: force at 2B → batter before first` : `Batter before first → ${runner.label}: tag at 2B (force removed)`, draft: next, error: validatePlayRules(state, reviewProposal(proposal, next), next.action) });
    }
  }
  if (thirdToFirst) {
    const action: PlayAction = { ...draft.action, outcome: 'groundout', outOrder: [second.runner.id, batter.runner.id], movements: [
      { runnerId: batter.runner.id, to: 'out', outAt: 1, outKind: 'batter-before-first', rbi: false },
      { runnerId: second.runner.id, to: 'out', outAt: 3, outKind: 'force', rbi: false },
      { runnerId: runner.runner.id, to: 2, rbi: false },
    ] };
    const next = isThirdToFirstDP(draft.action) && !draft.validationError ? draft : finishEdit(state, proposal, outcome === 'GIDP' ? { ...draft, displayOutcome: 'GIDP' } : draft, action);
    choices.push({ id: 'third-to-first', label: `Third to first · ${second.label}: force at 3B → batter before first; ${runner.label} safe at 2B`, draft: next, error: next.validationError ?? null });
  }
  return choices;
}
export function selectDP(state: GameState, proposal: PlayProposal, draft: ReviewDraft, id: string): ReviewDraft {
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
  const p = reviewProposal(proposal, draft), key = timingKey(state, p, draft.action), a = draft.action;
  const unsupportedAppeal = p.participants.some(actor => a.movements.some(m => m.runnerId === actor.runner.id && m.to === 'out' && m.outKind === 'appeal' && m.outAt !== actor.from));
  const missing = unconfirmedCauses(proposal, draft);
  return namedConflict(p, a)
    ?? (unsupportedAppeal ? 'Only retouch appeals at the runner’s source base are supported; missed-base and other appeals are unsupported.' : null)
    ?? (a.outcome === 'XFR' && !a.ruling?.note?.trim() ? 'Record the umpire’s decision for this fence ruling.' : null)
    ?? (a.outcome === 'XFR' && !a.ruling?.countEffect ? 'Choose the fence-count effect (or unresolved).' : null)
    ?? (a.umpireOverride !== undefined && !a.umpireOverride.trim() ? 'Record the umpire’s confirmation for this fence HR.' : null)
    ?? (missing.length ? `Choose cause: ${missing.map(m => m.label.replace(/ · .*$/, '')).join(', ')}.` : null)
    ?? (key && key !== draft.timingAcknowledgment ? 'Choose actual crossing timing before saving.' : null)
    ?? validatePlayRules(state, p, a);
}
export interface CreditPreview { crossed: number; credited: number; outs: number; rbi: number; hitBases: number; creditedRunIds: readonly string[]; summary: string; pendingStats: boolean; sacFly: boolean }
export function reviewPreview(state: GameState, proposal: PlayProposal, draft: ReviewDraft, eventId: string): CreditPreview | null {
  if (reviewError(state, proposal, draft)) return null;
  const result = transition(state, { ...draft.action, eventId, expectedVersion: state.version, at: '2000-01-01T00:00:00Z' });
  if (!result.ok) return null;
  const ids = result.state.view.creditedRuns[eventId] ?? [], crossed = draft.action.scoringOrder.length;
  const before = state.view.stats[draft.action.batterId], after = result.state.view.stats[draft.action.batterId];
  const reasons: string[] = [];
  const third = draft.action.movements.find(m => m.runnerId === draft.action.thirdOut?.runnerId);
  const timingEligible = third ? (TIMING_KINDS.includes(third.outKind ?? 'force') ? draft.action.thirdOut!.countedRunIds.length : 0) : crossed;
  const appealLimit = third?.outKind === 'appeal' ? appealCreditLimit(reviewProposal(proposal, draft), draft.action) : crossed;
  if (third?.outKind === 'appeal' && appealLimit < crossed) reasons.push('preceding runner retouch appeal nullifies following runs');
  if (timingEligible < Math.min(crossed, appealLimit)) reasons.push(`third out ${kindLabel(third?.outKind).toLowerCase()}`);
  const g = state.config.league.gameplay, fenceExempt = draft.action.outcome === 'HR';
  const cap = fenceExempt && g.fence.capException ? null : capFor(state.config, state.view);
  const afterCap = Math.min(timingEligible, cap === null ? timingEligible : Math.max(0, cap - state.view.halfRuns));
  if (afterCap < timingEligible) reasons.push('inning cap');
  const walkoff = state.config.side === 'home' && state.view.half === 'bottom' && state.view.inning >= state.view.control.finalInning && !(fenceExempt && g.fence.walkoffException);
  if (walkoff && Math.max(0, state.view.score.opponent - state.view.score.us + 1) < afterCap) reasons.push('winning run limit');
  const hitBases = after.TB - before.TB;
  if (HIT_BASES[draft.action.outcome] && hitBases < HIT_BASES[draft.action.outcome]!) reasons.push(`winning hit credited ${hitBases}B`);
  if (groundForceDP(reviewProposal(proposal, draft), draft.action)) reasons.push('No RBI · force DP');
  const pendingStats = result.state.view.pending.length > state.view.pending.length;
  const sacFly = after.SF > before.SF;
  if (sacFly) reasons.push('SACRIFICE FLY (no AB)');
  else if (isCaught(draft.action.outcome) && ids.length && draft.action.caughtBy === 'infield' && sacFlyRuleOf(state.config) === 'outfield' && (state.view.outs ?? 0) < 2) reasons.push('infield catch: AB, not a sac fly');
  return { crossed, credited: ids.length, outs: (result.state.view.outs ?? 0) - (state.view.outs ?? 0), creditedRunIds: ids, rbi: after.RBI - before.RBI, hitBases, pendingStats, sacFly,
    summary: `Crossed ${crossed} · Credited ${ids.length}${reasons.length ? ` · ${reasons.join(' · ')}` : ''}` };
}
export function needsReachedObservation(proposal: PlayProposal, actor: Participant, m: Movement, action: PlayAction): boolean {
  return actor.from > 0 && m.to === 'out' && ['force', 'tag'].includes(m.outKind ?? '') && baseNumber(m.outAt) === actor.from + 1
    && Array.from({ length: actor.from }, (_, i) => i + 1).every(base => proposal.participants.some(p => p.from === base))
    && (forceActive(proposal, actor, action.movements, action.outOrder ?? []) || !!HIT_BASES[proposal.outcome]);
}
