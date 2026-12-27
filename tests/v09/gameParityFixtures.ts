// #99 (WP-3a): fixtures for the game index and the parity report. Shaped after the pilot: legacy team names, an import under an
// older name, a renamed team, doubleheaders, a namesake device team, a discarded game, a game with no accepted plays (#93), an
// unsent game and a game not downloaded here. Game IDs are made up.
import type { CloudGameRow } from '../../src/sync/gateway.ts';
import type { ParityInput } from '../../src/sync/gameParity.ts';

export function row(id: string, teamId: string, over: Partial<CloudGameRow> = {}): CloudGameRow {
  return {
    id, team_id: teamId, config_hash: `h-${id}`, version: 30, head_hash: `hh-${id}`, status: 'complete', us: 10, them: 8, result: 'W',
    game_date: '2026-06-01', opponent: 'Owls', side: 'home', scorer_user_id: null, scorer_device_id: null, authority_epoch: 1,
    discarded_at: null, updated_at: '2026-06-01T20:00:00Z', ...over,
  };
}

export const CLOUD = 'team-cloud-mav', RENAMED = 'team-cloud-rac', DEVICE = 'team-device-mav', OTHER = 'team-cloud-other';

/** One device, signed in, holding a cloud team "Mavericks", a cloud team renamed to "Raccoons Blue", a device team also named
 *  "Mavericks" (namesake), and copies of their games. */
export const PARITY_FIXTURE: ParityInput = {
  teams: [
    { teamId: CLOUD, name: 'Mavericks', deviceOnly: false },
    { teamId: RENAMED, name: 'Raccoons Blue', deviceOnly: false },
    { teamId: DEVICE, name: 'Mavericks', deviceOnly: true },
  ],
  rows: [
    // Doubleheader, both Final and downloaded: same date, opponent and side, two IDs.
    row('mav-dh1-0000', CLOUD, { game_date: '2026-06-07' }),
    row('mav-dh2-0000', CLOUD, { game_date: '2026-06-07' }),
    // Imported to the team (D-67) from a legacy file that typed the team as "Mavs".
    row('mav-imp-0000', CLOUD, { game_date: '2026-05-03' }),
    // Discarded for the team; this device still holds a copy (before D-77 reaches it).
    row('mav-dis-0000', CLOUD, { game_date: '2026-06-14', discarded_at: '2026-06-15T10:00:00Z' }),
    // Started, no accepted plays yet (#93): no device has a copy.
    row('mav-emp-0000', CLOUD, { game_date: '2026-06-21', status: 'active', version: 0, result: null }),
    // Listed but removed from this device.
    row('mav-hid-0000', CLOUD, { game_date: '2026-06-28' }),
    // A previous season of the same team.
    row('mav-old-0000', CLOUD, { game_date: '2025-08-10' }),
    // The renamed team: games scored before the rename carry the old name.
    row('rac-pre-0000', RENAMED, { game_date: '2026-04-12' }),
    row('rac-new-0000', RENAMED, { game_date: '2026-06-02' }),
    // Another cloud team's game this account reads (a second membership) with the same team name typed in.
    row('oth-sam-0000', OTHER, { game_date: '2026-06-09' }),
  ],
  games: [
    { gameId: 'mav-dh1-0000', teamName: 'Mavericks', date: '2026-06-07', boundTeamId: CLOUD },
    { gameId: 'mav-dh2-0000', teamName: ' mavericks ', date: '2026-06-07', boundTeamId: CLOUD },
    { gameId: 'mav-imp-0000', teamName: 'Mavs', date: '2026-05-03', boundTeamId: CLOUD },
    { gameId: 'mav-dis-0000', teamName: 'Mavericks', date: '2026-06-14', boundTeamId: CLOUD },
    { gameId: 'mav-old-0000', teamName: 'Mavericks', date: '2025-08-10', boundTeamId: CLOUD },
    // Scored for the cloud team at the field, not uploaded yet.
    { gameId: 'mav-uns-0000', teamName: 'Mavericks', date: '2026-06-30', boundTeamId: CLOUD },
    // The namesake device team's own game (started for the device team).
    { gameId: 'dev-own-0000', teamName: 'Mavericks', date: '2026-06-08', boundTeamId: DEVICE },
    // A field-fallback Quick Game typed as "Mavericks", bound to nothing.
    { gameId: 'dev-qck-0000', teamName: 'MAVERICKS', date: '2026-06-16', boundTeamId: null },
    { gameId: 'rac-pre-0000', teamName: 'Raccoons', date: '2026-04-12', boundTeamId: RENAMED },
    { gameId: 'rac-new-0000', teamName: 'Raccoons Blue', date: '2026-06-02', boundTeamId: RENAMED },
    { gameId: 'oth-sam-0000', teamName: 'Mavericks', date: '2026-06-09', boundTeamId: OTHER },
  ],
};
