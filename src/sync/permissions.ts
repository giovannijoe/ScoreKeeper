// v0.9.6 (B-205, Q-17): the client mirror of the team permission matrix (Requirement 9).
// The Server decides; this only decides which controls to offer. It must never widen access:
// a capability that is false here may still be offered nowhere, and one that is true here
// can still be refused by the Server.
import { hasRole } from './gateway.ts';
import type { CloudGameRow, Role } from './gateway.ts';

/** #149 (D-111): the exact Scorer explanation used by Account & sync and the engine refusal. */
export const KEEP_MY_GAME_SCORER_MESSAGE = 'Only a Captain or Co-Captain can keep this version as a separate game. Your version stays on this device, and you can download it.';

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
  /** Remove or repoint a started scheduled-game row through the audited Server action (Co-Captain; never a Device_Team, #125 D-110). */
  manageStartedSchedule: boolean;
  /** Keep a Conflict's local log as a separate cloud game, then discard the original for the team (Captain or Co-Captain).
   *  #149 (D-111): an app rule only, not a Server permission boundary: the Server still lets a Scorer create games. */
  keepMyGame: boolean;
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
  /** Restore (undiscard) a game discarded for the team, and preview it first (Captain, D-25; #85, D-94 (4)). Never a Device_Team. */
  restoreGames: boolean;
}

const NOTHING: TeamCapabilities = {
  view: false, score: false, editRoster: false, schedule: false, manageMembers: false,
  assignCaptains: false, deleteTeam: false, transfer: false, access: false, restoreGames: false, manageStartedSchedule: false,
  keepMyGame: false,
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
    manageStartedSchedule: hasRole(role, 'co_captain'),
    // #149 (D-111): app rule for Keep my game; the Server's create_game still allows a Scorer, so this is not a security boundary.
    keepMyGame: hasRole(role, 'co_captain'),
    manageMembers: captain,
    // Owner powers come from ownership alone (the Server also keeps the Owner a Captain).
    assignCaptains: isOwner,
    deleteTeam: isOwner,
    transfer: isOwner,
    access: captain || isOwner,
    // The Server's undiscard_game requires the Captain role (`owner`); the Owner always holds it.
    restoreGames: captain,
  };
}

/** #131 (audit B1): a team created while signed in is a Device_Team when the Server has said this account may not create cloud teams
 *  (a Standard User), also when that answer is fetched at creation because it had not loaded yet. With no answer at all (offline), the
 *  team keeps its cloud intent, so a League Admin's team uploads on reconnect (D-84 principle 1); the Server still decides. */
export const newTeamInCloud = (canCreateTeams: boolean | null | undefined): boolean => canCreateTeams !== false;

/** D-25: Captain, Co-Captain, or the person who holds the game's scoring may discard it for the whole team. The Server decides
 *  (discard_game); this only chooses what to offer. Moved here from gameIntegrity.ts (#84), which re-exports it. */
export function mayDiscardForTeam(role: Role | null | undefined, row: Pick<CloudGameRow, 'scorer_user_id' | 'discarded_at'> | null | undefined, userId: string | null | undefined): boolean {
  if (!row || row.discarded_at || !hasRole(role, 'scorer')) return false;
  return hasRole(role, 'co_captain') || (!!userId && row.scorer_user_id === userId);
}

/** D-27: Captain (role `owner`) or Co-Captain reopens a Final game. The Server decides (`reopen_game`). */
export const mayReopen = (role: Role | null | undefined, row: Pick<CloudGameRow, 'status' | 'discarded_at'> | null | undefined): boolean =>
  !!row && row.status === 'complete' && !row.discarded_at && hasRole(role, 'co_captain');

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

