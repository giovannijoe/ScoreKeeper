import type { Base, Destination, Eligibility, GameState, Movement, OutBase, OutKind, Outcome, Participant, PlayProposal, Action } from './types.ts';

export const PRIMARY_OUTCOMES: readonly Outcome[] = ['1B', '2B', '3B', 'HR', 'BB', 'airout', 'groundout', 'K', 'SF', 'GIDP', 'FC', 'ROE'];
export const HIT_BASES: Partial<Record<Outcome, number>> = { '1B': 1, '2B': 2, '3B': 3, HR: 4 };
export const isLegacy = (state: GameState) => state.config.policy.sacrifices === 'ordinary-at-bat';
export const baseNumber = (base: Destination | undefined): number => base === 'home' ? 4 : typeof base === 'number' ? base : -1;
export const isCaught = (outcome: Outcome) => outcome === 'airout' || outcome === 'SF';
export const isGround = (outcome: Outcome) => ['groundout', 'FC', 'ROE', 'GIDP'].includes(outcome);
export function availableActions(state: GameState): Eligibility<Outcome>[] {
  const v = state.view;
  const ours = state.config.side === 'away' ? v.half === 'top' : v.half === 'bottom';
  const blocked = isLegacy(state) ? 'Legacy v0.1 game is read-only; export and start a new v0.2 game.' : !ours || v.status !== 'active' || v.stopReason ? 'Not an open team batting half.' : Object.values(v.bases).some(r => r?.playerId === state.config.roster[v.battingIndex].id) ? 'Current batter is already on base; substitutions are unsupported.' : '';
  return [...PRIMARY_OUTCOMES, 'IFF' as const].map(value => {
    let reason = blocked;
    if (!reason && value === 'FC' && !Object.keys(v.bases).length) reason = 'FC needs an existing runner the defense attempted to retire; a force is not required.';
    if (!reason && value === 'SF' && (v.outs ?? 0) >= 2) reason = 'A sacrifice fly requires fewer than two outs before the play.';
    if (!reason && value === 'SF' && !Object.keys(v.bases).length) reason = 'SF needs an existing runner who tags up and actually scores.';
    if (!reason && value === 'GIDP' && (v.outs ?? 0) >= 2) reason = 'A ground force double play needs two outs available.';
    if (!reason && value === 'GIDP' && !v.bases[1]) reason = 'GIDP needs a force chain beginning at first; use Ground out for other ground double plays.';
    if (!reason && value === 'IFF' && ((v.outs ?? 0) >= 2 || !v.bases[1] || !v.bases[2])) reason = 'Infield fly requires fewer than two outs and runners on first and second (or loaded).';
    return { value, enabled: !reason, reason };
  });
}
export function requiredBatterKind(outcome: Outcome): OutKind | undefined {
  if (isCaught(outcome)) return 'caught';
  if (outcome === 'K') return 'strikeout';
  if (outcome === 'IFF') return 'infield-fly';
  if (outcome === 'groundout' || outcome === 'GIDP') return 'batter-before-first';
}
export function walkDestination(list: readonly Participant[], actor: Participant): Destination {
  const occupied = new Set(list.map(p => p.from));
  const forced = actor.from === 0 || (actor.from >= 1 && Array.from({ length: actor.from }, (_, i) => i + 1).every(b => occupied.has(b as Base)));
  const to = actor.from + (forced ? 1 : 0);
  return to === 4 ? 'home' : to as Base;
}
export function forceActive(proposal: PlayProposal, actor: Participant, movements: readonly Movement[], outOrder: readonly string[]): boolean {
  if (!isGround(proposal.outcome) || actor.from === 0) return false;
  if (!Array.from({ length: actor.from }, (_, i) => i + 1).every(base => proposal.participants.some(p => p.from === base))) return false;
  const index = outOrder.indexOf(actor.runner.id);
  if (index < 0) return false;
  return !proposal.participants.some(p => p.from < actor.from && movements.find(m => m.runnerId === p.runner.id)?.to === 'out' && outOrder.indexOf(p.runner.id) < index);
}
export function outKindOptions(proposal: PlayProposal, actor: Participant, movements: readonly Movement[], outOrder: readonly string[]): Eligibility<OutKind>[] {
  const movement = movements.find(m => m.runnerId === actor.runner.id);
  const fixed = actor.from === 0 ? requiredBatterKind(proposal.outcome) : undefined;
  return (['batter-before-first', 'caught', 'strikeout', 'infield-fly', 'force', 'tag', 'appeal'] as const).map(value => {
    let reason = '';
    if (fixed && value !== fixed) reason = `This batter is retired as ${fixed}.`;
    else if (actor.from !== 0 && ['batter-before-first', 'caught', 'strikeout', 'infield-fly'].includes(value)) reason = 'That classification only retires the batter.';
    else if (!fixed && actor.from === 0 && !['tag'].includes(value)) reason = 'The batter reached safely; only a subsequent tag out is supported.';
    else if (value === 'force' && !forceActive(proposal, actor, movements, outOrder)) reason = 'No continuous force chain remains at this point in the out order.';
    else if (value === 'force' && movement?.forceBaseReached) reason = 'Reaching the awarded force base removes the force.';
    else if (value === 'force' && baseNumber(movement?.outAt) !== actor.from + 1) reason = 'A force out must occur at the next forced base.';
    else if (value === 'tag' && forceActive(proposal, actor, movements, outOrder) && baseNumber(movement?.outAt) === actor.from + 1 && !movement?.forceBaseReached) reason = 'At the forced base this is a force until that base was already reached.';
    else if (value === 'tag' && actor.from > 0 && HIT_BASES[proposal.outcome] && baseNumber(movement?.outAt) === actor.from + 1 && !movement?.forceBaseReached && Array.from({ length: actor.from }, (_, i) => i + 1).every(b => proposal.participants.some(p => p.from === b))) reason = 'An initial force out cannot be relabeled as a tag on a hit. Confirm the base was already reached or reclassify FC.';
    else if (value === 'appeal' && !isCaught(proposal.outcome)) reason = 'Only explicit tag-up appeals after a catch are supported. Other appeals/interference are unsupported.';
    else if (['BB', 'HR', 'K'].includes(proposal.outcome) && actor.from !== 0) reason = 'This outcome does not support existing-runner outs.';
    return { value, enabled: !reason, reason };
  });
}
export function outAtOptions(proposal: PlayProposal, actor: Participant, movement: Movement): Eligibility<OutBase>[] {
  return ([1, 2, 3, 'home'] as const).map(value => {
    let reason = '';
    const n = baseNumber(value), hit = HIT_BASES[proposal.outcome];
    if (movement.outKind === 'force' && n !== actor.from + 1) reason = 'Only the next forced base can be a force out.';
    else if (actor.from === 0 && requiredBatterKind(proposal.outcome) && n !== 1) reason = 'The batter out is recorded at first / catch, not as an advanced runner.';
    else if (actor.from === 0 && hit && n <= hit) reason = 'A hit requires reaching its credited base before being tagged attempting the next base.';
    else if (actor.from !== 0 && n < actor.from) reason = 'Backward out locations are not supported.';
    else if (actor.from > 0 && hit === 3 && value === 'home') reason = 'A preceding runner out at home prevents triple credit; reclassify the hit.';
    else if (actor.from === 1 && hit === 2 && value === 3) reason = 'Runner from first out at third prevents double credit; reclassify as single plus throw advance.';
    else if (actor.from > 0 && hit && n === actor.from + 1 && !movement.forceBaseReached && Array.from({ length: actor.from }, (_, i) => i + 1).every(b => proposal.participants.some(p => p.from === b))) reason = 'An initial force out cannot be credited as a hit. Confirm base already reached for a later tag, or reclassify FC.';
    return { value, enabled: !reason, reason };
  });
}
function structuralDestinations(proposal: PlayProposal, actor: Participant): Destination[] {
  if (proposal.outcome === 'HR') return ['home'];
  if (proposal.outcome === 'BB') return [walkDestination(proposal.participants, actor)];
  if (actor.from === 0 && requiredBatterKind(proposal.outcome)) return ['out'];
  if (actor.from !== 0 && proposal.outcome === 'K') return [actor.from];
  const minimum = actor.from === 0 ? HIT_BASES[proposal.outcome] ?? 1 : actor.from;
  return ([1, 2, 3, 'home', 'out'] as const).filter(to => to === 'out' || baseNumber(to) >= minimum);
}
function positionsPossible(proposal: PlayProposal, destinations: readonly Destination[], outsRemaining: number): boolean {
  if (destinations.filter(to => to === 'out').length > outsRemaining) return false;
  const ordered = proposal.participants.map((p, i) => ({ p, to: destinations[i] })).sort((a, b) => a.p.from - b.p.from);
  for (let i = 0; i < ordered.length; i++) for (let j = i + 1; j < ordered.length; j++) {
    const trailing = ordered[i], leading = ordered[j];
    if (leading.to === 'out') continue;
    const t = trailing.to === 'out' ? trailing.p.from === 0 ? HIT_BASES[proposal.outcome] ?? -1 : -1 : baseNumber(trailing.to);
    const l = baseNumber(leading.to);
    if (t >= l && !(trailing.to === 'home' && leading.to === 'home')) return false;
  }
  return true;
}
export function destinationOptions(state: GameState, proposal: PlayProposal, actor: Participant): Eligibility<Destination>[] {
  const index = proposal.participants.indexOf(actor);
  return ([1, 2, 3, 'home', 'out'] as const).map(value => {
    let feasible = false;
    const choices = proposal.participants.map((p, i) => {
      const destinations: Destination[] = isCaught(proposal.outcome) && (state.view.outs ?? 0) === 2 && p.from > 0 ? [p.from as Base] : structuralDestinations(proposal, p);
      return i === index ? destinations.filter(to => to === value) : destinations;
    });
    const search = (i: number, destinations: Destination[]) => {
      if (feasible) return;
      if (i === choices.length) { feasible = positionsPossible(proposal, destinations, 3 - (state.view.outs ?? 0)); return; }
      for (const to of choices[i]) search(i + 1, [...destinations, to]);
    };
    search(0, []);
    return { value, enabled: feasible, reason: feasible ? '' : 'Incompatible with this outcome, hit credit, remaining outs or preceding-runner order (even if other runners are edited).' };
  });
}
export type PlayAction = Extract<Action, { type: 'play' }>;
export function validatePlayRules(state: GameState, proposal: PlayProposal, action: PlayAction): string | null {
  const fail = (condition: unknown, message: string) => condition ? null : message;
  const availability = availableActions(state).find(a => a.value === action.outcome);
  if (!availability?.enabled) return availability?.reason ?? 'Unknown or legacy-only batting outcome.';
  const list = proposal.participants;
  if (action.note !== undefined && (typeof action.note !== 'string' || action.note.length > 300)) return 'Play note must be text of at most 300 characters.';
  if (!Array.isArray(action.movements) || action.movements.length !== list.length) return 'Confirm EVERY participant destination.';
  const ids = action.movements.map(m => m?.runnerId);
  if (new Set(ids).size !== list.length || !ids.every(id => list.some(p => p.runner.id === id))) return 'Unknown or duplicate runner.';
  const outs = action.movements.filter(m => m.to === 'out');
  const order = action.outOrder ?? [];
  if (!Array.isArray(order) || order.length !== outs.length || new Set(order).size !== order.length || !order.every(id => outs.some(m => m.runnerId === id))) return 'Out order must contain every out exactly once.';
  if ((state.view.outs ?? 0) + outs.length > 3) return 'A fourth out is not allowed.';
  if (isCaught(action.outcome) || action.outcome === 'IFF') {
    if (order[0] !== list[0].runner.id) return 'The catch / infield-fly batter retirement must precede subsequent runner outs.';
  }
  if (action.caughtKind !== undefined && (!isCaught(action.outcome) || !['fly', 'line'].includes(action.caughtKind))) return 'Fly/line coding only belongs to a caught out.';
  if (action.outcome === 'SF' && !['fly', 'line'].includes(action.caughtKind ?? '')) return 'SF needs a qualifying outfield air catch; dropped-fly sacrifice variants are unsupported.';
  if (action.outcome === 'FC') {
    if (!action.fcAttempt || !list.some(p => p.from > 0 && p.runner.id === action.fcAttempt?.runnerId) || typeof action.fcAttempt.explanation !== 'string' || !action.fcAttempt.explanation.trim() || action.fcAttempt.explanation.length > 300) return 'FC requires an existing target runner and scorer explanation, including failed attempts with no out.';
    const batterMove = action.movements.find(m => m.runnerId === list[0].runner.id)!;
    if (batterMove.to === 'out' && batterMove.outKind !== 'tag') return 'FC means the batter reached safely before any later tag out.';
  } else if (action.fcAttempt !== undefined) return 'A fielders-choice explanation belongs only to FC.';
  const hits = HIT_BASES[action.outcome];
  for (const trailing of list) {
    const movement = action.movements.find(m => m.runnerId === trailing.runner.id)!;
    if (movement.to !== 'out' || !['tag', 'force'].includes(movement.outKind ?? '')) continue;
    for (const leading of list.filter(p => p.from > trailing.from)) {
      const leadMove = action.movements.find(m => m.runnerId === leading.runner.id)!;
      if (leadMove.to === 'out') continue;
      if (baseNumber(movement.outAt) > baseNumber(leadMove.to)) return 'A trailing runner cannot be tagged farther along than a preceding runner who remains behind on base.';
    }
  }
  for (const actor of list) {
    const m = action.movements.find(item => item.runnerId === actor.runner.id)!;
    if (typeof m.rbi !== 'boolean') return 'Every participant needs an explicit RBI value.';
    if (!destinationOptions(state, proposal, actor).find(o => o.value === m.to)?.enabled) return 'Impossible destination for this outcome / preceding runners.';
    if (m.to !== 'home' && m.rbi) return 'RBI only belongs to a counted home crossing.';
    if (m.forceBaseReached !== undefined && typeof m.forceBaseReached !== 'boolean') return 'Force-base confirmation must be boolean.';
    if (m.advanceCause !== undefined && !['batted-ball', 'tag-up', 'throw', 'error'].includes(m.advanceCause)) return 'Unknown advancement cause.';
    if (m.to === 'out') {
      if (!outAtOptions(proposal, actor, m).find(o => o.value === m.outAt)?.enabled) return 'Invalid out location / credited hit base.';
      if (!outKindOptions(proposal, actor, action.movements, order).find(o => o.value === m.outKind)?.enabled) return 'Invalid out classification: no force remains or this outcome cannot produce that out.';
      if (m.forceBaseReached && m.outKind !== 'tag') return 'A previously reached force base applies only to a later tag out.';
      if (hits && m.outKind === 'force') return 'A hit cannot coexist with an initial-batted-ball force out; classify FC, not a hit.';
    } else if (m.outKind !== undefined || m.outAt !== undefined || m.forceBaseReached !== undefined) return 'Out metadata belongs only to outs.';
    const fixed = actor.from === 0 ? requiredBatterKind(action.outcome) : undefined;
    if (fixed && (m.to !== 'out' || m.outKind !== fixed)) return `The batter must be recorded as ${fixed}.`;
    if (actor.from === 0 && hits && action.outcome !== 'HR') {
      const final = m.to === 'out' ? baseNumber(m.outAt) : baseNumber(m.to);
      if (m.to !== 'out' && final > hits && !['throw', 'error'].includes(m.advanceCause ?? '')) return 'Safe advancement beyond the credited hit requires an explicit throw or error cause.';
      if (m.to === 'out' && !['batted-ball', 'throw', 'error'].includes(m.advanceCause ?? '')) return 'Confirm the cause of the tag attempt beyond the credited hit.';
    }
    if (m.wouldBeOutAt !== undefined && (actor.from === 0 || m.to === 'out' || ![1, 2, 3, 'home'].includes(m.wouldBeOutAt) || m.advanceCause !== 'error')) return 'Error-saved out location needs an existing safe runner and an explicit error cause.';
    const initialForce = actor.from > 0 && Array.from({ length: actor.from }, (_, i) => i + 1).every(base => list.some(p => p.from === base));
    if (hits && initialForce && ((m.to === 'out' && baseNumber(m.outAt) === actor.from + 1 && !m.forceBaseReached) || baseNumber(m.wouldBeOutAt) === actor.from + 1)) return 'A hit cannot disguise an initial force out (or force out prevented by error) as a tag. Reclassify FC / ROE.';
    if (actor.from > 0 && hits === 3 && ((m.to === 'out' && m.outAt === 'home') || m.wouldBeOutAt === 'home')) return 'No triple credit when a preceding runner is put out at home (or saved there by error) on this batted play. Reclassify the hit and mark batter advance on throw; later separate-play tags use the between-play control.';
    if (actor.from === 1 && hits === 2 && ((m.to === 'out' && m.outAt === 3) || m.wouldBeOutAt === 3)) return 'No double credit when the runner from first is put out at third (or saved there by error) on this batted play. Reclassify as a single plus advance on throw.';
    if (actor.from > 0 && isCaught(action.outcome) && (m.to === 'home' || baseNumber(m.to) > actor.from) && m.advanceCause !== 'tag-up') return 'Advancing after a catch requires explicit legal tag-up confirmation.';
    if (action.outcome === 'GIDP' && m.rbi) return 'No RBI is credited on a grounded force double play, including its reverse order.';
    if (action.outcome === 'HR' && !m.rbi) return 'Over-fence HR credits all eligible runners and RBIs; penalty variants are unsupported.';
    if (action.outcome === 'BB') {
      if (m.to !== walkDestination(list, actor)) return 'Slowpitch BB is a dead-ball exact one-base forced award: no extra advances or outs.';
      if (m.rbi && !(actor.from === 3 && m.to === 'home')) return 'Walk RBI is only possible for a forced-home runner.';
    }
  }
  if (!positionsPossible(proposal, list.map(p => action.movements.find(m => m.runnerId === p.runner.id)!.to), 3 - (state.view.outs ?? 0))) return 'Runners cannot share a base or pass a preceding runner who remains on base.';
  const home = action.movements.filter(m => m.to === 'home').map(m => m.runnerId);
  if (!Array.isArray(action.scoringOrder) || action.scoringOrder.length !== home.length || new Set(action.scoringOrder).size !== home.length || !action.scoringOrder.every(id => home.includes(id))) return 'Crossing order must contain every home crossing exactly once.';
  for (let i = 1; i < action.scoringOrder.length; i++) {
    const a = list.find(p => p.runner.id === action.scoringOrder[i - 1])!, b = list.find(p => p.runner.id === action.scoringOrder[i])!;
    if (a.from < b.from) return 'A trailing runner cannot cross home before a preceding runner.';
  }
  if (action.outcome === 'GIDP') {
    const first = list.find(p => p.from === 1)!;
    const runner = action.movements.find(m => m.runnerId === first.runner.id)!;
    if (outs.length !== 2 || runner.to !== 'out' || baseNumber(runner.outAt) !== 2) return 'GIDP requires exactly the batter and first-base runner out, the runner at second.';
    const reverse = order[0] === list[0].runner.id;
    if (runner.outKind !== (reverse ? 'tag' : 'force')) return reverse ? 'Batter retired first removes the force: reverse DP runner must be TAG, not FORCE.' : 'Conventional GIDP retires the forced runner first, then the batter.';
  }
  const third = (state.view.outs ?? 0) + outs.length === 3 ? order.at(-1) : undefined;
  if (action.observedBeforeThirdOutIds !== undefined) {
    const observed = action.observedBeforeThirdOutIds;
    const retirement = action.movements.find(m => m.runnerId === third);
    if (!third || !['tag', 'appeal'].includes(retirement?.outKind ?? '') || !Array.isArray(observed) || observed.length > action.scoringOrder.length || new Set(observed).size !== observed.length || observed.some((id, i) => typeof id !== 'string' || id !== action.scoringOrder[i])) return 'Observed-before third-out crossings must be a unique actual crossing prefix on a tag/retouch timing play.';
    const appellant = list.find(p => p.runner.id === third)!;
    const eligible = retirement?.outKind === 'appeal' ? observed.filter(id => list.find(p => p.runner.id === id)!.from > appellant.from) : observed;
    if (eligible.length !== action.thirdOut?.countedRunIds.length || eligible.some((id, i) => id !== action.thirdOut?.countedRunIds[i])) return 'Credited third-out prefix must match observed timing after supported appeal nullification.';
  }
  if (third && action.thirdOut?.runnerId !== third) return 'Third out must be the last out in the explicit out order.';
  if (!third && action.thirdOut !== undefined) return 'Third-out timing belongs only to a third-out play.';
  if (third) {
    const m = action.movements.find(m => m.runnerId === third)!;
    const counted = action.thirdOut?.countedRunIds;
    if (!Array.isArray(counted) || new Set(counted).size !== counted.length || !counted.every(id => home.includes(id))) return 'Adjudicate unique home crossings before the third out.';
    if (!['tag', 'appeal'].includes(m.outKind!) && counted.length) return 'No runs count when the third out is a force or the batter retirement / catch.';
    if (counted.some((id, i) => id !== action.scoringOrder[i])) return 'Timing runs must be a prefix of actual home crossings, not a skipped preceding run.';
    if (m.outKind === 'appeal' && counted.some(id => list.find(p => p.runner.id === id)!.from < list.find(p => p.runner.id === third)!.from)) return 'A preceding runner’s tag-up appeal third out nullifies following runners’ runs, even if they crossed earlier.';
  }
  if (groundForceDP(proposal, action) && action.movements.some(m => m.rbi)) return 'No RBI on a ground force / reverse force double play, even if recorded through FC or Ground out.';
  if (action.outcome === 'SF') {
    const countable = third ? action.thirdOut!.countedRunIds : action.scoringOrder;
    const cap = state.config.rules.openLastInning && state.view.inning === state.config.rules.innings ? null : state.config.rules.runCap;
    if (!countable.length || (cap !== null && state.view.halfRuns >= cap)) return 'SF needs an actual credited run. Choose Caught out if no run counts.';
    if (action.movements.some(m => m.to === 'home' && !m.rbi)) return 'SF proposes RBI for legal tag-up scores; use Caught out for non-sacrifice scoring.';
  }
  return fail(true, '');
}
export function groundForceDP(proposal: PlayProposal, action: PlayAction): boolean {
  const outs = action.movements.filter(m => m.to === 'out');
  if (!isGround(action.outcome) || outs.length < 2) return false;
  if (outs.some(m => m.outKind === 'force')) return true;
  const batter = action.movements.find(m => m.runnerId === proposal.participants[0].runner.id)!;
  if (batter.outKind !== 'batter-before-first') return false;
  const order = action.outOrder ?? [];
  return proposal.participants.some(p => p.from > 0
    && Array.from({ length: p.from }, (_, i) => i + 1).every(base => proposal.participants.some(actor => actor.from === base))
    && action.movements.some(m => m.runnerId === p.runner.id && m.to === 'out' && m.outKind === 'tag' && baseNumber(m.outAt) === p.from + 1)
    && order.indexOf(batter.runnerId) < order.indexOf(p.runner.id));
}
export function hitCreditOptions(proposal: PlayProposal, action: PlayAction): Eligibility<Outcome>[] {
  return (['1B', '2B', '3B'] as const).map(value => {
    const credit = HIT_BASES[value]!;
    let reason = '';
    for (const actor of proposal.participants) {
      const m = action.movements.find(m => m.runnerId === actor.runner.id)!;
      if (actor.from === 0 && (m.to === 'out' ? baseNumber(m.outAt) <= credit : baseNumber(m.to) < credit)) reason = 'The batter did not safely reach this credited hit base.';
      if (actor.from > 0 && credit === 3 && ((m.to === 'out' && m.outAt === 'home') || m.wouldBeOutAt === 'home')) reason = 'Preceding runner out at home (or saved there by error): no triple credit.';
      if (actor.from === 1 && credit === 2 && ((m.to === 'out' && m.outAt === 3) || m.wouldBeOutAt === 3)) reason = 'Runner from first out at third (or saved there by error): no double credit.';
      if (actor.from > 0 && Array.from({ length: actor.from }, (_, i) => i + 1).every(b => proposal.participants.some(p => p.from === b)) && ((m.to === 'out' && baseNumber(m.outAt) === actor.from + 1 && !m.forceBaseReached) || baseNumber(m.wouldBeOutAt) === actor.from + 1)) reason = 'An initial force / error preventing that force is FC, not a hit.';
    }
    return { value, enabled: !reason, reason };
  });
}
export function timingRunOptions(proposal: PlayProposal, action: PlayAction): Eligibility<number>[] {
  const third = action.movements.find(m => m.runnerId === action.thirdOut?.runnerId);
  const appellant = proposal.participants.find(p => p.runner.id === third?.runnerId);
  return Array.from({ length: action.scoringOrder.length + 1 }, (_, value) => {
    let reason = '';
    if (value > 0 && !['tag', 'appeal'].includes(third?.outKind ?? '')) reason = 'No runs on a force or batter retirement / catch third out.';
    if (third?.outKind === 'appeal' && action.scoringOrder.slice(0, value).some(id => proposal.participants.find(p => p.runner.id === id)!.from < appellant!.from)) reason = 'Preceding-runner appeal nullifies following runs, even if crossed before the appeal.';
    return { value, enabled: !reason, reason };
  });
}
export function canReorderOut(proposal: PlayProposal, action: PlayAction, index: number, step: number): boolean {
  const order = [...(action.outOrder ?? [])], next = index + step;
  if (next < 0 || next >= order.length) return false;
  [order[index], order[next]] = [order[next], order[index]];
  return !(isCaught(proposal.outcome) || proposal.outcome === 'IFF') || order[0] === proposal.participants[0].runner.id;
}
