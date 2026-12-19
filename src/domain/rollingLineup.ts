import { importBackup } from './export.ts';
import { isAvailable, occupant } from './lineup.ts';
import type { GameState } from './types.ts';
import type { LibraryRecord } from './library.ts';
import type { Team } from './teams.ts';

export function rotateLineup<T>(order: readonly T[], first: number): T[] {
  return [...order.slice(first), ...order.slice(0, first)];
}

/** Use the recorded event time for doubleheaders. Offline downloads can arrive out of order.
 * A known team binding takes precedence over the name used for device games. */
export function previousFinal(records: readonly LibraryRecord[], team: Pick<Team, 'teamId' | 'name'>,
  date: string, bindings: ReadonlyMap<string, string>): GameState | null {
  const candidates = records.filter(r => {
    if (r.status !== 'complete' || r.date > date) return false;
    const owner = bindings.get(r.gameId);
    return owner ? owner === team.teamId : r.teamName.trim().toLowerCase() === team.name.trim().toLowerCase();
  }).sort((a, b) => b.date.localeCompare(a.date) || a.gameId.localeCompare(b.gameId));
  let previous: GameState | null = null;
  let latest = -Infinity;
  for (const record of candidates) {
    if (record.date !== candidates[0].date) break;
    const result = importBackup(record.json);
    if (!result.ok) throw new Error(result.error.message);
    const state = result.state;
    if (state.view.status !== 'complete' || state.config.id !== record.gameId) continue;
    const at = Date.parse(state.events.at(-1)?.at ?? record.savedAt);
    if (!previous || at > latest) {
      previous = state;
      latest = at;
    }
  }
  return previous;
}

/** Replay already accounts for undo, skips and completed turns. An unfinished
 * appearance still owns the cursor. Never infer it from PA totals or stats. */
export function rollPreviousLineup({ config, view }: GameState, batting: readonly string[]): string[] | null {
  if (view.status !== 'complete') return null;
  const remaining = new Set(batting);
  if (remaining.size !== batting.length) return null;
  const returning: string[] = [];
  let first = -1;
  for (const slot of rotateLineup(config.lineup, view.cursor)) {
    // Prefer the final occupant. Restore the starter's place if the sub isn't batting today.
    const current = occupant(view, slot.slotId);
    const id = remaining.has(current) ? current : slot.playerId;
    if (!remaining.delete(id)) continue;
    if (first < 0 && isAvailable(view, slot.slotId)) first = returning.length;
    returning.push(id);
  }
  if (first < 0) return null;
  return [...rotateLineup(returning, first), ...remaining];
}
