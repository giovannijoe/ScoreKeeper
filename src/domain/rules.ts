import { bbAward } from './coed.ts';
import { fenceGate } from './fence.ts';
import { currentBatterId, dueSlot, isAvailable, playerName } from './lineup.ts';
import type { Base, Destination, Eligibility, GameConfig, GameState, Movement, OutBase, OutKind, Outcome, Participant, PlayAction, PlayProposal, SacFlyRule, ViewState } from './types.ts';
export type { PlayAction } from './types.ts';

export const PRIMARY_OUTCOMES: readonly Outcome[] = ['1B', '2B', '3B', 'HR', 'HRI', 'BB', 'airout', 'groundout', 'K', 'GIDP', 'FC', 'ROE'];
export const ALL_OUTCOMES: readonly Outcome[] = [...PRIMARY_OUTCOMES, 'IFF', 'XFR'];
export const HIT_BASES: Partial<Record<Outcome, number>> = { '1B': 1, '2B': 2, '3B': 3, HR: 4, HRI: 4 };
export const TIMING_KINDS: readonly OutKind[] = ['tag', 'appeal', 'ruling'];
export const baseNumber = (base: Destination | undefined): number => base === 'home' ? 4 : typeof base === 'number' ? base : -1;
export const isCaught = (outcome: Outcome) => outcome === 'airout';
export const isGround = (outcome: Outcome) => ['groundout', 'FC', 'ROE', 'GIDP'].includes(outcome);
export const isLiveHit = (outcome: Outcome) => ['1B', '2B', '3B', 'HRI'].includes(outcome);
export function isOurHalf(config: GameConfig, view: Pick<ViewState, 'half'>): boolean {
  return (config.side === 'away' && view.half === 'top') || (config.side === 'home' && view.half === 'bottom');
}
/** Ordinary half cap, removed only for an open final inning (scheduled or umpire-declared). Outs and fence limits remain. */
export function capFor(config: GameConfig, view: Pick<ViewState, 'inning' | 'control'>): number | null {
  return view.control.finalOpen && view.inning === view.control.finalInning ? null : config.rules.runCap;
}
export function availableActions(state: GameState, options: { umpireOverride?: boolean } = {}): Eligibility<Outcome>[] {
  const v = state.view, c = state.config;
  const ours = isOurHalf(c, v);
  const slot = dueSlot(c, v), batterId = currentBatterId(c, v);
  const blocked = !ours || v.status !== 'active' || v.stopReason ? 'Not an open team batting half.'
    : !isAvailable(v, slot.slotId) ? `${playerName(c, batterId)} (slot ${v.cursor + 1}) is unavailable: record the skip / auto-out or mark the slot available first.`
    : Object.values(v.bases).some(r => r?.playerId === batterId) ? 'Current batter is already on base. Replace the slot occupant (Lineup) or resolve the lineup.' : '';
  const gate = fenceGate(c, v), outs = v.outs ?? 0, runners = Object.keys(v.bases).length;
  return ALL_OUTCOMES.map(value => {
    let reason = blocked;
    if (!reason && value === 'FC' && !runners) reason = 'FC needs an existing runner the defense attempted to retire; a force is not required.';
    if (!reason && value === 'GIDP' && outs >= 2) reason = 'A ground force double play needs two outs available.';
    if (!reason && value === 'GIDP' && !v.bases[1]) reason = 'GIDP needs a force chain beginning at first; use Ground out for other ground double plays.';
    if (!reason && value === 'IFF' && (outs >= 2 || !v.bases[1] || !v.bases[2])) reason = 'Infield fly requires fewer than two outs and runners on first and second (or loaded).';
    if (!reason && value === 'ROE' && !c.league.gameplay.roeEnabled) reason = 'ROE not enabled for this game (chosen at Confirm Game). Record the truthful supported classification or an umpire-ruling note; a misplay is never converted to a hit.';
    if (!reason && value === 'HR' && !gate.enabled && !(options.umpireOverride && c.league.gameplay.fence.mode !== 'none')) reason = gate.reason;
    if (!reason && value === 'XFR' && c.league.gameplay.fence.mode === 'none') reason = 'No fence in this league: there is no fence ball to rule on.';
    return { value, enabled: !reason, reason };
  });
}
export function requiredBatterKind(outcome: Outcome): OutKind | undefined {
  if (isCaught(outcome)) return 'caught';
  if (outcome === 'K') return 'strikeout';
  if (outcome === 'IFF') return 'infield-fly';
  if (outcome === 'groundout' || outcome === 'GIDP') return 'batter-before-first';
}
/** Dead-ball award resolver (design §8.2): batter to the award base; each runner moves only as far as needed to preserve order. */
export function awardDestinations(list: readonly Participant[], award: 1 | 2): Map<string, Destination> {
  const result = new Map<string, Destination>();
  const batter = list.find(p => p.from === 0);
  if (batter) result.set(batter.runner.id, award);
  let previous: number = award;
  for (const p of [...list].filter(p => p.from > 0).sort((a, b) => a.from - b.from)) {
    const to = Math.min(4, Math.max(p.from, previous + 1));
    result.set(p.runner.id, to === 4 ? 'home' : to as Base); previous = to;
  }
  return result;
}
export function walkDestination(list: readonly Participant[], actor: Participant, award: 1 | 2 = 1): Destination { return awardDestinations(list, award).get(actor.runner.id)!; }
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
  return (['batter-before-first', 'caught', 'strikeout', 'infield-fly', 'force', 'tag', 'appeal', 'ruling'] as const).map(value => {
    let reason = '';
    if (proposal.outcome === 'XFR') reason = value === 'ruling' ? '' : 'An umpire fence ruling records its outs as umpire-ruling outs.';
    else if (value === 'ruling') reason = 'Umpire-ruling outs belong to the over-limit fence ruling only.';
    else if (fixed && value !== fixed) reason = `This batter is retired as ${fixed}.`;
    else if (actor.from !== 0 && ['batter-before-first', 'caught', 'strikeout', 'infield-fly'].includes(value)) reason = 'That classification only retires the batter.';
    else if (!fixed && actor.from === 0 && !['tag'].includes(value)) reason = 'The batter reached safely; only a subsequent tag out is supported.';
    else if (value === 'force' && !forceActive(proposal, actor, movements, outOrder)) reason = 'No continuous force chain remains at this point in the out order.';
    else if (value === 'force' && movement?.forceBaseReached) reason = 'Reaching the awarded force base removes the force.';
    else if (value === 'force' && baseNumber(movement?.outAt) !== actor.from + 1) reason = 'A force out must occur at the next forced base.';
    else if (value === 'tag' && forceActive(proposal, actor, movements, outOrder) && baseNumber(movement?.outAt) === actor.from + 1 && !movement?.forceBaseReached) reason = 'At the forced base this is a force until that base was already reached.';
    else if (value === 'tag' && actor.from > 0 && HIT_BASES[proposal.outcome] && baseNumber(movement?.outAt) === actor.from + 1 && !movement?.forceBaseReached && Array.from({ length: actor.from }, (_, i) => i + 1).every(b => proposal.participants.some(p => p.from === b))) reason = 'An initial force out cannot be relabeled as a tag on a hit. Confirm the base was already reached or reclassify FC.';
    else if (value === 'appeal' && !isCaught(proposal.outcome)) reason = 'Only explicit tag-up appeals after a catch are supported. Other appeals/interference are unsupported.';
    else if (['BB', 'HR', 'HRI', 'K'].includes(proposal.outcome) && actor.from !== 0) reason = 'This outcome does not support existing-runner outs.';
    return { value, enabled: !reason, reason };
  });
}
export function outAtOptions(proposal: PlayProposal, actor: Participant, movement: Movement): Eligibility<OutBase>[] {
  return ([1, 2, 3, 'home'] as const).map(value => {
    let reason = '';
    const n = baseNumber(value), hit = HIT_BASES[proposal.outcome];
    if (proposal.outcome === 'XFR') reason = actor.from === 0 && n !== 1 ? 'An umpire-ruled batter out is recorded at the plate / first.' : actor.from > 0 && n < actor.from ? 'Backward out locations are not supported.' : '';
    else if (movement.outKind === 'force' && n !== actor.from + 1) reason = 'Only the next forced base can be a force out.';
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
  if (proposal.outcome === 'HR' || proposal.outcome === 'HRI') return ['home'];
  if (proposal.outcome === 'BB') return [walkDestination(proposal.participants, actor, proposal.award ?? 1)];
  if (proposal.outcome === 'XFR') return ([1, 2, 3, 'home', 'out'] as const).filter(to => to === 'out' || baseNumber(to) >= Math.max(1, actor.from));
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
/** Causes the scorer may confirm for a moving actor. Hit participants need an explicit cause for every non-holding move. */
export function causeChoices(outcome: Outcome, actor: Participant, m: Movement): Eligibility<NonNullable<Movement['advanceCause']>>[] {
  const caught = isCaught(outcome), hit = HIT_BASES[outcome];
  const batterBeyond = actor.from === 0 && !!hit && m.to !== 'out' && baseNumber(m.to) > hit;
  return ([
    { value: 'batted-ball', enabled: !caught && outcome !== 'XFR' && !batterBeyond, reason: batterBeyond ? 'A batter safe beyond the hit needs throw or error, not a longer hit.' : caught ? 'After a catch use legal tag-up.' : 'Use umpire award for a ruling.' },
    { value: 'tag-up', enabled: caught, reason: 'Tag-up applies only after a supported catch.' },
    { value: 'throw', enabled: !caught && outcome !== 'XFR', reason: caught ? 'This caught-play model requires legal tag-up attribution.' : 'Use umpire award for a ruling.' },
    { value: 'error', enabled: !caught && outcome !== 'XFR', reason: caught ? 'Dropped-catch variants are unsupported.' : 'Use umpire award for a ruling.' },
    { value: 'award', enabled: outcome === 'XFR', reason: 'Umpire awards belong to an umpire ruling; live throws are not awards.' },
  ] as Eligibility<NonNullable<Movement['advanceCause']>>[]);
}
/** Every non-holding hit participant needs a cause (v0.5: pre-set “on the hit” in proposals and Review); batter beyond the credited hit needs throw/error. */
export function needsCause(outcome: Outcome, actor: Participant, m: Movement): boolean {
  const hit = HIT_BASES[outcome];
  if (actor.from === 0) return !!hit && outcome !== 'HR' && outcome !== 'HRI' && (m.to === 'out' || baseNumber(m.to) > hit);
  if (isLiveHit(outcome)) return m.to !== actor.from;
  return isCaught(outcome) && m.to !== 'out' && baseNumber(m.to) > actor.from;
}
/** Default RBI intent for a counted crossing under the game's stat snapshot. Credit is still derived by replay. */
export function defaultRbi(state: GameState, outcome: Outcome, m: Movement, dp = false): boolean {
  if (m.to !== 'home' || dp || ['GIDP', 'ROE', 'XFR', 'K', 'IFF'].includes(outcome)) return false;
  if (['HR', 'BB'].includes(outcome)) return true;
  if (m.advanceCause === 'throw' || m.advanceCause === 'error') return state.config.stat.extraErrorRbi;
  return true;
}
/** v0.5 sacrifice fly (official scoring 9.08(d)): fewer than two outs before the play, a ball caught by an outfielder, and a run scores.
 *  v0.8.1: under the 'any-fielder' rule (SPN, USSSA) an infielder's catch counts too.
 *  Derived from the observed facts; another runner retired on the same play (thrown out advancing, doubled off) does not remove it. */
/** The game's sacrifice-fly rule (games started before v0.8.1 have none and keep the outfield-only rule). */
export const sacFlyRuleOf = (config: GameConfig): SacFlyRule => config.league.gameplay.sacFly ?? 'outfield';
export function sacFlyEligible(outsBefore: number, action: Pick<PlayAction, 'outcome' | 'caughtBy'>, rule: SacFlyRule = 'outfield'): boolean {
  return action.outcome === 'airout' && (rule === 'any-fielder' || action.caughtBy === 'outfield') && outsBefore < 2;
}
export function fixedRbi(outcome: Outcome, dp: boolean, sacFly = false): string | null {
  if (dp || outcome === 'GIDP') return 'No RBI · ground force DP (fixed).';
  if (outcome === 'HR') return 'Allowed fence HR: fixed RBI for each credited run.';
  if (sacFly) return 'Sacrifice fly: fixed RBI for each run scoring after the catch.';
  if (outcome === 'BB') return 'Dead-ball walk: fixed RBI only for forced-home credited runs.';
  if (outcome === 'ROE') return 'ROE reach: no RBI under this stat policy (ROE RBI = none).';
  if (outcome === 'XFR') return 'Umpire ruling: RBI is pending until resolved.';
  return null;
}
export function validatePlayRules(state: GameState, proposal: PlayProposal, action: PlayAction): string | null {
  const availability = availableActions(state, { umpireOverride: !!action.umpireOverride }).find(a => a.value === action.outcome);
  if (!availability?.enabled) return availability?.reason ?? 'Unknown batting outcome.';
  const list = proposal.participants;
  if (action.note !== undefined && (typeof action.note !== 'string' || action.note.length > 300)) return 'Play note must be text of at most 300 characters.';
  if (action.umpireOverride !== undefined) {
    if (action.outcome !== 'HR' || typeof action.umpireOverride !== 'string' || !action.umpireOverride.trim() || action.umpireOverride.length > 300) return 'An umpire override applies only to a fence HR and needs the umpire’s decision (max 300 characters).';
    if (fenceGate(state.config, state.view).enabled) return 'This fence HR is already allowed by the budget; no umpire override is needed.';
  }
  if (action.outcome === 'BB') {
    const expected = action.elected ? 1 : bbAward(state.config, state.view).award;
    if ((action.award ?? 1) !== expected) return expected === 2 ? 'Coed rule: this walk is a two-base (BB2) award.' : 'This walk is a normal one-base award.';
  } else if (action.award !== undefined) return 'Walk award size belongs only to BB.';
  if (action.elected !== undefined) {
    const e = state.view.entitlement;
    if (action.outcome !== 'BB' || action.elected !== true || !e || e.status !== 'pending' || e.playerId !== action.batterId) return 'An authorized coed walk needs a pending entitlement for this batter.';
  }
  if (action.outcome === 'XFR') {
    if (!action.ruling || typeof action.ruling.note !== 'string' || !action.ruling.note.trim() || action.ruling.note.length > 300 || !['none', 'allowance', 'contact', 'unresolved'].includes(action.ruling.countEffect)) return 'An umpire fence ruling needs the umpire’s decision and an explicit count effect (or unresolved).';
  } else if (action.ruling !== undefined) return 'Ruling details belong only to the umpire fence ruling.';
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
  if (isCaught(action.outcome)) {
    if (!['fly', 'line', 'pop'].includes(action.caughtKind ?? '')) return 'A caught out is a fly, line drive or pop-up.';
    if (!['outfield', 'infield'].includes(action.caughtBy ?? '')) return 'Record whether an outfielder or an infielder made the catch.';
  } else if (action.caughtKind !== undefined || action.caughtBy !== undefined) return 'Fly / line / pop coding only belongs to a caught out.';
  for (const actor of list) {
    const m = action.movements.find(m => m.runnerId === actor.runner.id);
    if (m?.appealKind === undefined) continue;
    if (!['doubled-off', 'left-early'].includes(m.appealKind) || m.to !== 'out' || m.outKind !== 'appeal' || actor.from === 0) return 'Doubled off / left early only describes a runner retired on a retouch appeal after a catch.';
  }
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
  const dp = groundForceDP(proposal, action);
  for (const actor of list) {
    const m = action.movements.find(item => item.runnerId === actor.runner.id)!;
    const name = actor.label.replace(/ · .*$/, '');
    if (typeof m.rbi !== 'boolean') return 'Every participant needs an explicit RBI value.';
    if (!destinationOptions(state, proposal, actor).find(o => o.value === m.to)?.enabled) return 'Impossible destination for this outcome / preceding runners.';
    if (m.to !== 'home' && m.rbi) return 'RBI only belongs to a counted home crossing.';
    if (m.forceBaseReached !== undefined && typeof m.forceBaseReached !== 'boolean') return 'Force-base confirmation must be boolean.';
    if (m.advanceCause !== undefined && !causeChoices(action.outcome, actor, m).find(o => o.value === m.advanceCause)?.enabled) return `${name}: “${m.advanceCause}” is not a supported cause for this movement.`;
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
      if (action.outcome === 'HRI' && ['throw', 'error'].includes(m.advanceCause ?? '')) return 'A hit plus throw/error scoring remains that hit, not an earned HR(I). Reclassify the hit.';
    }
    if (actor.from > 0 && isLiveHit(action.outcome) && m.to !== actor.from && !m.advanceCause) return `Choose cause for ${name}: on hit, on throw or on error.`;
    if (m.wouldBeOutAt !== undefined && (actor.from === 0 || m.to === 'out' || ![1, 2, 3, 'home'].includes(m.wouldBeOutAt) || m.advanceCause !== 'error')) return 'Error-saved out location needs an existing safe runner and an explicit error cause.';
    const initialForce = actor.from > 0 && Array.from({ length: actor.from }, (_, i) => i + 1).every(base => list.some(p => p.from === base));
    if (hits && initialForce && ((m.to === 'out' && baseNumber(m.outAt) === actor.from + 1 && !m.forceBaseReached) || baseNumber(m.wouldBeOutAt) === actor.from + 1)) return 'A hit cannot disguise an initial force out (or force out prevented by error) as a tag. Reclassify FC / ROE.';
    if (actor.from > 0 && hits === 3 && ((m.to === 'out' && m.outAt === 'home') || m.wouldBeOutAt === 'home')) return 'No triple credit when a preceding runner is put out at home (or saved there by error) on this batted play. Reclassify the hit and mark batter advance on throw; later separate-play tags use the between-play control.';
    if (actor.from === 1 && hits === 2 && ((m.to === 'out' && m.outAt === 3) || m.wouldBeOutAt === 3)) return 'No double credit when the runner from first is put out at third (or saved there by error) on this batted play. Reclassify as a single plus advance on throw.';
    if (actor.from > 0 && isCaught(action.outcome) && (m.to === 'home' || baseNumber(m.to) > actor.from) && m.advanceCause !== 'tag-up') return 'Advancing after a catch requires explicit legal tag-up confirmation.';
    if (action.outcome === 'GIDP' && m.rbi) return 'No RBI is credited on a grounded force double play, including its reverse order.';
    if (action.outcome === 'HR' && !m.rbi) return 'Allowed fence HR credits all eligible runners and RBIs.';
    if (action.outcome === 'ROE' && m.rbi) return 'ROE reach: no RBI under this stat policy (ROE RBI = none).';
    if (action.outcome === 'XFR' && m.rbi) return 'Umpire-ruling RBI stays pending until resolved; no RBI intent is recorded on the play.';
    if (action.outcome === 'BB') {
      if (m.to !== walkDestination(list, actor, action.award ?? 1)) return 'Slowpitch BB is an exact dead-ball forced award: no extra advances or outs.';
      if (m.rbi !== (m.to === 'home')) return 'Walk RBI is fixed: YES exactly for forced-home runners.';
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
    if (!third || !TIMING_KINDS.includes(retirement?.outKind ?? 'force') || !Array.isArray(observed) || observed.length > action.scoringOrder.length || new Set(observed).size !== observed.length || observed.some((id, i) => typeof id !== 'string' || id !== action.scoringOrder[i])) return 'Observed-before third-out crossings must be a unique actual crossing prefix on a tag/retouch/ruling timing play.';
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
    if (!TIMING_KINDS.includes(m.outKind!) && counted.length) return 'No runs count when the third out is a force or the batter retirement / catch.';
    if (counted.some((id, i) => id !== action.scoringOrder[i])) return 'Timing runs must be a prefix of actual home crossings, not a skipped preceding run.';
    if (m.outKind === 'appeal' && counted.some(id => list.find(p => p.runner.id === id)!.from < list.find(p => p.runner.id === third)!.from)) return 'A preceding runner’s tag-up appeal third out nullifies following runners’ runs, even if they crossed earlier.';
  }
  if (dp && action.movements.some(m => m.rbi)) return 'No RBI on a ground force / reverse force double play, even if recorded through FC or Ground out.';
  if (sacFlyEligible(state.view.outs ?? 0, action, sacFlyRuleOf(state.config)) && action.movements.some(m => m.to === 'home' && !m.rbi)) return 'Sacrifice fly: every run scoring after the catch carries an RBI.';
  return null;
}
/** The third-to-first preset uses the existing ordered groundout payload. */
export function isThirdToFirstDP(action: PlayAction): boolean {
  if (action.outcome !== 'groundout' || action.movements.length !== 3 || action.outOrder?.length !== 2) return false;
  const [forceId, batterId] = action.outOrder;
  const force = action.movements.find(m => m.runnerId === forceId);
  const batter = action.movements.find(m => m.runnerId === batterId);
  return force?.to === 'out' && force.outKind === 'force' && force.outAt === 3 && !force.forceBaseReached
    && batter?.to === 'out' && batter.outKind === 'batter-before-first' && batter.outAt === 1
    && action.movements.some(m => m.to === 2);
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
  return (['1B', '2B', '3B', 'HRI'] as const).map(value => {
    const credit = HIT_BASES[value]!;
    let reason = '';
    for (const actor of proposal.participants) {
      const m = action.movements.find(m => m.runnerId === actor.runner.id)!;
      if (actor.from === 0 && (m.to === 'out' ? baseNumber(m.outAt) <= credit : baseNumber(m.to) < credit)) reason = 'The batter did not safely reach this credited hit base.';
      if (value === 'HRI' && (m.to === 'out' || (actor.from === 0 && ['throw', 'error'].includes(m.advanceCause ?? '')))) reason = 'An earned inside-the-park HR needs everyone home on the hit, with no outs and no throw/error batter advance.';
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
    if (value > 0 && !TIMING_KINDS.includes(third?.outKind ?? 'force')) reason = 'No runs on a force or batter retirement / catch third out.';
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
