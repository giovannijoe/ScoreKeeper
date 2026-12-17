// v0.9.6 (B-205, Q-17): the client mirror of the team permission matrix (Requirement 9).
// The Server decides; this only decides which controls to offer. It must never widen access:
// a capability that is false here may still be offered nowhere, and one that is true here
// can still be refused by the Server.
import { hasRole } from './gateway.ts';
import type { Role } from './gateway.ts';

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
