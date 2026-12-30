import type { GameConfig, LineupSlot, Player, PlayerStats, ViewState } from './types.ts';
type LineupView = Pick<ViewState, 'cursor' | 'membership' | 'availability' | 'autoOuts'> &
  Partial<Pick<ViewState, 'order' | 'status' | 'activity' | 'plateAppearances' | 'bases' | 'departed' | 'entitlement'>>;
const orderOf = (config: GameConfig, view: LineupView): readonly LineupSlot[] => view.order ?? config.lineup;
export const slotAt = (config: GameConfig, index: number, order: readonly LineupSlot[] = config.lineup): LineupSlot =>
  order[((index % order.length) + order.length) % order.length];
export const dueSlot = (config: GameConfig, view: LineupView): LineupSlot => slotAt(config, view.cursor, orderOf(config, view));
export const occupant = (view: Pick<ViewState, 'membership'>, slotId: string): string => view.membership[slotId];
export const currentBatterId = (config: GameConfig, view: LineupView): string => occupant(view, dueSlot(config, view).slotId);
export const playerById = (config: GameConfig, id: string | undefined): Player | undefined => config.roster.find(p => p.id === id);
export const playerName = (config: GameConfig, id: string | undefined): string => playerById(config, id)?.name ?? 'Unknown player';
export const isAvailable = (view: Pick<ViewState, 'availability'>, slotId: string): boolean => view.availability[slotId]?.available !== false;
export function allUnavailable(config: GameConfig, view: LineupView): boolean {
  return orderOf(config, view).every(s => !isAvailable(view, s.slotId));
}
/** B-221 (#45): a turn is a plate appearance, a skip or an auto-out. The lineup has turned over once every slot has had one. */
export function lineupTurnedOver(view: Pick<ViewState, 'order' | 'activity' | 'plateAppearances'>): boolean {
  const turns = (view.plateAppearances?.length ?? 0) + Object.values(view.activity).reduce((n, a) => n + a.skips, 0);
  return turns >= view.order.length;
}
/** B-221 (#45): the UI asks this helper; the engine checks the same rule. `position` is 1-based; it defaults to the bottom. */
export function canMoveDown(config: GameConfig, view: LineupView, slotId: string, position?: number): boolean {
  const order = orderOf(config, view);
  const index = order.findIndex(s => s.slotId === slotId);
  if (index < 0 || view.status !== 'active' || lineupTurnedOver(view as ViewState)) return false;
  const to = position ?? order.length;
  // D-86: one place down, or to the bottom; nothing else (audit: slot 1 to slot 3 was accepted).
  if (!Number.isSafeInteger(to) || (to !== index + 2 && to !== order.length) || to <= index + 1) return false;
  return index >= view.cursor;
}
/** B-221 (#45): may this bench player join as a new bottom slot? Re-entry legality is checked by the engine (a note is required
 *  when the game's re-entry rule is unconfirmed); the helper says whether the action is otherwise allowed. */
export function canAddLateArrival(config: GameConfig, view: LineupView, playerId: string): boolean {
  if (view.status !== 'active' || lineupTurnedOver(view as ViewState)) return false;
  const order = orderOf(config, view);
  if (order.length >= 30 || !config.roster.some(p => p.id === playerId)) return false;
  if (Object.values(view.membership).includes(playerId)) return false;
  if (Object.values(view.bases ?? {}).some(r => r?.playerId === playerId || r?.runBy === playerId)) return false;
  return !(view.departed ?? []).includes(playerId) || config.league.gameplay.reentry !== 'not-allowed';
}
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
  const order = orderOf(config, view);
  return Array.from({ length: Math.min(count, Math.max(count, 1)) }, (_, i) => {
    const index = (view.cursor + i) % order.length, slot = order[index];
    const available = isAvailable(view as Pick<ViewState, 'availability'>, slot.slotId);
    const treatment = available ? '' : absenceTreatment(config, view, slot.slotId);
    return { index, slotId: slot.slotId, playerId: view.membership[slot.slotId], order: index + 1, available,
      marker: available ? '' : treatment === 'skip' ? 'ABSENT · skip' : treatment === 'auto-out' ? 'ABSENT · auto-out' : 'ABSENT · umpire ruling' };
  });
}
/** The actual next eligible batting turn after `fromIndex`, looking through skip-mode absent slots only. */
export function nextEligibleTurn(config: GameConfig, view: LineupView, fromIndex: number): { index: number; slotId: string; playerId: string; intervening: boolean } | null {
  const order = orderOf(config, view);
  for (let step = 0; step < order.length; step++) {
    const index = (fromIndex + step) % order.length, slot = order[index];
    if (isAvailable(view as Pick<ViewState, 'availability'>, slot.slotId)) return { index, slotId: slot.slotId, playerId: view.membership[slot.slotId], intervening: false };
    if (absenceTreatment(config, view, slot.slotId) !== 'skip') return { index, slotId: slot.slotId, playerId: view.membership[slot.slotId], intervening: true };
  }
  return null;
}
/** B-221 (#45): a pending coed walk choice still belongs to the next eligible turn after a lineup change (the same rule
 *  entitlementAfterBB2 uses: skip-mode absent slots are looked through). */
export function entitlementStillDue(config: GameConfig, view: LineupView & Pick<ViewState, 'entitlement'>): boolean {
  const e = view.entitlement;
  if (!e || e.status !== 'pending') return true;
  const next = nextEligibleTurn(config, view, view.cursor);
  return !!next && !next.intervening && next.slotId === e.slotId && next.playerId === e.playerId;
}
/** v0.9.3 (F6): a batter's line in THIS game for the Now / On deck / In the hole strip, e.g. "2-for-3, 2 RBI".
 *  Hits for at-bats always; RBI and walks only when there are some. Before the first plate appearance: "First time up". */
export function gameLine(stats: Pick<PlayerStats, 'PA' | 'AB' | 'H' | 'RBI' | 'BB'> | undefined): string {
  if (!stats || stats.PA === 0) return 'First time up';
  return [`${stats.H}-for-${stats.AB}`, ...(stats.RBI > 0 ? [`${stats.RBI} RBI`] : []), ...(stats.BB > 0 ? [`${stats.BB} BB`] : [])].join(', ');
}
