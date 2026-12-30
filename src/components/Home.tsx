import type { LeagueProfile } from '../domain/profiles.ts';
import type { PlanStart } from '../domain/preparedGame.ts';
import type { ScheduledPlan } from '../domain/teams.ts';
import { ScheduledGame } from './ScheduledGame.tsx';
import { matchup } from '../domain/library.ts';
import { homeSections, summaryOf } from '../domain/teamActions.ts';
import type { DeviceGame, HomeTeamInput } from '../domain/teamActions.ts';
import { teamCapabilities } from '../sync/permissions.ts';
import { Monogram } from './RosterParts.tsx';

export interface HomeProps {
  /** Cloud teams and Device_Teams already read from this device. */
  profiles?: readonly LeagueProfile[];
  onOpenSchedule?: (teamId: string) => void;
  planStart?: (team: { teamId: string }, plan: ScheduledPlan) => PlanStart | null;
  teams?: readonly HomeTeamInput[];
  /** Every game this device holds, including the game in the active slot when present. */
  games?: readonly DeviceGame[];
  /** game id -> team id for games linked to a cloud team. Unbound games are local/device games. */
  gameTeamIds?: Readonly<Record<string, string>>;
  busy?: boolean;
  /** Opens the existing Game Setup flow. */
  onQuickGame: () => void;
  /** Opens the chosen non-Final game through the app's existing scoring path. */
  onResume: (game: DeviceGame) => void;
  /** Task 6.5 wires this to the team dashboard; Home only exposes the action. */
  onOpenTeam?: (teamId: string) => void;
}

const resultLabel = (result: 'W' | 'L' | 'T' | 'live'): string =>
  result === 'W' ? 'Win' : result === 'L' ? 'Loss' : result === 'T' ? 'Tie' : 'In progress';

/**
 * Requirement 17 (B-206): the signed-in landing screen. All four lists come from the
 * pure homeSections selector; App supplies local data, so this never waits on the cloud.
 */
export function Home({ profiles = [], onOpenSchedule, planStart, teams = [], games = [], gameTeamIds = {}, busy = false, onQuickGame, onResume, onOpenTeam }: HomeProps) {
  const sections = homeSections({ teams, games });
  const canResume = (game: DeviceGame): boolean => {
    const gameId = summaryOf(game).gameId;
    const teamId = gameTeamIds[gameId];
    // A game with no cloud binding is a device game (including a Quick Game), which this device may score.
    if (!teamId) return true;
    const entry = sections.myTeams.find(item => item.team.teamId === teamId);
    if (!entry) return false;
    return teamCapabilities({ role: entry.role, isOwner: entry.isOwner, deviceOnly: entry.deviceOnly }).score;
  };
  const gameLabel = (game: DeviceGame): string => {
    const s = summaryOf(game);
    return `${s.teamName ? `${s.teamName} · ` : ''}${matchup(s)}`;
  };

  return <>
    <section className="section-heading home-heading" aria-labelledby="home-heading">
      <h1 id="home-heading">Home</h1>
      <button type="button" className="primary" onClick={onQuickGame}>Start Quick Game</button>
    </section>

    <section className="home-upcoming" aria-labelledby="home-upcoming-heading">
      <div className="section-heading"><h2 id="home-upcoming-heading">Upcoming games</h2></div>
      {sections.empty.upcoming ? <p className="muted">No upcoming games.</p>
        : <ul className="plan-list" aria-label="Upcoming games">{sections.upcoming.map(({ teamId, teamName, plan }) =>
          <li key={`${teamId}:${plan.id}`}>
            <ScheduledGame teamName={teamName} plan={plan} profiles={profiles} start={planStart?.({ teamId }, plan)}>
              {onOpenSchedule && <button type="button" className="secondary small" onClick={() => onOpenSchedule(teamId)}>View schedule</button>}
            </ScheduledGame>
          </li>)}</ul>}
    </section>

    <section className="panel" aria-labelledby="home-unfinished-heading">
      <div className="section-heading"><h2 id="home-unfinished-heading">Unfinished games</h2></div>
      {sections.empty.unfinished ? <p className="muted">No unfinished games.</p>
        : <ul className="home-list" aria-label="Unfinished games">{sections.unfinished.map(game => {
          const s = summaryOf(game);
          return <li key={s.gameId}>
            <div className="home-game-text">
              <strong>{gameLabel(game)}</strong>
              <span className="muted">{s.date} · {s.detail}</span>
            </div>
            <span className="home-game-score">{s.us}–{s.them}</span>
            {canResume(game) && <button type="button" className="secondary small" disabled={busy} onClick={() => onResume(game)}>Resume</button>}
          </li>;
        })}</ul>}
    </section>

    <section className="panel" aria-labelledby="home-recent-heading">
      <div className="section-heading"><h2 id="home-recent-heading">Recent scores</h2></div>
      {sections.empty.recent ? <p className="muted">No Final games yet.</p>
        : <ul className="home-list" aria-label="Recent scores">{sections.recent.map(game => {
          const s = summaryOf(game);
          return <li key={s.gameId}>
            <div className="home-game-text">
              <strong>{gameLabel(game)}</strong>
              <span className="muted">{s.date} · {resultLabel(s.result)} · {s.detail}</span>
            </div>
            <span className="home-game-score">{s.us}–{s.them}</span>
          </li>;
        })}</ul>}
    </section>

    <section className="panel" aria-labelledby="home-teams-heading">
      <div className="section-heading"><h2 id="home-teams-heading">My Teams</h2></div>
      {sections.empty.myTeams ? <p className="muted">No teams yet.</p>
        : <ul className="home-list" aria-label="My Teams">{sections.myTeams.map(entry =>
          <li key={entry.team.teamId}>
            <div className="team-card home-team-name"><Monogram name={entry.team.name} /><div><strong>{entry.team.name}</strong></div></div>
            {entry.badge && <span className="badge">{entry.badge}</span>}
            {onOpenTeam && <button type="button" className="secondary small" aria-label={`Open ${entry.team.name}`} onClick={() => onOpenTeam(entry.team.teamId)}>Open</button>}
          </li>)}</ul>}
    </section>
  </>;
}
