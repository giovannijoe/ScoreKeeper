import type { GameConfig, LineupSlot, Player, PlayerStats, ViewState } from './types.ts';

type LineupView = Pick<ViewState, 'cursor' | 'membership' | 'availability' | 'autoOuts'>;
export const slotAt = (config: GameConfig, index: number): LineupSlot => config.lineup[((index % config.lineup.length) + config.lineup.length) % config.lineup.length];
export const dueSlot = (config: GameConfig, view: LineupView): LineupSlot => slotAt(config, view.cursor);
export const occupant = (view: Pick<ViewState, 'membership'>, slotId: string): string => view.membership[slotId];
export const currentBatterId = (config: GameConfig, view: LineupView): string => occupant(view, dueSlot(config, view).slotId);
export const playerById = (config: GameConfig, id: string | undefined): Player | undefined => config.roster.find(p => p.id === id);
export const playerName = (config: GameConfig, id: string | undefined): string => playerById(config, id)?.name ?? 'Unknown player';
export const isAvailable = (view: Pick<ViewState, 'availability'>, slotId: string): boolean => view.availability[slotId]?.available !== false;
export function allUnavailable(config: GameConfig, view: LineupView): boolean { return config.lineup.every(s => !isAvailable(view, s.slotId)); }
/** How an unavailable due slot must be resolved: skip (no PA/AB/out), auto-out (configured out), or an explicit umpire choice. */
export function absenceTreatment(config: GameConfig, view: LineupView, slotId: string): 'skip' | 'auto-out' | 'umpire' {
  const absence = config.league.gameplay.absence;
  if (absence.policy === 'skip') return 'skip';
  if (absence.policy === 'auto-out') return absence.repeat === 'once' && (view.autoOuts[slotId] ?? 0) > 0 ? 'skip' : 'auto-out';
  return 'umpire';
}
export interface UpcomingSlot { index: number; slotId: string; playerId: string; order: number; available: boolean; marker: string }
/** Now / on-deck / in-hole by stable slot, with availability markers rather than silent filtering. */
export function upcoming(config: GameConfig, view: LineupView, count = 3): UpcomingSlot[] {
  return Array.from({ length: Math.min(count, Math.max(count, 1)) }, (_, i) => {
    const index = (view.cursor + i) % config.lineup.length, slot = config.lineup[index];
    const available = isAvailable(view as Pick<ViewState, 'availability'>, slot.slotId);
    const treatment = available ? '' : absenceTreatment(config, view, slot.slotId);
    return { index, slotId: slot.slotId, playerId: view.membership[slot.slotId], order: index + 1, available,
      marker: available ? '' : treatment === 'skip' ? 'ABSENT · skip' : treatment === 'auto-out' ? 'ABSENT · auto-out' : 'ABSENT · umpire ruling' };
  });
}
/** The actual next eligible batting turn after `fromIndex`, looking through skip-mode absent slots only. */
export function nextEligibleTurn(config: GameConfig, view: LineupView, fromIndex: number): { index: number; slotId: string; playerId: string; intervening: boolean } | null {
  for (let step = 0; step < config.lineup.length; step++) {
    const index = (fromIndex + step) % config.lineup.length, slot = config.lineup[index];
    if (isAvailable(view as Pick<ViewState, 'availability'>, slot.slotId)) return { index, slotId: slot.slotId, playerId: view.membership[slot.slotId], intervening: false };
    if (absenceTreatment(config, view, slot.slotId) !== 'skip') return { index, slotId: slot.slotId, playerId: view.membership[slot.slotId], intervening: true };
  }
  return null;
}
/** v0.9.3 (F6): a batter's line in THIS game for the Now / On deck / In the hole strip, e.g. "2-for-3, 2 RBI".
 *  Hits for at-bats always; RBI and walks only when there are some. Before the first plate appearance: "First time up". */
export function gameLine(stats: Pick<PlayerStats, 'PA' | 'AB' | 'H' | 'RBI' | 'BB'> | undefined): string {
  if (!stats || stats.PA === 0) return 'First time up';
  return [`${stats.H}-for-${stats.AB}`, ...(stats.RBI > 0 ? [`${stats.RBI} RBI`] : []), ...(stats.BB > 0 ? [`${stats.BB} BB`] : [])].join(', ');
}
