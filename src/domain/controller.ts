import type { GameState, Movement, Destination, PlayProposal, ThirdOut, PlayAction } from './types.ts';
import { baseNumber, defaultRbi, destinationOptions, groundForceDP, HIT_BASES, isCaught, outKindOptions, requiredBatterKind, TIMING_KINDS, validatePlayRules } from './rules.ts';

export function confirmationAction(proposal: PlayProposal): PlayAction {
  return { type: 'play', outcome: proposal.outcome, batterId: proposal.batterId, movements: proposal.movements,
    scoringOrder: proposal.scoringOrder, outOrder: proposal.outOrder ?? [], ...(proposal.thirdOut ? { thirdOut: proposal.thirdOut } : {}),
    ...(proposal.fcAttempt ? { fcAttempt: { ...proposal.fcAttempt } } : {}), ...(proposal.caughtKind ? { caughtKind: proposal.caughtKind } : {}), ...(proposal.caughtBy ? { caughtBy: proposal.caughtBy } : {}),
    ...(proposal.award ? { award: proposal.award } : {}), ...(proposal.elected ? { elected: true as const } : {}),
    ...(proposal.umpireOverride !== undefined ? { umpireOverride: proposal.umpireOverride } : {}), ...(proposal.ruling ? { ruling: { ...proposal.ruling } } : {}) };
}
export function reconcileOrders(state: GameState, proposal: PlayProposal, action: PlayAction): PlayAction {
  const outIds = action.movements.filter(m => m.to === 'out').map(m => m.runnerId);
  const old = action.outOrder ?? [];
  const outOrder = [...old.filter(id => outIds.includes(id)), ...outIds.filter(id => !old.includes(id))];
  const scoringOrder = proposal.participants.filter(p => action.movements.find(m => m.runnerId === p.runner.id)?.to === 'home').sort((a, b) => b.from - a.from).map(p => p.runner.id);
  const needsThird = outIds.length > 0 && (state.view.outs ?? 0) + outIds.length === 3;
  const thirdId = outOrder.at(-1)!;
  const thirdMovement = action.movements.find(m => m.runnerId === thirdId);
  let thirdOut: ThirdOut | undefined;
  if (needsThird) thirdOut = { runnerId: thirdId, countedRunIds: TIMING_KINDS.includes(thirdMovement?.outKind ?? 'force') && action.thirdOut?.runnerId === thirdId ? action.thirdOut.countedRunIds.filter(id => scoringOrder.includes(id)) : [] };
  const { thirdOut: _previous, ...rest } = action;
  const reconciled: PlayAction = { ...rest, outOrder, scoringOrder, ...(thirdOut ? { thirdOut } : {}) };
  return groundForceDP(proposal, reconciled) ? { ...reconciled, movements: reconciled.movements.map(m => ({ ...m, rbi: false })) } : reconciled;
}
export function editDestination(state: GameState, proposal: PlayProposal, action: PlayAction, runnerId: string, to: Destination): PlayAction {
  const actor = proposal.participants.find(p => p.runner.id === runnerId);
  if (!actor || !destinationOptions(state, proposal, actor).find(o => o.value === to)?.enabled) return action;
  let movement: Movement = { runnerId, to, rbi: false };
  if (to === 'out') {
    const fixed = actor.from === 0 ? requiredBatterKind(proposal.outcome) : undefined;
    const hit = HIT_BASES[proposal.outcome] ?? 0;
    if (proposal.outcome === 'XFR') movement = { ...movement, outKind: 'ruling', outAt: actor.from === 0 ? 1 : actor.from as 1 | 2 | 3 };
    else {
      const outAt = fixed ? 1 : actor.from === 0 ? Math.max(1, hit + 1) : actor.from + 1;
      movement = { ...movement, outAt: outAt >= 4 ? 'home' : outAt as 1 | 2 | 3, outKind: fixed ?? 'tag', ...(actor.from === 0 && hit ? { advanceCause: 'batted-ball' as const } : {}) };
      const provisional = action.movements.map(m => m.runnerId === runnerId ? movement : m);
      const order = [...(action.outOrder ?? []).filter(id => provisional.some(m => m.runnerId === id && m.to === 'out')), ...(!action.outOrder?.includes(runnerId) ? [runnerId] : [])];
      if (!fixed && outKindOptions(proposal, actor, provisional, order).find(o => o.value === 'force')?.enabled) movement.outKind = 'force';
    }
  } else if (actor.from > 0 && isCaught(proposal.outcome) && baseNumber(to) > actor.from) movement.advanceCause = 'tag-up';
  const reconciled = reconcileOrders(state, proposal, { ...action, movements: action.movements.map(m => m.runnerId === runnerId ? movement : m) });
  const dp = groundForceDP(proposal, reconciled);
  return { ...reconciled, movements: reconciled.movements.map(m => m.runnerId === runnerId ? { ...m, rbi: defaultRbi(state, proposal.outcome, m, dp) } : m) };
}
export function confirmationError(state: GameState, proposal: PlayProposal, action: PlayAction): string | null {
  return validatePlayRules(state, proposal, action);
}
