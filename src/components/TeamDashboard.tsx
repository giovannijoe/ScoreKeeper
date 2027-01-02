import { useEffect, useMemo, useState } from 'react';
import { orderGames, seasonView } from '../domain/library.ts';
import type { LibraryGame, LibrarySummary, TimeOf } from '../domain/library.ts';
import { followedGame, isFinalGame, latestFinal, primaryTeamAction, resumableGame, summaryOf, teamBadge } from '../domain/teamActions.ts';
import type { DeviceGame, TeamGameFact } from '../domain/teamActions.ts';
import { cleanTeam, draftChanges, teamProblems, upcomingPlans } from '../domain/teams.ts';
import type { PlanStart } from '../domain/preparedGame.ts';
import type { ScheduledPlan, Team } from '../domain/teams.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { CloudGateway, Role, StartedScheduleOperation } from '../sync/gateway.ts';
import { teamCapabilities } from '../sync/permissions.ts';
import type { TeamSection } from '../appRoute.ts';
import { ReadOnlyRoster, SaveTeam, TeamRoster, TeamSettings, TeamTypeBadge } from './TeamRoster.tsx';
import { ScheduledGame } from './ScheduledGame.tsx';
import { rosterDraftStore, sameSavedTeam } from '../storage/rosterDrafts.ts';
import type { DraftContext } from '../storage/rosterDrafts.ts';
import { TeamGames, TeamLineups, volatileTeamDraft } from './Teams.tsx';
import type { GameIndexEntry } from '../sync/gameIndex.ts';
import { DiscardedGames, TeamAccess } from './Cloud.tsx';
import type { TeamSeasonGames } from '../sync/teamSeason.ts';
import { DEVICE_TEAM_SENTENCE } from './StatsViews.tsx';

export interface TeamDashboardProps {
  team: Team;
  /** The section from `#/teams/<id>/<section>`. Defaults to Overview. */
  section?: TeamSection;
  /** The account's Team_Role; null for a non-member. Database role `owner` is the Captain. */
  role?: Role | null;
  /** True only when `teams.owned_by` is this account (the accountable Owner). */
  isOwner?: boolean;
  /** A Device_Team: local only, no membership and no Access section. */
  deviceOnly?: boolean;
  /** Every game on this device, replayed for the season functions (this team's are selected here by team ID). */
  games?: readonly LibraryGame[];
  /** WP-4 (D-87): the team a game belongs to (its cloud team binding, the device team chosen at Start, or the game index). */
  teamOf?: (gameId: string) => string | null;
  /** D-87 (1): the games this cloud team's season counts in a year. Null for a Device_Team, which has no season (#121). */
  seasonFor?: (year: string) => TeamSeasonGames | null;
  /** D-99: the time of the scheduled game each game was started from. */
  timeOf?: TimeOf;
  /** D-102: this device's calendar day; the next scheduled game is today's or a future one, before a past-dated one. */
  today?: string;
  /** #122: "As of <time>, last sync" while offline; null online. */
  asOf?: string | null;
  /** The game open on this device, when it belongs to this team. */
  openGame?: DeviceGame | null;
  /** D-95 (3), D-102: the copy facts of this team's games by team ID; they decide Resume Scoring and Follow Live Game. */
  facts?: readonly TeamGameFact[];
  busy?: boolean;
  /** Opens a section of this team's dashboard (the App updates the team route). */
  onSectionChange?: (section: TeamSection) => void;
  /** Requirement 20: "← Back" to the screen the team was opened from (the TEAMS list when there is none). */
  onBack?: () => void;
  /** Existing App paths for the Primary_Action. */
  onResume?: (game: DeviceGame) => void;
  onStartPlan?: (team: Team, plan: ScheduledPlan) => void;
  onPrepareLineup?: (team: Team, plan: ScheduledPlan) => void;
  onScheduleGame?: (team: Team) => void;
  onViewSummary?: (game: DeviceGame) => void;
  /** D-91: opens a game's read-only Game page. */
  onOpenGame?: (gameId: string) => void;
  /** #82 review: the team's live cloud games this device holds no copy of, and whether this device controls a game (Resume). */
  listedLive?: readonly LibrarySummary[];
  canResumeGame?: (gameId: string) => boolean;
  /** Existing App save path for roster, saved-lineup and scheduling edits. */
  onSaveTeam?: (team: Team, isNew: boolean, expected: Team | null) => Promise<boolean>;
  /** Account scope for the same device-only roster drafts the Teams editor uses. */
  draftContext?: DraftContext;
  /** League profiles available to scheduled games, and the season stats path. */
  profiles?: LeagueProfile[];
  templates?: LeagueProfile[];
  onOpenStats?: () => void;
  /** D-67: import a games file into this team (Scorer or higher). A cloud team's games then upload; a Device_Team's stay on this device. */
  onImportGames?: (file: File | undefined) => void;
  /** Access section (Captain or Owner): the cloud gateway and this account. Games: discarded-game restore (Captain, #85). */
  gateway?: CloudGateway | null;
  myId?: string;
  onRestoreGame?: (gameId: string) => Promise<string | null>;
  /** v1.2.2 (#94): a game already started from a plan on this device (pending or refused link), and the repair action. */
  planStart?: (team: Team, plan: ScheduledPlan) => PlanStart | null;
  /** v1.2.4 (#100): a started plan's game from the game index. */
  linkedGame?: (gameId: string) => Pick<GameIndexEntry, 'teamId' | 'lifecycle'> | null;
  /** D-104: a game as the lists show it (a reopened team game is in progress). The season counts by the team record (`seasonFor`). */
  shownGame?: (summary: LibrarySummary) => LibrarySummary;
  onRetryLink?: (team: Team, plan: ScheduledPlan) => void;
  startProblem?: string | null;
  /** False when navigator is offline or the sync snapshot says the cloud cannot be reached. */
  online?: boolean;
  /** #125 (D-110): the audited Started-card action; a string is the plain refusal/offline reason. */
  onManageStarted?: (plan: ScheduledPlan, operation: StartedScheduleOperation, newGameId?: string | null) => Promise<string | null>;
}

