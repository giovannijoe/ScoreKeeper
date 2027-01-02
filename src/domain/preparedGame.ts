// v1.2.2 (WP-2, #94): a prepared game starts once, as prepared. Pure rules, no React, storage or network.
// The server already requires a scheduled start to keep the plan's opponent, date and side (start_scheduled_game); the client
// keeps the plan's team, opponent, date and side fixed so the link is never refused for them. Today's lineup stays the game's
// own choice (D-24). Changing the identity means editing the plan (Co-Captain or above) or starting an unscheduled game on purpose.
import type { SetupBasics } from './quickSetup.ts';
import type { ScheduledPlan, Team } from './teams.ts';
import type { Player } from './types.ts';

export type IdentityField = 'team' | 'opponent' | 'date' | 'side';
export const IDENTITY_LABEL: Record<IdentityField, string> = { team: 'team', opponent: 'opponent', date: 'date', side: 'home or away' };

/** The fields of a setup that differ from its prepared game, in a fixed order. Empty means it may start as that plan. */
export function identityMismatches(b: Pick<SetupBasics, 'savedTeamId' | 'opponent' | 'date' | 'side'>, team: Pick<Team, 'teamId'>, plan: Pick<ScheduledPlan, 'opponent' | 'date' | 'side'>): IdentityField[] {
  const out: IdentityField[] = [];
  if (b.savedTeamId !== team.teamId) out.push('team');
  if (b.opponent.trim() !== plan.opponent.trim()) out.push('opponent');
  if (b.date !== plan.date) out.push('date');
  if (b.side !== plan.side) out.push('side');
  return out;
}

/** The setup with the plan's identity and rule version restored. The lineup, bench and format chosen for today are kept. */
export function pinToPlan<B extends SetupBasics>(b: B, team: Pick<Team, 'teamId' | 'name'>, plan: ScheduledPlan): B {
  return { ...b, teamName: team.name, savedTeamId: team.teamId, opponent: plan.opponent, date: plan.date, side: plan.side,
    profileKey: `${plan.profileId}@${plan.profileVersion}`, scheduledPlanId: plan.id };
}

/** "Start as an unscheduled game": the same setup without the plan link. */
export function withoutPlan<B extends SetupBasics>(b: B): B {
  const { scheduledPlanId: _plan, ...rest } = b;
  return rest as B;
}

/** What became of a start from a plan on this device. `pending`: the link waits for the cloud; `refused`: the cloud refused it. */
export interface PlanStart { gameId: string; link: 'pending' | 'refused'; reason?: string }

/** Local binding metadata, never part of GameConfig. Terminal states prevent a stale draft or
 * team marker from re-queuing a start after a successful link or an explicit conversion. */
export interface PreparedStart {
  planId: string;
  link: 'pending' | 'refused' | 'conflict' | 'linked' | 'detached';
  reason?: string;
  winnerId?: string;
}
export const awaitingLink = (start?: PreparedStart) => !!start && start.link !== 'linked' && start.link !== 'detached';
export const roleLinkRefusal = (reason?: string) => reason === 'SCORING_ACCESS_CHANGED'
  || reason === 'FORBIDDEN' || reason === 'forbidden' || reason === 'NOT_A_MEMBER';

/** A plan that already produced a game on this device: it is not offered for a second start while that game exists, and a refused
 *  link stays visible until it is repaired. A started or cancelled plan is handled by its own state, so this returns null. */
export function planStartState(plan: ScheduledPlan, recorded: PlanStart | null | undefined, hasGame: (gameId: string) => boolean): PlanStart | null {
  if (plan.status !== 'scheduled' || plan.deletedAt) return null;
  if (plan.pendingStartGameId) return { gameId: plan.pendingStartGameId, link: 'pending' };
  if (recorded && hasGame(recorded.gameId)) return recorded.link === 'refused' ? { gameId: recorded.gameId, link: 'refused', ...(recorded.reason ? { reason: recorded.reason } : {}) } : { gameId: recorded.gameId, link: 'pending' };
  return null;
}

/** D-107 (#144): a team kept on this device records the starts of its kept games, as a device start does (`linkDevicePlan`): each
 *  plan still scheduled that a kept game began from is Started with that game. A cancelled or started plan, or one another offline
 *  start already claims, stays as it is. */
export function startPlans(team: Team, starts: readonly { planId: string; gameId: string }[]): Team {
  if (!starts.length || !team.scheduledGames?.length) return team;
  return { ...team, scheduledGames: team.scheduledGames.map(plan => {
    const start = plan.status === 'scheduled' && !plan.deletedAt ? starts.find(s => s.planId === plan.id) : undefined;
    if (!start || (plan.pendingStartGameId && plan.pendingStartGameId !== start.gameId)) return plan;
    const { pendingStartGameId: _marker, ...rest } = plan;
    return { ...rest, status: 'started', startedGameId: start.gameId };
  }) };
}
/** Why the team did not link the game, in plain words. */
export function linkRefusalText(code: string | undefined): string {
  if (code === 'PLAN_CANCELLED') return 'The scheduled game was cancelled. This game was not shared with the team.';
  if (code === 'NOT_FOUND') return 'The scheduled game is no longer available. This game was not shared with the team.';
  if (code === 'PLAN_ALREADY_STARTED') return 'Another device started this scheduled game. Both versions are kept in Conflicts.';
  if (code === 'AMBIGUOUS') return 'This game has conflicting schedule links. Check the schedule before sharing it.';
  if (roleLinkRefusal(code)) return 'Your current team role does not allow this game to link. The game and its plays are saved on this device.';
  if (code === 'INVALID') return 'The team did not link this game: its opponent, date or side differ from the scheduled game.';
  return `The team did not link this game (${code ?? 'refused'}).`;
}

/** The lineup Setup opens with. Sample players are only for a team typed by hand, never for a saved team (#60). */
export function setupStartLineup<T extends Player>(initial: T[] | undefined, quick: T[] | undefined, savedTeamId: string, sample: T[]): T[] {
  return initial ?? quick ?? (savedTeamId ? [] : sample);
}
