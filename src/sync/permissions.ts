// v0.9.6 (B-205, Q-17): the client mirror of the team permission matrix (Requirement 9).
// The Server decides; this only decides which controls to offer. It must never widen access:
// a capability that is false here may still be offered nowhere, and one that is true here
// can still be refused by the Server.
import { hasRole } from './gateway.ts';
import type { CloudGameRow, Role } from './gateway.ts';

export interface TeamCapabilityInput {
  /** The account's Team_Role in this team; null for a non-member or a Device_Team. */
  role?: Role | null;
  /** True only when teams.owned_by is this account (the Server keeps the Owner a Captain). */
  isOwner?: boolean;
  /** A team that exists only on this device: no Server, no membership, no Access section. */
  deviceOnly?: boolean;
}

export interface TeamCapabilities {
  /** View team, roster, schedule, games, statistics and scorebooks (Viewer). */
  view: boolean;
  /** Start, claim, resume and score games (Scorer). */
  score: boolean;
  /** Edit roster, saved lineups, team name and type (Co-Captain). */
  editRoster: boolean;
  /** Schedule, edit and cancel games; prepare scheduled lineups (Co-Captain). */
  schedule: boolean;
  /** Invite, change and remove Co-Captains, Scorers and Viewers (Captain). */
  manageMembers: boolean;
  /** Invite, promote, demote or remove a Captain (Owner only, Q-17). */
  assignCaptains: boolean;
  /** Delete the team (Owner only, Q-17). */
  deleteTeam: boolean;
  /** Transfer ownership (Owner only, Q-17). */
  transfer: boolean;
  /** Show the team's Access section (Captain or Owner; never for a Device_Team). */
  access: boolean;
}

const NOTHING: TeamCapabilities = {
  view: false, score: false, editRoster: false, schedule: false, manageMembers: false,
  assignCaptains: false, deleteTeam: false, transfer: false, access: false,
};

/**
 * Requirement 9 matrix, evaluated for one account in one team.
 * Owner powers come from `isOwner`, never from the Captain role alone: a Captain
 * who is not the Owner keeps every Captain action but not the Owner ones.
 */
export function teamCapabilities({ role, isOwner = false, deviceOnly = false }: TeamCapabilityInput): TeamCapabilities {
  // Requirement 9.6: local work is unrestricted; there is no Access section.
  if (deviceOnly) {
    return { ...NOTHING, view: true, score: true, editRoster: true, schedule: true };
  }
  const captain = hasRole(role, 'owner');
  return {
    view: hasRole(role, 'viewer'),
    score: hasRole(role, 'scorer'),
    editRoster: hasRole(role, 'co_captain'),
    schedule: hasRole(role, 'co_captain'),
    manageMembers: captain,
    // Owner powers come from ownership alone (the Server also keeps the Owner a Captain).
    assignCaptains: isOwner,
    deleteTeam: isOwner,
    transfer: isOwner,
    access: captain || isOwner,
  };
}

/** D-25: Captain, Co-Captain, or the person who holds the game's scoring may discard it for the whole team. The Server decides
 *  (discard_game); this only chooses what to offer. Moved here from gameIntegrity.ts (#84), which re-exports it. */
export function mayDiscardForTeam(role: Role | null | undefined, row: Pick<CloudGameRow, 'scorer_user_id' | 'discarded_at'> | null | undefined, userId: string | null | undefined): boolean {
  if (!row || row.discarded_at || !hasRole(role, 'scorer')) return false;
  return hasRole(role, 'co_captain') || (!!userId && row.scorer_user_id === userId);
}

export interface GameDiscardInput {
  /** The account's Team_Role in the game's cloud team (from the Server); null for a device-only game or a non-member. */
  role?: Role | null;
  /** The game's cloud row as this device last read it (the sync snapshot or the game index); null when the cloud lists no row. */
  row?: Pick<CloudGameRow, 'scorer_user_id' | 'discarded_at'> | null;
  userId?: string | null;
  /** Plays on this device's copy that the team has not accepted (the larger of the upload count and the index's count). */
  unsent?: number | null;
  /** A scheduled start whose cloud link is still waiting (pending or offline). */
  awaitingLink?: boolean;
  /** An open Conflict for this game on this device. */
  conflict?: boolean;
  /** The cloud can be reached now. */
  online: boolean;
}
/** What Discard does for one game copy on this device. `team`: discard for the whole team (then the copy leaves this device too).
 *  `device`: remove the copy from this device only. When neither is possible, `reason` says why in plain words. */
export interface GameDiscard { team: boolean; device: boolean; reason: string | null }

export const DISCARD_REASON = {
  link: 'Review the scheduled start in Account & sync before discarding this game.',
  unsent: 'This game has plays that are not in the cloud yet. Sync, or download them under Account & sync, before discarding it.',
} as const;

/** #84 (WP-3b): one discard capability for every path (Stats → Games, the post-game box score, Game ⋯), so the same role and copy
 *  state always see the same action, or the same reason it is unavailable. Unsent plays, a waiting start link or an open Conflict
 *  block both actions: removing the copy would lose plays the cloud lacks. Offline, a team discard is not offered and the device
 *  removal stays available (the prompt says the team discard needs a connection). */
export function gameDiscard({ role, row, userId, unsent, awaitingLink, conflict, online }: GameDiscardInput): GameDiscard {
  if (awaitingLink) return { team: false, device: false, reason: DISCARD_REASON.link };
  if (conflict || (unsent ?? 0) > 0) return { team: false, device: false, reason: DISCARD_REASON.unsent };
  return { team: online && mayDiscardForTeam(role, row, userId), device: true, reason: null };
}
