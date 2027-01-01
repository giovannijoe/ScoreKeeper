import { importBackup } from './export.ts';
import { isAvailable, occupant } from './lineup.ts';
import type { GameState } from './types.ts';
import { orderGames, scheduledTimes } from './library.ts';
import type { LibraryRecord } from './library.ts';
import type { Team } from './teams.ts';

export function rotateLineup<T>(order: readonly T[], first: number): T[] {
  return [...order.slice(first), ...order.slice(0, first)];
}

/** WP-4 (D-87, D-99): the team's most recent Final game on or before `date`, by team ID: the game's cloud team binding, else the device
 *  team chosen at Start. A same-name game of another team, or of no team, is never the source. Games follow the D-99 order (date, then
 *  the time of the scheduled game it was started from, then game ID); recorded event, save and import times are never read. */
export interface PreviousFinalOptions {
  /** D-105: this team's accepted copies of its Final games (the sync cache). Each stands in for this device's copy of the game, and a
   *  Final removed from this device is still a source (#68 review). */
  copies?: ReadonlyMap<string, GameState>;
  /** D-104: the game's lifecycle as the team record shows it ('live' while reopened, 'discarded'), or null when the record does not
   *  know the game (a device team's game). A game the record does not show as Final is never the source. */
  lifecycleOf?: (gameId: string) => 'live' | 'final' | 'discarded' | null;
}
type Candidate = { gameId: string; date: string; record: LibraryRecord } | { gameId: string; date: string; copy: GameState };
export function previousFinal(records: readonly LibraryRecord[], team: Pick<Team, 'teamId' | 'name' | 'scheduledGames'>,
  date: string, bindings: ReadonlyMap<string, string>, { copies, lifecycleOf }: PreviousFinalOptions = {}): GameState | null {
  const fromRecords: Candidate[] = records.filter(r => r.status === 'complete' && r.date <= date && !copies?.has(r.gameId)
    && (bindings.get(r.gameId) ?? r.deviceTeamId) === team.teamId).map(record => ({ gameId: record.gameId, date: record.date, record }));
  const fromCopies: Candidate[] = [...copies ?? []].filter(([id, s]) => s.config.id === id && s.config.date <= date && s.view.status === 'complete')
    .map(([gameId, copy]) => ({ gameId, date: copy.config.date, copy }));
  for (const candidate of orderGames([...fromRecords, ...fromCopies], scheduledTimes([team]))) {
    const shown = lifecycleOf?.(candidate.gameId) ?? null;
    if (shown !== null && shown !== 'final') continue;
    if ('copy' in candidate) return candidate.copy;
    const result = importBackup(candidate.record.json);
    if (!result.ok) throw new Error(result.error.message);
    const state = result.state;
    if (state.view.status === 'complete' && state.config.id === candidate.gameId) return state;
  }
  return null;
}

export interface RollPreview {
  /** The order Roll Previous Lineup will apply. */
  order: string[];
  /** Players carried from the source game's final order (in the order they will bat). */
  carried: string[];
  /** Final occupants of the source game who are not in today's list. */
  dropped: string[];
  /** Players in today's list who were not in the source game's final order (they go last). */
  added: string[];
}
/** WP-8a (#76 preview): show the source game's final order and exactly who will be carried, dropped and added before applying.
 *  Replay already accounts for undo, skips and completed turns. An unfinished appearance still owns the cursor. */
export function rollPreview({ config, view }: GameState, batting: readonly string[]): RollPreview | null {
  if (view.status !== 'complete') return null;
  const remaining = new Set(batting);
  if (remaining.size !== batting.length) return null;
  const today = new Set(batting), returning: string[] = [], finalOccupants: string[] = [];
  const order = view.order ?? config.lineup;
  let first = -1;
  for (const slot of rotateLineup(order, view.cursor)) {
    // Prefer the final occupant. Restore the starter's place if the sub isn't batting today.
    const current = occupant(view, slot.slotId);
    finalOccupants.push(current);
    const id = remaining.has(current) ? current : slot.playerId;
    if (!remaining.delete(id)) continue;
    if (first < 0 && isAvailable(view, slot.slotId)) first = returning.length;
    returning.push(id);
  }
  if (first < 0) return null;
  return {
    order: [...rotateLineup(returning, first), ...remaining],
    carried: rotateLineup(returning, first),
    dropped: [...new Set(finalOccupants.filter(id => !today.has(id)))],
    added: [...remaining],
  };
}
/** #76: a preview names each player from today's roster, else from the source game's roster; never an internal id. */
export function previewName(id: string, today: readonly { id: string; name: string }[], source: GameState): string {
  return today.find(p => p.id === id)?.name ?? source.config.roster.find(p => p.id === id)?.name ?? 'Unknown player';
}
/** Replay already accounts for undo, skips and completed turns. An unfinished
 * appearance still owns the cursor. Never infer it from PA totals or stats. */
export function rollPreviousLineup(state: GameState, batting: readonly string[]): string[] | null {
  return rollPreview(state, batting)?.order ?? null;
}
