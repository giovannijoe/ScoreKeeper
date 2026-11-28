// v0.8.1: the HR(F) button is never locked. Tapping it when the team is over its fence home-run limit records what the league says
// happens instead: a batter out when the league's rule is "over-limit fence HR = out", otherwise the umpire's ruling (Review).
import { availableActions, proposePlay } from './engine.ts';
import { confirmationAction, confirmationError } from './controller.ts';
import { fenceGate } from './fence.ts';
import type { GameState, PlayAction } from './types.ts';

export type FenceTap = { kind: 'hr' } | { kind: 'out' } | { kind: 'umpire' } | { kind: 'none'; reason: string };
export const OVER_LIMIT_NOTE = 'Over the fence home-run limit: batter out (league rule).';
/** What a tap on HR(F) does now. 'hr' = a legal fence HR; 'out' = over the limit and the league rule makes it an out;
 *  'umpire' = over the limit (or the count is unknown) and the umpire rules; 'none' = no fence HR is possible (no fence, or not our turn). */
export function fenceTap(state: GameState): FenceTap {
  const options = availableActions(state), hr = options.find(a => a.value === 'HR')!, xfr = options.find(a => a.value === 'XFR')!;
  if (hr.enabled) return { kind: 'hr' };
  if (!xfr.enabled) return { kind: 'none', reason: hr.reason };
  const g = state.config.league.gameplay, gate = fenceGate(state.config, state.view);
  return g.fence.penalty === 'dead-ball-out' && (gate.status === 'blocked' || gate.status === 'wait') ? { kind: 'out' } : { kind: 'umpire' };
}
/** The automatic over-limit out: the batter is out on a dead ball, runners stay, the fence ball is logged as contact (not an allowed HR). */
export function overLimitOut(state: GameState, eventId: string): PlayAction {
  const proposal = proposePlay(state, 'XFR', eventId);
  const action: PlayAction = { ...confirmationAction(proposal), ruling: { note: OVER_LIMIT_NOTE, countEffect: 'contact' } };
  const error = confirmationError(state, proposal, action);
  if (error) throw new Error(error);
  return action;
}
