// v1.2.4 (#99, WP-3a, NEW-8): a read-only parity report. For each team and season year it compares the game IDs today's views
// include (the device's copies whose team name and year match: src/domain/library.ts seasonKey) with the game IDs the team would
// include by team ID (D-78: a cloud team's games are the rows its server record lists and has not discarded; a device team's are
// the copies started for it). It gives the reason for every difference. It is evidence for #68 (D-79, D-80) and changes nothing:
// no screen counts from it.
import { seasonKey } from '../domain/library.ts';
import type { CloudGameRow } from './gateway.ts';

export interface ParityTeam { teamId: string; name: string; deviceOnly: boolean }
/** A copy today's views read (a library copy, or the open game when this account may read it). */
export interface ParityGame {
  gameId: string; teamName: string; date: string;
  /** The team this copy is bound to on this device: a cloud team binding or the device team chosen at Start; null when unbound. */
  boundTeamId: string | null;
}
export interface ParityInput { teams: readonly ParityTeam[]; games: readonly ParityGame[]; rows: readonly CloudGameRow[] }
export type ParityReason =
  /** Counted by name only: an unbound game typed with this team's name (device-only, guest or an old import). */
  | 'unbound-same-name'
  /** Counted by name only: a game of another team with the same name (a namesake device team or cloud team). */
  | 'other-team-same-name'
  /** Counted by name only: the team discarded this game; this device still holds a copy. */
  | 'discarded-for-team'
  /** Counted by name only: bound to this team but not in its list yet (not uploaded, or its start link is pending). */
  | 'not-in-team-list'
  /** Counted by team ID only: the copy here carries a different team name (a legacy name, an import, a rename). */
  | 'different-name'
  /** Counted by team ID only: the team lists the game, but this device holds no copy (not downloaded, or removed here). */
  | 'not-on-this-device'
  /** Counted by team ID only: the team lists the game with no accepted plays, so no device downloads it yet. */
  | 'no-accepted-plays';
export interface ParityDifference { gameId: string; side: 'name-only' | 'team-only'; reason: ParityReason }
export interface ParityRow { teamId: string; name: string; deviceOnly: boolean; year: string; byName: string[]; byTeamId: string[]; differences: ParityDifference[] }

const yearOf = (date: string | null | undefined) => date && /^\d{4}/u.test(date) ? date.slice(0, 4) : '????';

export function parityReport(input: ParityInput): ParityRow[] {
  const rows = new Map(input.rows.map(r => [r.id, r]));
  const copies = new Map(input.games.map(g => [g.gameId, g]));
  const out: ParityRow[] = [];
  for (const team of input.teams) {
    // Today: every copy whose team name and year match the team's name (the year comes from the game date).
    const byName = new Map<string, string>(); // game ID -> year
    for (const g of input.games) {
      const year = yearOf(g.date);
      if (seasonKey(g.teamName, g.date) === seasonKey(team.name, `${year}-01-01`)) byName.set(g.gameId, year);
    }
    // By team ID: the cloud team's listed, undiscarded rows; a device team's own copies.
    const byTeam = new Map<string, string>();
    if (team.deviceOnly) { for (const g of input.games) if (g.boundTeamId === team.teamId) byTeam.set(g.gameId, yearOf(g.date)); }
    else for (const r of input.rows) if (r.team_id === team.teamId && !r.discarded_at) byTeam.set(r.id, yearOf(r.game_date ?? copies.get(r.id)?.date));
    const years = [...new Set([...byName.values(), ...byTeam.values()])].sort();
    for (const year of years) {
      const names = [...byName].filter(([, y]) => y === year).map(([id]) => id).sort();
      const ids = [...byTeam].filter(([, y]) => y === year).map(([id]) => id).sort();
      const inIds = new Set(ids), inNames = new Set(names);
      const differences: ParityDifference[] = [];
      for (const id of names) if (!inIds.has(id)) {
        const row = rows.get(id), owner = row?.team_id ?? copies.get(id)?.boundTeamId ?? null;
        const reason: ParityReason = owner === null ? 'unbound-same-name' : owner !== team.teamId ? 'other-team-same-name'
          : row?.discarded_at ? 'discarded-for-team' : 'not-in-team-list';
        differences.push({ gameId: id, side: 'name-only', reason });
      }
      for (const id of ids) if (!inNames.has(id)) {
        const copy = copies.get(id);
        const reason: ParityReason = copy ? 'different-name' : rows.get(id)?.version === 0 ? 'no-accepted-plays' : 'not-on-this-device';
        differences.push({ gameId: id, side: 'team-only', reason });
      }
      out.push({ teamId: team.teamId, name: team.name, deviceOnly: team.deviceOnly, year, byName: names, byTeamId: ids, differences });
    }
  }
  return out;
}

const REASON_TEXT: Record<ParityReason, string> = {
  'unbound-same-name': 'unbound game with the same team name (device-only, guest or old import)',
  'other-team-same-name': 'belongs to another team with the same name',
  'discarded-for-team': 'discarded for the team; a copy is still on this device',
  'not-in-team-list': 'bound to this team but not in its list yet (not uploaded or start link pending)',
  'different-name': 'in the team list; the copy here has a different team name (legacy name, import or rename)',
  'not-on-this-device': 'in the team list; no copy on this device',
  'no-accepted-plays': 'in the team list with no accepted plays (nothing to download yet)',
};
/** The report as Markdown, for a pull request or an issue. Game IDs are shortened to 8 characters (public repository). */
export function formatParityReport(rows: readonly ParityRow[], short = (id: string) => id.slice(0, 8)): string {
  const lines = ['| Team | Kind | Year | By name (today) | By team ID | Same |', '|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.name} | ${r.deviceOnly ? 'device' : 'cloud'} | ${r.year} | ${r.byName.length} | ${r.byTeamId.length} | ${r.byName.filter(id => r.byTeamId.includes(id)).length} |`);
  const diffs = rows.flatMap(r => r.differences.map(d => ({ r, d })));
  lines.push('', diffs.length ? '| Team | Kind | Year | Game | Counted | Reason |' : 'No differences.', ...(diffs.length ? ['|---|---|---|---|---|---|'] : []));
  for (const { r, d } of diffs) lines.push(`| ${r.name} | ${r.deviceOnly ? 'device' : 'cloud'} | ${r.year} | \`${short(d.gameId)}\` | ${d.side === 'name-only' ? 'by name only' : 'by team ID only'} | ${REASON_TEXT[d.reason]} |`);
  return lines.join('\n');
}
