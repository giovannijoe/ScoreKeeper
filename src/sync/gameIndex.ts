// v1.2.4 (#99, WP-3a, D-78): one entry per game ID on this device, for this account. A pure read: no store, no stored totals, no
// persisted format. It combines the team record (the cloud game rows this account may read) with the device's own facts (library
// copies and their team bindings, acknowledgements, Conflicts, plan links). Screens adopt it one by one (#100 first; WP-3b next).
// Statistics stay derived from plays; the index only says which game is which and what state it is in.
import type { CloudGameRow } from './gateway.ts';
import type { LibrarySummary } from '../domain/library.ts';

/** The game's state for the team. The server's row decides for a team game; the device's copy for a device-only game. */
export type GameLifecycle = 'live' | 'final' | 'discarded';
/** The copy's relationship to the team on this device (audit 3.1, principle 4). */
export type CopyState = 'scoring-here' | 'following' | 'device-only' | 'needs-review' | 'not-here' | 'unknown';
/** Who holds scoring, as far as this device knows (the same values as the sync snapshot's `scorer`). */
export type Holder = 'this-device' | 'other-device' | 'nobody' | 'unknown';

/** One copy of a game this device holds (a library copy or the open game). */
export interface LocalCopy {
  gameId: string;
  plays: number;
  final: boolean;
  open: boolean;
  /** The cloud team this account's copy is bound to on this device; `uploads` when this device sends its plays. */
  team?: { teamId: string; uploads: boolean };
  /** The device team chosen at Start (device-only games). */
  deviceTeamId?: string;
  /** Plays the team has not accepted. Null when acceptance of the local history cannot be established. */
  unsent: number | null;
  /** The upload or the prepared link requires review, or the histories demonstrably diverge. */
  needsReview?: boolean;
}
export interface GameIndexInput {
  /** The team record: game rows of teams this account may read (including discarded rows). */
  rows: readonly CloudGameRow[];
  local: readonly LocalCopy[];
  /** Game IDs with an open Conflict on this device (the cloud game ID and the local game ID of each Conflict). */
  conflicts: ReadonlySet<string>;
  /** Plan links: a started plan's game, or a game started here from a plan whose link is pending or refused. */
  plans: readonly { teamId: string; planId: string; gameId: string }[];
  device: { userId: string | null; deviceId: string | null };
}
export interface GameIndexEntry {
  gameId: string;
  /** The team the game belongs to: the cloud team for a team game, the device team for a device-only game; null when unbound. */
  teamId: string | null;
  lifecycle: GameLifecycle;
  copy: CopyState;
  /** Plays the team has accepted (the cloud row's version); null for a game the cloud has no row for. */
  acceptedVersion: number | null;
  /** Plays on this device's copy; null when it is not here. */
  localPlays: number | null;
  unsent: number | null;
  holder: Holder;
  planId: string | null;
  open: boolean;
}
export type GameIndex = ReadonlyMap<string, GameIndexEntry>;

export const lifecycleOfRow = (row: Pick<CloudGameRow, 'discarded_at' | 'status'>): GameLifecycle =>
  row.discarded_at ? 'discarded' : row.status === 'complete' ? 'final' : 'live';
const holderOfRow = (row: CloudGameRow, device: GameIndexInput['device']): Holder =>
  !row.scorer_device_id ? 'nobody'
    : row.scorer_device_id === device.deviceId && row.scorer_user_id === device.userId ? 'this-device' : 'other-device';

/** The index: one entry per game ID found in the team record or on this device. */
export function gameIndex(input: GameIndexInput): Map<string, GameIndexEntry> {
  const rows = new Map(input.rows.map(r => [r.id, r]));
  const local = new Map(input.local.map(c => [c.gameId, c]));
  const plans = new Map<string, string>();
  for (const p of input.plans) if (!plans.has(p.gameId)) plans.set(p.gameId, p.planId);
  const out = new Map<string, GameIndexEntry>();
  for (const id of new Set([...rows.keys(), ...local.keys()])) {
    const row = rows.get(id), copy = local.get(id);
    const holder: Holder = row ? holderOfRow(row, input.device)
      : copy?.team ? (copy.team.uploads ? 'this-device' : 'unknown') : 'this-device';
    let state: CopyState;
    if (input.conflicts.has(id) || copy?.needsReview) state = 'needs-review';
    else if (row) {
      if (!copy) state = 'not-here';
      else if (holder === 'this-device' && copy.team?.uploads) state = 'scoring-here';
      else if (copy.unsent === null) state = 'unknown';
      else state = copy.unsent > 0 ? 'needs-review' : 'following';
    }
    else if (copy?.team) state = copy.team.uploads ? 'scoring-here' : 'unknown';
    else state = 'device-only';
    out.set(id, {
      gameId: id,
      teamId: row?.team_id ?? copy?.team?.teamId ?? copy?.deviceTeamId ?? null,
      lifecycle: row ? lifecycleOfRow(row) : copy?.final ? 'final' : 'live',
      copy: state,
      acceptedVersion: row ? row.version : null,
      localPlays: copy ? copy.plays : null,
      unsent: copy ? copy.unsent : 0,
      holder,
      planId: plans.get(id) ?? null,
      open: copy?.open ?? false,
    });
  }
  return out;
}

/** #100: a started plan stays under Started while its game is live, or while this device does not know the game's state yet. A
 *  Final game moves to the team's completed games; a game discarded for the team leaves the schedule (a restore brings it back). */
export const showsAsStarted = (entry: Pick<GameIndexEntry, 'lifecycle'> | null | undefined): boolean =>
  !entry || entry.lifecycle === 'live';
/** D-104: the lifecycle every screen shows for a game. Reopen (D-27) sets the cloud row to active while the plays still end with
 *  the game's ending. Once the row holds every play this device has, the row decides, so a reopened game is live until its next
 *  accepted change locks it again. While this device has plays the team has not accepted, or the cloud has no row, this device's
 *  copy is ahead and decides (`localFinal`: whether that copy's plays end the game). */
export function shownLifecycle(
  entry: Pick<GameIndexEntry, 'lifecycle' | 'acceptedVersion' | 'unsent'> | null | undefined,
  localFinal: boolean,
): GameLifecycle {
  if (entry?.lifecycle === 'discarded') return 'discarded';
  if (entry && entry.acceptedVersion !== null && entry.unsent === 0) return entry.lifecycle;
  return localFinal ? 'final' : 'live';
}
/** D-104: a copy whose plays are Final while the team has reopened the game (the Game page badge reads "Reopened"). */
export const reopenedCopy = (entry: Parameters<typeof shownLifecycle>[0], localFinal: boolean): boolean =>
  localFinal && shownLifecycle(entry, true) === 'live';
/** D-104: a library summary as the lists show it. A reopened game is listed as in progress; nothing else changes. For lists only:
 *  a cloud team's season reads the row's lifecycle itself (src/sync/teamSeason.ts, D-79), so a reopened game leaves it until Final. */
export function shownSummary<T extends Pick<LibrarySummary, 'status' | 'result'>>(summary: T, entry: Parameters<typeof shownLifecycle>[0]): T {
  return summary.status === 'complete' && reopenedCopy(entry, true) ? { ...summary, status: 'active', result: 'live' } : summary;
}
