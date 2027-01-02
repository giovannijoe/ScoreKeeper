import type { ReactNode } from 'react';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { PlanStart } from '../domain/preparedGame.ts';
import type { ScheduledPlan } from '../domain/teams.ts';
import { ScheduledGame } from './ScheduledGame.tsx';
import { matchup } from '../domain/library.ts';
import { homeSections, summaryOf } from '../domain/teamActions.ts';
import type { DeviceGame, HomeTeamInput } from '../domain/teamActions.ts';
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
  /** D-91: opens the read-only Game page. */
  onOpenGame?: (gameId: string) => void;
  /** D-103: whether this device controls the game (it scores it, or the game exists only on this device). Only those get Resume. */
  canResumeGame?: (gameId: string) => boolean;
  /** D-95 (2): this device's calendar day (YYYY-MM-DD), so a scheduled game whose date has passed lists last as Not started. */
  today?: string;
  /** Requirement 27.4: a scheduled game stays startable by a Scorer or above (the App asks the capability mirror). */
  canStartPlan?: (teamId: string, plan: ScheduledPlan) => boolean;
  onStartPlan?: (teamId: string, plan: ScheduledPlan) => void;
  /** D-95 (4): the Join a team form, as on Account. */
  joinTeam?: ReactNode;
}

const resultLabel = (result: 'W' | 'L' | 'T' | 'live'): string =>
  result === 'W' ? 'Win' : result === 'L' ? 'Loss' : result === 'T' ? 'Tie' : 'In progress';

/**
 * Requirement 17 (B-206): the signed-in landing screen. All four lists come from the
 * pure homeSections selector; App supplies local data, so this never waits on the cloud.
 */
export function Home({ profiles = [], onOpenSchedule, planStart, teams = [], games = [], gameTeamIds = {}, busy = false, onQuickGame, onResume, onOpenTeam, onOpenGame, canResumeGame = () => false, today, canStartPlan = () => false, onStartPlan, joinTeam }: HomeProps) {
  const sections = homeSections({ teams, games, today });
  const canResume = (game: DeviceGame): boolean => canResumeGame(summaryOf(game).gameId);
  const gameLabel = (game: DeviceGame): string => {
    const s = summaryOf(game);
    return `${s.teamName ? `${s.teamName} · ` : ''}${matchup(s)}`;
  };

  return <>
    <section className="section-heading home-heading" aria-labelledby="home-heading">
      <h1 id="home-heading">Home</h1>
    </section>

    {/* D-103: In progress, Scheduled games, Recent scores, My Teams, Join a team, Quick game, in that order. */}
    <section className="panel" aria-labelledby="home-progress-heading">
      <div className="section-heading"><h2 id="home-progress-heading">In progress</h2></div>
      {sections.empty.unfinished ? <p className="muted">No games in progress.</p>
        : <ul className="home-list" aria-label="In progress">{sections.unfinished.map(game => {
          const s = summaryOf(game);
          return <li key={s.gameId}>
            <div className="home-game-text">
              <strong>{gameLabel(game)}</strong>
              <span className="muted">{s.date} · {s.detail}</span>
            </div>
            <span className="home-game-score">{s.us}–{s.them}</span>
            {canResume(game)
              ? <button type="button" className="secondary small" disabled={busy} onClick={() => onResume(game)}>Resume</button>
              : onOpenGame && gameTeamIds[s.gameId] && <button type="button" className="secondary small" onClick={() => onOpenGame(s.gameId)}>Follow</button>}
          </li>;
        })}</ul>}
    </section>

    <section className="panel home-upcoming" aria-labelledby="home-upcoming-heading">
      <div className="section-heading"><h2 id="home-upcoming-heading">Scheduled games</h2></div>
      {sections.empty.upcoming ? <p className="muted">No scheduled games.</p>
        : <ul className="plan-list" aria-label="Scheduled games">{sections.upcoming.map(({ teamId, teamName, plan, past }) => {
          const started = planStart?.({ teamId }, plan) ?? null;
          return <li key={`${teamId}:${plan.id}`}>
            <ScheduledGame teamName={teamName} plan={plan} profiles={profiles} start={started} notStarted={past}>
              {onStartPlan && !started && !plan.pendingStartGameId && canStartPlan(teamId, plan) && <button type="button" className="primary small" disabled={busy} onClick={() => onStartPlan(teamId, plan)}>Start scoring</button>}
              {onOpenSchedule && <button type="button" className="secondary small" onClick={() => onOpenSchedule(teamId)}>View schedule</button>}
            </ScheduledGame>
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
            {onOpenGame && <button type="button" className="secondary small" onClick={() => onOpenGame(s.gameId)}>View game</button>}
          </li>;
        })}</ul>}
    </section>

    <section className="panel" aria-labelledby="home-teams-heading">
      <div className="section-heading"><h2 id="home-teams-heading">My Teams</h2></div>
      {sections.empty.myTeams ? <p className="muted">No teams yet.</p>
        : <ul className="home-list" aria-label="My Teams">{sections.myTeams.map(entry =>
          <li key={entry.team.teamId}>
            {/* Requirement 18.1 (audit m2): the team's name is the button that opens its team screen. */}
            <div className="team-card home-team-name"><Monogram name={entry.team.name} /><div>{onOpenTeam
              ? <button type="button" className="team-open" aria-label={`Open ${entry.team.name}`} onClick={() => onOpenTeam(entry.team.teamId)}><strong>{entry.team.name}</strong><span className="team-open-go" aria-hidden="true">›</span></button>
              : <strong>{entry.team.name}</strong>}</div></div>
            {entry.badge && <span className="badge">{entry.badge}</span>}
          </li>)}</ul>}
    </section>

    {joinTeam && <section className="panel" aria-labelledby="home-join-heading">
      <div className="section-heading"><h2 id="home-join-heading">Join a team</h2></div>
      {joinTeam}
    </section>}

    <section className="panel" aria-labelledby="home-quick-heading">
      <div className="section-heading"><h2 id="home-quick-heading">Quick game</h2></div>
      <button type="button" className="primary full" onClick={onQuickGame}>Start Quick Game</button>
    </section>
  </>;
}
