// v0.9.4 (B-101, B-106): rules the app applies before it asks the cloud, so the screens offer only what the server will accept.
// The server stays the authority (discard_game, undiscard_game, reopen_game); these only decide what is shown.
import { hasRole } from './gateway.ts';
import type { CloudGameRow, Role } from './gateway.ts';

/** D-25 discard rule: it lives in the permissions mirror (src/sync/permissions.ts, #84); re-exported for existing callers. */
export { mayDiscardForTeam } from './permissions.ts';
/** D-27: Captain or Co-Captain reopen a Final game. */
export const mayReopen = (role: Role | null | undefined, row: Pick<CloudGameRow, 'status' | 'discarded_at'> | null | undefined): boolean =>
  !!row && row.status === 'complete' && !row.discarded_at && hasRole(role, 'co_captain');

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === (b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
/** D-26: active cloud games of the same team, date and opponent as a game about to start (a warning, never a block).
 *  Discarded and Final games, and the new game itself, are not counted. A game with no plays yet is counted: it is still a duplicate. */
export function duplicateGames(rows: readonly CloudGameRow[], teamId: string, date: string, opponent: string, newGameId?: string): CloudGameRow[] {
  return rows.filter(r => r.team_id === teamId && r.id !== newGameId && !r.discarded_at && r.status === 'active' && r.game_date === date && same(r.opponent, opponent));
}
/** The in-progress-elsewhere list: an active, not discarded cloud game with plays, or with no plays yet while a device holds its
 *  scoring (#93: the scorer lost signal before the first play reached the cloud, and the Captain must still be able to take over).
 *  An empty game nobody holds is not a game in progress (B-101). Listing a game does not download it (WP-3a). */
export const inProgressElsewhere = (row: Pick<CloudGameRow, 'discarded_at' | 'status' | 'version' | 'scorer_device_id'>): boolean =>
  !row.discarded_at && row.status === 'active' && (row.version > 0 || !!row.scorer_device_id);
