// #99 (WP-3a): cloud game rows for the game index tests. Game IDs are made up. (The WP-3a parity report and its fixture were removed
// in WP-4, #124: a cloud team's season is now its cloud record, src/sync/teamSeason.ts.)
import type { CloudGameRow } from '../../src/sync/gateway.ts';
export function row(id: string, teamId: string, over: Partial<CloudGameRow> = {}): CloudGameRow {
  return {
    id, team_id: teamId, config_hash: `h-${id}`, version: 30, head_hash: `hh-${id}`, status: 'complete', us: 10, them: 8, result: 'W',
    game_date: '2026-06-01', opponent: 'Owls', side: 'home', scorer_user_id: null, scorer_device_id: null, authority_epoch: 1,
    discarded_at: null, updated_at: '2026-06-01T20:00:00Z', ...over,
  };
}
export const CLOUD = 'team-cloud-mav', RENAMED = 'team-cloud-rac', DEVICE = 'team-device-mav', OTHER = 'team-cloud-other';
/** Pilot-shaped rows (doubleheaders, an import, a discarded game, a game with no accepted plays (#93), a game removed here, an earlier
 *  season, a renamed team, a second team) and the IDs of the copies one device holds, including an unsent and an unbound game. */
export const INDEX_ROWS: CloudGameRow[] = [
  row('mav-dh1-0000', CLOUD, { game_date: '2026-06-07' }),
  row('mav-dh2-0000', CLOUD, { game_date: '2026-06-07' }),
  row('mav-imp-0000', CLOUD, { game_date: '2026-05-03' }),
  row('mav-dis-0000', CLOUD, { game_date: '2026-06-14', discarded_at: '2026-06-15T10:00:00Z' }),
  row('mav-emp-0000', CLOUD, { game_date: '2026-06-21', status: 'active', version: 0, result: null }),
  row('mav-hid-0000', CLOUD, { game_date: '2026-06-28' }),
  row('mav-old-0000', CLOUD, { game_date: '2025-08-10' }),
  row('rac-pre-0000', RENAMED, { game_date: '2026-04-12' }),
  row('rac-new-0000', RENAMED, { game_date: '2026-06-02' }),
  row('oth-sam-0000', OTHER, { game_date: '2026-06-09' }),
];
export const INDEX_COPY_IDS = ['mav-dh1-0000', 'mav-dh2-0000', 'mav-imp-0000', 'mav-dis-0000', 'mav-old-0000', 'mav-uns-0000', 'dev-own-0000',
  'dev-qck-0000', 'rac-pre-0000', 'rac-new-0000', 'oth-sam-0000'];
