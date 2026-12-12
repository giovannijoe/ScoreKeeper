// v0.9.4 (B-101, B-106): rules the app applies before it asks the cloud, so the screens offer only what the server will accept.
// The server stays the authority (discard_game, undiscard_game, reopen_game); these only decide what is shown.
import { hasRole } from './gateway.ts';
import type { CloudGameRow, Role } from './gateway.ts';

/** D-25: Captain, Co-Captain, or the person who holds the game's scoring may discard it for the whole team. */
export function mayDiscardForTeam(role: Role | null | undefined, row: Pick<CloudGameRow, 'scorer_user_id' | 'discarded_at'> | null | undefined, userId: string | null | undefined): boolean {
  if (!row || row.discarded_at || !hasRole(role, 'scorer')) return false;
  return hasRole(role, 'co_captain') || (!!userId && row.scorer_user_id === userId);
}
/** D-27: Captain or Co-Captain reopen a Final game. */
export const mayReopen = (role: Role | null | undefined, row: Pick<CloudGameRow, 'status' | 'discarded_at'> | null | undefined): boolean =>
  !!row && row.status === 'complete' && !row.discarded_at && hasRole(role, 'co_captain');

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === (b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
/** D-26: active cloud games of the same team, date and opponent as a game about to start (a warning, never a block).
 *  Discarded and Final games, and the new game itself, are not counted. A game with no plays yet is counted: it is still a duplicate. */
export function duplicateGames(rows: readonly CloudGameRow[], teamId: string, date: string, opponent: string, newGameId?: string): CloudGameRow[] {
  return rows.filter(r => r.team_id === teamId && r.id !== newGameId && !r.discarded_at && r.status === 'active' && r.game_date === date && same(r.opponent, opponent));
}
/** The in-progress-elsewhere list: a cloud game with no plays yet is not a game in progress (B-101). */
export const inProgressElsewhere = (row: Pick<CloudGameRow, 'discarded_at' | 'status' | 'version'>): boolean => !row.discarded_at && row.status === 'active' && row.version > 0;