export type GameActionId = 'resume' | 'claim' | 'takeOver' | 'reopen' | 'discardTeam' | 'discardDevice' | 'removeDownload' | 'restore' | 'saveFile' | 'addToTeam';
export type GameLifecycle = 'live' | 'final' | 'discarded';
export type GameCopyState = 'not-here' | 'scoring-here' | 'following' | 'device-only' | 'needs-review' | 'unknown';
export type GameHolder = 'this-device' | 'other-device' | 'nobody' | 'unknown';
export interface GameAction { allowed: boolean; reason: string | null }
export type GameActions = Record<GameActionId, GameAction>;
export interface GameActionsInput extends GameDiscardInput {
  /** The cloud row's lifecycle (discarded takes precedence over the row status). */
  lifecycle: GameLifecycle;
  copy: GameCopyState;
  holder: GameHolder;
  /** False for a guest/device-only game. */
  teamGame: boolean;
  /** D-100 (#69): the cloud team a device-only game would be added to (a team of this account whose name matches the game's), with
   *  the account's Team_Role there. Absent or null when no cloud team matches. */
  addTarget?: { role: Role | null; several?: boolean } | null;
}

export const GAME_ACTION_REASON = {
  discarded: 'Restore this game to use it.',
  scoringHere: 'This device is scoring this game.',
  notHere: 'This game is not on this device.',
  onlyScorer: 'Only a team member who may score can do this.',
  onlyDiscard: 'Only a Captain, Co-Captain, or this game’s scorer can discard it for the team.',
  onlyReopen: 'Only a Captain or Co-Captain can reopen a Final game.',
  finalForReopen: 'Only a Final game can be reopened.',
  onlyTakeOver: 'Only a Captain, or the person scoring on another device, can take over.',
  takeOverFinal: 'A Final game cannot be taken over.',
  takeOverNobody: 'No other device is scoring this game.',
  claimFinal: 'This game is Final. A Captain or Co-Captain reopens it first.',
  claimHeld: 'Another device is scoring this game.',
  claimUnknown: 'Sync first to see who is scoring this game.',
  onlyRestore: 'Only a Captain can restore a game for the team.',
  saveFile: 'Restore this game to save its file.',
  addToTeam: 'This game already belongs to a team.',
  addToTeamNone: 'No cloud team of this account has this game’s team name.',
  addToTeamSeveral: 'More than one of your cloud teams has this game’s team name. Save the game file, then import it in that team’s Games.',
  removed: 'This device has no copy of this game to remove.',
} as const;

const action = (allowed: boolean, reason: string | null = null): GameAction => ({ allowed, reason: allowed ? null : reason });

/**
 * D-91 (WP-6): every action on the read-only Game page, with the reason it is unavailable. Screens render these; they never
 * derive their own. The Server remains the authority. Discard uses the same capability as every other path (#84).
 */
