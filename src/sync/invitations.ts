// WP-5a (#74): an invitation code is hexadecimal, so removing every whitespace character on this device before preview and accept is
// safe. The Server trims only the space character (btrim), so a pasted newline, tab, non-breaking space or an internal space used to
// fail as "not valid for this email".
import type { SyncSnapshot } from './engine.ts';

export const normalizeInvitationCode = (code: string): string => code.replace(/\s/gu, '');

/** WP-5a review (#116): what actually reached this device after a join was accepted. `missing` is null when it cannot be counted. */
export type JoinOutcome = { kind: 'downloaded' } | { kind: 'games-missing'; missing: number | null } | { kind: 'not-downloaded' };

/**
 * Judged from this account's local copies, not from the sync phase alone: a round can finish idle after one game's download failed,
 * and the snapshot lists a team as soon as the account has a role on it. A game with no accepted plays is never downloaded (#93), and a
 * discarded game is not expected here.
 */
export function joinOutcome(snap: Pick<SyncSnapshot, 'phase' | 'index'> | null, teamId: string, teamOnDevice: boolean): JoinOutcome {
  if (!teamOnDevice) return { kind: 'not-downloaded' };
  if (!snap || snap.phase !== 'idle' || !snap.index) return { kind: 'games-missing', missing: null };
  let missing = 0;
  for (const g of snap.index.values()) {
    if (g.teamId === teamId && g.lifecycle !== 'discarded' && (g.acceptedVersion ?? 0) > 0 && g.copy === 'not-here') missing++;
  }
  return missing ? { kind: 'games-missing', missing } : { kind: 'downloaded' };
}

export function joinMessage(team: string, role: string, outcome: JoinOutcome): string {
  const joined = `You joined ${team} as ${role}.`;
  if (outcome.kind === 'downloaded') return `${joined} Its roster and games are on this device now.`;
  if (outcome.kind === 'not-downloaded') return `${joined} Its roster and games have not downloaded yet. Try again when the connection is back.`;
  const games = outcome.missing === null ? 'Some games have' : outcome.missing === 1 ? '1 game has' : `${outcome.missing} games have`;
  return `${joined} Its roster is on this device. ${games} not downloaded yet; ${outcome.missing === 1 ? 'it is' : 'they are'} tried again at the next sync.`;
}
