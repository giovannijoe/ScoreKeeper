import { currentBatterId, nextEligibleTurn, playerById } from './lineup.ts';
import type { CoedEntitlement, GameConfig, ViewState } from './types.ts';

type CoedView = Pick<ViewState, 'cursor' | 'membership' | 'availability' | 'autoOuts'>;
/** Dead-ball walk award size from the explicit coed configuration and scorer-entered rule categories. */
export function bbAward(config: GameConfig, view: CoedView): { award: 1 | 2; reason: string } {
  const coed = config.league.gameplay.coed;
  if (!coed.enabled) return { award: 1, reason: 'Normal one-base walk.' };
  const batter = playerById(config, currentBatterId(config, view));
  if (batter?.category !== 'M') return { award: 1, reason: batter?.category ? 'Normal one-base walk.' : 'Batter has no M-rule category entered: normal one-base walk.' };
  if (coed.trigger === 'any-male') return { award: 2, reason: 'Coed rule: an M-rule batter walk is a two-base award.' };
  const next = nextEligibleTurn(config, view, view.cursor + 1);
  if (!next) return { award: 1, reason: 'No next eligible batting turn: normal walk.' };
  if (next.intervening) return { award: 1, reason: 'Next turn is a due absent slot (intervening turn): normal walk.' };
  const following = playerById(config, next.playerId);
  return following?.category === 'F'
    ? { award: 2, reason: `Coed rule: M-rule batter ahead of F-rule ${following.name} → two-base award.` }
    : { award: 1, reason: following?.category ? 'Next batter is not F-rule: normal walk.' : 'Next batter has no rule category entered: normal walk.' };
}
/** Durable female-rule option created by a separately committed qualifying BB2, only while the half/game stays open. */
export function entitlementAfterBB2(config: GameConfig, view: CoedView & Pick<ViewState, 'outs' | 'stopReason' | 'status'>, originId: string): CoedEntitlement | undefined {
  const coed = config.league.gameplay.coed;
  if (!coed.enabled || view.stopReason || view.status !== 'active') return undefined;
  const next = nextEligibleTurn(config, view, view.cursor);
  if (!next || next.intervening) return undefined;
  const player = playerById(config, next.playerId);
  if (player?.category !== 'F' || !coed.femaleOptionOuts.includes(view.outs ?? -1)) return undefined;
  return { originId, slotId: next.slotId, playerId: next.playerId, outs: view.outs ?? 0, status: 'pending', detail: `${player.name} may bat or accept an authorized walk.` };
}
