// v1.3.2 (D-87): seasonView counts exactly the games of an explicit scope; the app chooses them by team ID (src/sync/teamSeason.ts).
// The season figure tests written before D-87 selected their games by team name and year. This test-only helper selects the same games
// the same way and passes them as one team's scope, so each of those tests keeps every expected figure.
import { orderGames, seasonKey, seasonView } from '../../src/domain/library.ts';
import type { LibraryGame, SeasonFilter, SeasonScope, SeasonView } from '../../src/domain/library.ts';

export function nameScope(all: readonly LibraryGame[], key: string): SeasonScope {
  const games = orderGames(all.filter(g => seasonKey(g.summary.teamName, g.summary.date) === key));
  const cut = key.lastIndexOf('|');
  // The team ID is the name part of the key, so `season.key` equals the old name key.
  return { teamId: key.slice(0, cut), teamName: games[0]?.summary.teamName ?? key.slice(0, cut), year: key.slice(cut + 1), gameIds: games.map(g => g.summary.gameId) };
}
export const nameSeason = (all: readonly LibraryGame[], key: string, filter?: SeasonFilter): SeasonView | null => seasonView(all, nameScope(all, key), filter);