export function gameActions(input: GameActionsInput): GameActions {
  const { role, row, userId, teamGame, lifecycle, copy, holder, online } = input;
  const discarded = lifecycle === 'discarded';
  const scoringHere = copy === 'scoring-here' || (copy === 'device-only' && holder === 'this-device');
  const discard = gameDiscard(input);
  const takeOverAllowed = teamGame && !discarded && lifecycle === 'live' && holder === 'other-device'
    && hasRole(role, 'scorer') && (role === 'owner' || (!!userId && !!row && row.scorer_user_id === userId));
  return {
    resume: action(
      !discarded && lifecycle === 'live' && scoringHere,
      discarded ? GAME_ACTION_REASON.discarded : copy === 'following' || copy === 'not-here' ? GAME_ACTION_REASON.notHere : 'Resume is only for a game this device is scoring.',
    ),
    // The Server allows a claim when nobody scores a live game (claim_scoring); the same rule as Score's ScoringElsewhere.
    claim: action(
      teamGame && !discarded && lifecycle === 'live' && holder === 'nobody' && hasRole(role, 'scorer'),
      discarded ? GAME_ACTION_REASON.discarded
        : lifecycle !== 'live' ? GAME_ACTION_REASON.claimFinal
        : !teamGame || holder === 'this-device' ? GAME_ACTION_REASON.scoringHere
        : holder === 'other-device' ? GAME_ACTION_REASON.claimHeld
        : holder !== 'nobody' ? GAME_ACTION_REASON.claimUnknown
        : GAME_ACTION_REASON.onlyScorer,
    ),
    takeOver: action(
      takeOverAllowed,
      discarded ? GAME_ACTION_REASON.discarded
        : lifecycle !== 'live' ? GAME_ACTION_REASON.takeOverFinal
        : holder === 'this-device' ? GAME_ACTION_REASON.scoringHere
        : holder !== 'other-device' ? GAME_ACTION_REASON.takeOverNobody
        : !hasRole(role, 'scorer') ? GAME_ACTION_REASON.onlyScorer
        : GAME_ACTION_REASON.onlyTakeOver,
    ),
    reopen: action(
      teamGame && !discarded && lifecycle === 'final' && hasRole(role, 'co_captain'),
      discarded ? GAME_ACTION_REASON.discarded
        : lifecycle !== 'final' ? GAME_ACTION_REASON.finalForReopen
        : GAME_ACTION_REASON.onlyReopen,
    ),
    discardTeam: action(
      teamGame && !discarded && discard.team,
      discarded ? GAME_ACTION_REASON.discarded
        : discard.reason
        ?? (!hasRole(role, 'scorer') ? GAME_ACTION_REASON.onlyScorer : GAME_ACTION_REASON.onlyDiscard),
    ),
    discardDevice: action(
      !discarded && (!teamGame || discard.device),
      discarded ? GAME_ACTION_REASON.discarded : !teamGame ? null : discard.reason,
    ),
    removeDownload: action(
      teamGame && !discarded && (copy === 'following' || copy === 'needs-review'),
      discarded ? GAME_ACTION_REASON.discarded
        : copy === 'scoring-here' ? GAME_ACTION_REASON.scoringHere
        : copy === 'not-here' ? GAME_ACTION_REASON.removed
        : null,
    ),
    restore: action(
      teamGame && discarded && hasRole(role, 'owner'),
      !discarded ? 'This game is not discarded.' : GAME_ACTION_REASON.onlyRestore,
    ),
    saveFile: action(!discarded, discarded ? GAME_ACTION_REASON.saveFile : null),
    // D-67, D-100: a device-only game joins a cloud team only where the account is Scorer or above (the Server checks it again on
    // upload). Nothing is added without the confirmation the screen asks first.
    addToTeam: action(
      !teamGame && !discarded && copy === 'device-only' && !input.addTarget?.several && hasRole(input.addTarget?.role ?? null, 'scorer'),
      teamGame ? GAME_ACTION_REASON.addToTeam : discarded ? GAME_ACTION_REASON.discarded
        : !input.addTarget ? GAME_ACTION_REASON.addToTeamNone
        : input.addTarget.several ? GAME_ACTION_REASON.addToTeamSeveral : GAME_ACTION_REASON.onlyScorer,
    ),
  };
}

const sameTeamName = (a: string, b: string) => a.trim().replace(/\s+/gu, ' ').toLocaleLowerCase() === b.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
/** D-67, D-100: the cloud team a device-only game can be added to, from this account's cloud teams with the game's team name and the
 *  Server's Team_Role in each. Eligibility (Scorer or above) is checked before a team is chosen, so a Viewer match never hides a
 *  Scorer match (#69 review). When several teams of that name qualify, none is chosen (`several`): the names cannot tell them apart.
 *  With no qualifying team, the first match is returned so the action can say the role is missing. Null when no name matches. */
export function addToTeamTarget<T extends { name: string }>(teamName: string, teams: readonly { team: T; role: Role | null }[]):
  { team: T; role: Role | null; several?: true } | null {
  const named = teams.filter(t => sameTeamName(t.team.name, teamName));
  const eligible = named.filter(t => hasRole(t.role, 'scorer'));
  if (eligible.length > 1) return { ...eligible[0], several: true };
  return eligible[0] ?? named[0] ?? null;
}