const resultLabel = (result: 'W' | 'L' | 'T' | 'live'): string =>
  result === 'W' ? 'Win' : result === 'L' ? 'Loss' : result === 'T' ? 'Tie' : 'In progress';

/**
 * Requirement 18/19 (B-206): the Team_Dashboard. Overview, Roster, Games and Access
 * reuse the existing roster, saved-lineup, scheduling and access components; everything
 * shown comes from this device's library and the team record, so it renders offline.
 */
export function TeamDashboard({
  team,
  section = 'overview',
  role = null,
  isOwner = false,
  deviceOnly = false,
  games = [],
  teamOf = () => null,
  seasonFor = () => null,
  timeOf,
  today,
  asOf = null,
  openGame = null,
  facts,
  busy = false,
  onSectionChange,
  onBack,
  onResume,
  onStartPlan,
  onPrepareLineup,
  onScheduleGame,
  onViewSummary,
  onOpenGame,
  onSaveTeam,
  draftContext = null,
  profiles = [],
  templates = [],
  onOpenStats,
  onImportGames,
  gateway = null,
  myId = '',
  onRestoreGame,
  planStart,
  onRetryLink,
  startProblem,
  linkedGame,
  shownGame = summary => summary,
  listedLive = [],
  canResumeGame,
  online = true,
  onManageStarted,
}: TeamDashboardProps) {
  const caps = teamCapabilities({ role, isOwner, deviceOnly });
  const badge = teamBadge({ role, isOwner, deviceOnly });
  // WP-4 (D-87): the team's games by team ID; a same-name game of another team, or of no team, is never one of them.
  const teamGames = useMemo(
    () => games.filter(game => teamOf(summaryOf(game).gameId) === team.teamId),
    [games, team.teamId, teamOf],
  );
  const sorted = useMemo(() => orderGames(teamGames, timeOf), [teamGames, timeOf]);
  const nextPlan = upcomingPlans(team, today)[0] ?? null;
  const nextStart = nextPlan ? planStart?.(team, nextPlan) ?? null : null;
  // The season is the calendar year of the team's latest game. With no games yet, the next
  // scheduled game's year is the useful season; then the current year.
  const seasonYear = sorted[0]?.summary.date.slice(0, 4)
    ?? nextPlan?.date.slice(0, 4)
    ?? String(new Date().getFullYear());
  // D-87: a cloud team's figures are its season (Final games the Server accepted); a Device_Team has none.
  const season = deviceOnly ? null : seasonFor(seasonYear);
  const view = season ? seasonView(games, { teamId: team.teamId, teamName: team.name, year: seasonYear, gameIds: season.counted, timeOf }) : null;
  const kpis = view?.kpis;
  const seasonNote = season && asOf;
  const recent = sorted.filter(game => isFinalGame(shownGame(summaryOf(game)))).slice(0, 3);
  // Audit M1: View Game Summary opens the team's latest Final as the lists show it (a reopened game is in progress, D-104).
  const summaryTarget = latestFinal<DeviceGame>(openGame && !teamGames.some(g => summaryOf(g).gameId === summaryOf(openGame).gameId)
    ? [...teamGames, openGame] : teamGames, shownGame, timeOf);
  const action = primaryTeamAction({ team, games: teamGames, openGame, nextPlan, facts, hasFinalGame: !!summaryTarget }, caps, !startProblem || !!nextStart);
  // With facts, Resume opens only the game this device controls (D-103), never a followed copy; Follow opens the live game's Game page.
  const resumable = facts ? resumableGame(facts) : null;
  const byId = (gameId: string) => (openGame && summaryOf(openGame).gameId === gameId ? openGame : null)
    ?? teamGames.find(game => summaryOf(game).gameId === gameId) ?? null;
  const resumeTarget = facts ? (resumable ? byId(resumable.gameId) : null)
    : openGame && !isFinalGame(openGame)
    ? openGame
    : sorted.find(game => !isFinalGame(game)) ?? null;
  const followTarget = facts ? followedGame(facts) : null;
  // Roster, saved-lineup and scheduling edits share one explicit Save team action, as in
  // the Teams editor, and the same device-only draft store (so a draft survives navigation).
  const store = useMemo(() => {
    try { return rosterDraftStore(window.localStorage, draftContext); } catch { return null; }
  }, [draftContext]);
  const [edit, setEdit] = useState<{ draft: Team; baseline: Team; token: string | null; problem?: string } | null>(() => {
    try {
      // Audit B3: a draft the Teams list kept only in memory (device storage failed) continues here too.
      const entry = store?.read(team.teamId) ?? volatileTeamDraft(draftContext, team.teamId);
      // A dashboard always edits an existing team; ignore a new-team draft with no baseline.
      return entry?.draft.baseline ? { draft: entry.draft.team, baseline: entry.draft.baseline, token: entry.token } : null;
    } catch { return null; }
  });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const canEdit = caps.editRoster && !!onSaveTeam;
  const current = canEdit ? (edit?.draft ?? team) : team;
  const dirty = canEdit && edit !== null;
  const stale = canEdit && edit !== null && !sameSavedTeam(edit.baseline, team);
  const gameSummaries = useMemo<LibrarySummary[]>(() => games.map(game => shownGame(game.summary)), [games, shownGame]);

  const keepDraft = (next: { draft: Team; baseline: Team; token: string | null }): string | null => {
    setErrors([]);
    try {
      if (!store) throw new Error('Device storage is unavailable.');
      const entry = store.write({ team: next.draft, baseline: next.baseline }, next.token);
      setEdit({ draft: entry.draft.team, baseline: next.baseline, token: entry.token });
      return entry.token;
    } catch (e) {
      // The edit stays in memory; say that a refresh would lose it.
      setEdit({ ...next, problem: e instanceof Error ? e.message : 'Device storage is unavailable.' });
      return next.token;
    }
  };
  const update = (change: Partial<Team>) => keepDraft({
    draft: { ...(edit?.draft ?? team), ...change },
    baseline: edit?.baseline ?? team,
    token: edit?.token ?? null,
  });
  const replaceDraft = (next: Team) => keepDraft({
    draft: next,
    baseline: edit?.baseline ?? team,
    token: edit?.token ?? null,
  });
  const discard = () => {
    if (!window.confirm('Discard this draft? This cannot be undone. The saved roster will not change.')) return;
    try {
      if (edit?.token != null) store?.discard(team.teamId, edit.token);
      setEdit(null); setErrors([]);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'Draft not discarded.']);
    }
  };
  const saveEdit = async (target: { draft: Team; baseline: Team; token: string | null }): Promise<boolean> => {
    if (!onSaveTeam || saving || busy) return false;
    const cleaned = cleanTeam(target.draft, new Date().toISOString());
    const problems = teamProblems(cleaned);
    setErrors(problems);
    if (problems.length) return false;
    setSaving(true);
    try {
      if (target.token !== null) store?.assertCurrent(team.teamId, target.token);
      const ok = await onSaveTeam(cleaned, false, target.baseline);
      if (!ok) { setErrors(['Team not saved. Your roster draft was kept.']); return false; }
      if (target.token !== null) store?.discard(team.teamId, target.token);
      setEdit(null); setErrors([]);
      return true;
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'Team not saved. Your roster draft was kept.']);
      return false;
    } finally {
      setSaving(false);
    }
  };
  const save = async () => { if (edit) await saveEdit(edit); };
  /** D-68: saving or cancelling a scheduled game saves the team at once, so it uploads; other draft changes are saved with it.
   *  A draft made before the saved team changed is never saved over it: the change is kept in the draft and the conflict is shown. */
  const commit = async (next: Team): Promise<boolean> => {
    if (saving || busy) return false;
    const target = { draft: next, baseline: edit?.baseline ?? team, token: edit?.token ?? null };
    const token = keepDraft(target);
    if (stale) { setErrors(['The saved team changed since this draft began, so it was not saved. Your change is kept in the draft.']); return false; }
    return saveEdit({ ...target, token });
  };

  const sections: [TeamSection, string][] = [
    ['overview', 'Overview'],
    ['roster', 'Roster'],
    ['games', 'Games'],
  ];
  if (caps.access) sections.push(['access', 'Access']);
  // A Device_Team has no Access section (Requirement 9.6); a stale deep link shows Overview.
  const shownSection: TeamSection = section === 'access' && !caps.access ? 'overview' : section;
  // D-94 (3), Requirement 19: a Co-Captain, Scorer or Viewer is told why Access is hidden, also after a link to it. A Device_Team has
  // no Access section and no such line. The role must be known first, so a Captain whose role is still loading is never redirected.
  const accessExplained = !caps.access && !deviceOnly && role !== null;
  const accessFallback = section === 'access' && !caps.access && (deviceOnly || role !== null);
  useEffect(() => { if (accessFallback) onSectionChange?.('overview'); }, [accessFallback]);
  const sectionNav = <>
    <div className="seg side-pill team-sections" role="group" aria-label="Team sections">
      {sections.map(([key, label]) => <button type="button" key={key} aria-pressed={shownSection === key}
        onClick={() => onSectionChange?.(key)}>{label}</button>)}
    </div>
    {accessExplained && <p className="muted">Captains manage members and invitations.</p>}
  </>;

  const primary = (() => {
    switch (action) {
      case 'resume':
        return resumeTarget && onResume
          ? <button type="button" className="primary big full" disabled={busy} onClick={() => onResume(resumeTarget)}>Resume Scoring</button>
          : null;
      case 'start':
        return nextPlan && onStartPlan
          ? <button type="button" className="primary big full" disabled={busy} onClick={() => onStartPlan(team, nextPlan)}>{nextStart ? 'Open game' : 'Start Scoring'}</button>
          : null;
      case 'prepare':
        return nextPlan && (onPrepareLineup || onSectionChange)
          ? <button type="button" className="primary big full" disabled={busy}
              onClick={() => onPrepareLineup ? onPrepareLineup(team, nextPlan) : onSectionChange?.('games')}>Prepare Lineup</button>
          : null;
      case 'follow':
        return followTarget && onOpenGame
          ? <button type="button" className="primary big full" onClick={() => onOpenGame(followTarget.gameId)}>Follow Live Game</button>
          : null;
      case 'schedule':
        return onScheduleGame || onSectionChange
          ? <button type="button" className="primary big full" disabled={busy}
              onClick={() => onScheduleGame ? onScheduleGame(team) : onSectionChange?.('games')}>Schedule Game</button>
          : null;
      case 'summary':
        return summaryTarget && (onViewSummary || onResume)
          ? <button type="button" className="primary big full" disabled={busy}
              onClick={() => (onViewSummary ?? onResume)!(summaryTarget)}>View Game Summary</button>
          : null;
      default:
        return null;
    }
  })();

  const saveActions = canEdit ? <>
    {dirty && <p className="muted" role="status">{edit?.problem ? `Draft not saved on this device. ${edit.problem} Do not refresh or close the browser.` : 'Draft saved on this device only. Select Save team to commit these changes.'}</p>}
    {errors.length > 0 && <div className="error" role="alert"><ul className="summary-list">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
    {stale && <p className="notice" role="status">The saved team changed since this draft began. You can review the draft, but it cannot replace the saved roster. Discard this draft and reopen the team to edit the latest roster.</p>}
    <SaveTeam dirty={dirty} problem={edit?.problem} stale={stale} disabled={!dirty || busy || saving} onSave={save} />
    {dirty && <button type="button" className="quiet" disabled={saving} onClick={discard}>Discard draft</button>}
  </> : null;

  const rosterSection = <section className="team-content" aria-labelledby="team-roster-heading">
    <div className="team-title">
      <h2 id="team-roster-heading">Roster</h2>
      <span className="muted">{current.players.filter(p => p.active).length} active of {current.players.length}</span>
      {canEdit && <TeamSettings team={current} allowUnset={!team.teamType} update={update} />}
    </div>
    {canEdit ? <TeamRoster team={current} disabled={saving} onChange={players => update({ players })} />
      : <ReadOnlyRoster team={current} />}
    <TeamLineups team={current} onChange={update} disabled={!canEdit || saving} />
    {saveActions}
  </section>;

  const gamesSection = <section className="team-content" aria-label="Games">
    <TeamGames team={current} games={gameSummaries} teamOf={teamOf} timeOf={timeOf} onOpenStats={onOpenStats} profiles={profiles} templates={templates} startProblem={startProblem}
      onChange={canEdit && caps.schedule ? replaceDraft : undefined}
      onCommit={canEdit && caps.schedule ? commit : undefined}
      canEdit={canEdit && caps.schedule}
      canStart={caps.score}
      onStartPlan={onStartPlan ? plan => onStartPlan(current, plan) : undefined}
      planStart={planStart ? plan => planStart(current, plan) : undefined}
      onRetryLink={onRetryLink ? plan => onRetryLink(current, plan) : undefined}
      otherChanges={canEdit && edit ? draftChanges(edit.baseline, edit.draft) : []}
      linkedGame={linkedGame} onOpenGame={onOpenGame} listedLive={listedLive} canResumeGame={canResumeGame}
      canManageStarted={caps.manageStartedSchedule} online={online} gateway={gateway} onManageStarted={onManageStarted}
      onResumeGame={onResume ? gameId => { const g = teamGames.find(x => summaryOf(x).gameId === gameId); if (g) onResume(g); } : undefined} />
    {/* #85 (D-94 (4)): the Captain's Discarded games, with View game (D-91 (5)) and Restore. Never for a Device_Team. */}
    {caps.restoreGames && gateway && onRestoreGame && <DiscardedGames gateway={gateway} teamId={team.teamId} onRestore={onRestoreGame} onView={onOpenGame} />}
    {caps.score && onImportGames && <div className="library-file"><h3>Import games</h3>
      <p className="muted">{deviceOnly ? `Games in the file are added to ${current.name} on this device.` : `Games in the file are added to ${current.name} and upload to the cloud for every member.`}</p>
      <div className="button-row"><label className="secondary file-picker">Import games (JSON)<input type="file" accept="application/json,.json" disabled={busy}
        onChange={e => { onImportGames(e.target.files?.[0]); e.target.value = ''; }} /></label></div></div>}
    {saveActions}
  </section>;

  const accessSection = <section className="panel" aria-labelledby="team-access-heading">
    <div className="section-heading"><h2 id="team-access-heading">Access</h2></div>
    {gateway && myId
      ? <TeamAccess gateway={gateway} teamId={team.teamId} myId={myId} isOwner={isOwner} />
      : <p className="muted">Team access loads when the cloud is available.</p>}
  </section>;

  const overview = shownSection === 'overview';
  const heading = overview ? 'team-overview-heading' : 'team-section-heading';
  const backRow = onBack ? <div className="section-heading"><button type="button" className="quiet small" onClick={onBack}>← Back</button></div> : null;
  const identity = <div className="section-heading team-heading-row">
    <div>
      <div className="team-meta">{seasonYear} season {badge && <span className="badge">{badge}</span>}</div>
      <h1 id={heading}>{team.name}</h1>
    </div>
    <TeamTypeBadge type={current.teamType} />
  </div>;

  if (!overview) {
    return <div className="team-dashboard">
      <section aria-labelledby={heading}>{backRow}{identity}{sectionNav}</section>
      {shownSection === 'roster' ? rosterSection : shownSection === 'games' ? gamesSection : accessSection}
    </div>;
  }

  return <>
    <section className="panel" aria-labelledby={heading}>
      {backRow}
      {identity}
      {sectionNav}
      {deviceOnly ? <p className="muted">{DEVICE_TEAM_SENTENCE}</p> : <>
        <dl className="info-list">
          <div><dt>Record (W–L–T)</dt><dd>{kpis?.wins ?? 0}–{kpis?.losses ?? 0}–{kpis?.ties ?? 0}</dd></div>
          <div><dt>Runs for</dt><dd>{kpis?.runsFor ?? 0}</dd></div>
          <div><dt>Runs against</dt><dd>{kpis?.runsAgainst ?? 0}</dd></div>
        </dl>
        {seasonNote && <p className="muted season-coverage" role="status">{seasonNote}</p>}
      </>}
      {/* Requirement 20.4: the Primary_Action stays in the first panel, above the fold. */}
      {primary && <div className="button-row">{primary}</div>}
    </section>

    <section className="panel" aria-labelledby="team-next-heading">
      <div className="section-heading"><h2 id="team-next-heading">Next game</h2></div>
      {nextPlan
        ? <ScheduledGame plan={nextPlan} profiles={profiles} start={nextStart}>
            {startProblem && !nextStart && <p className="muted" role="status">{startProblem}</p>}
          </ScheduledGame>
        : <p className="muted">No upcoming games.</p>}
    </section>

    <section className="panel" aria-labelledby="team-recent-heading">
      <div className="section-heading"><h2 id="team-recent-heading">Recent results</h2>
        {onSectionChange && <button type="button" className="quiet small" onClick={() => onSectionChange('games')}>All games →</button>}
      </div>
      {recent.length === 0
        ? <p className="muted">No Final games yet.</p>
        : <ul className="home-list" aria-label="Recent results">{recent.map(game => {
            const summary = summaryOf(game);
            return <li key={summary.gameId}>
              <div className="home-game-text">
                <strong>{summary.side === 'home' ? 'vs' : '@'} {summary.opponent}</strong>
                <span className="muted">{summary.date} · {resultLabel(summary.result)}</span>
              </div>
              <span className="home-game-score">{summary.us}–{summary.them}</span>
            </li>;
          })}</ul>}
    </section>

  </>;
}
