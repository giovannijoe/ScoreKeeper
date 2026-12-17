import { useMemo, useState } from 'react';
import { seasonKey, seasonView, sortGames } from '../domain/library.ts';
import type { LibraryGame, LibrarySummary } from '../domain/library.ts';
import { isFinalGame, primaryTeamAction, summaryOf, teamBadge } from '../domain/teamActions.ts';
import type { DeviceGame } from '../domain/teamActions.ts';
import { cleanTeam, defaultCategory, MAX_PLAYERS, newRosterPlayer, teamProblems, TEAM_TYPES, TEAM_TYPE_LABEL, upcomingPlans } from '../domain/teams.ts';
import type { ScheduledPlan, Team, TeamType } from '../domain/teams.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import type { CloudGateway, Role } from '../sync/gateway.ts';
import { teamCapabilities } from '../sync/permissions.ts';
import type { TeamSection } from '../appRoute.ts';
import { newId } from '../newId.ts';
import { rosterDraftStore, sameSavedTeam } from '../storage/rosterDrafts.ts';
import type { DraftContext } from '../storage/rosterDrafts.ts';
import { TeamGames, TeamLineups, TeamRosterList } from './Teams.tsx';
import { TeamAccess } from './Cloud.tsx';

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
  /** Every game on this device, replayed for the season functions (this team is selected here). */
  games?: readonly LibraryGame[];
  /** The game open on this device, when it belongs to this team. */
  openGame?: DeviceGame | null;
  busy?: boolean;
  /** Opens a section of this team's dashboard (the App updates the team route). */
  onSectionChange?: (section: TeamSection) => void;
  /** Existing App paths for the Primary_Action. */
  onResume?: (game: DeviceGame) => void;
  onStartPlan?: (team: Team, plan: ScheduledPlan) => void;
  onPrepareLineup?: (team: Team, plan: ScheduledPlan) => void;
  onScheduleGame?: (team: Team) => void;
  onViewSummary?: (game: DeviceGame) => void;
  /** Existing App save path for roster, saved-lineup and scheduling edits. */
  onSaveTeam?: (team: Team, isNew: boolean, expected: Team | null) => Promise<boolean>;
  /** Account scope for the same device-only roster drafts the Teams editor uses. */
  draftContext?: DraftContext;
  /** League profiles available to scheduled games, and the season stats path. */
  profiles?: LeagueProfile[];
  onOpenStats?: () => void;
  /** Access section (Captain or Owner): the cloud gateway, this account and discarded-game restore. */
  gateway?: CloudGateway | null;
  myId?: string;
  onRestoreGame?: (gameId: string) => Promise<string | null>;
}

const resultLabel = (result: 'W' | 'L' | 'T' | 'live'): string =>
  result === 'W' ? 'Win' : result === 'L' ? 'Loss' : result === 'T' ? 'Tie' : 'In progress';

/** Same team-name rule the library seasons use, so a team and its saved games line up. */
const sameTeam = (teamName: string, team: Team): boolean =>
  seasonKey(teamName, '0000') === seasonKey(team.name, '0000');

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
  openGame = null,
  busy = false,
  onSectionChange,
  onResume,
  onStartPlan,
  onPrepareLineup,
  onScheduleGame,
  onViewSummary,
  onSaveTeam,
  draftContext = null,
  profiles = [],
  onOpenStats,
  gateway = null,
  myId = '',
  onRestoreGame,
}: TeamDashboardProps) {
  const caps = teamCapabilities({ role, isOwner, deviceOnly });
  const badge = teamBadge({ role, isOwner, deviceOnly });
  const teamGames = useMemo(
    () => games.filter(game => sameTeam(summaryOf(game).teamName, team)),
    [games, team],
  );
  const sorted = useMemo(() => sortGames(teamGames), [teamGames]);
  const nextPlan = upcomingPlans(team)[0] ?? null;
  // The season is the year of the team's game dates (library seasonKey). With no games
  // yet, the next scheduled game's year is the useful season; then the current year.
  const seasonYear = sorted[0]?.summary.date.slice(0, 4)
    ?? nextPlan?.date.slice(0, 4)
    ?? String(new Date().getFullYear());
  const view = seasonView(teamGames, seasonKey(team.name, `${seasonYear}-01-01`));
  const kpis = view?.kpis;
  const recent = sorted.filter(game => isFinalGame(game)).slice(0, 3);
  const action = primaryTeamAction({ team, games: teamGames, openGame, nextPlan }, caps);
  const resumeTarget = openGame && !isFinalGame(openGame)
    ? openGame
    : sorted.find(game => !isFinalGame(game)) ?? null;
  const summaryTarget = openGame && isFinalGame(openGame)
    ? openGame
    : sorted.find(game => isFinalGame(game)) ?? null;
  // Roster, saved-lineup and scheduling edits share one explicit Save team action, as in
  // the Teams editor, and the same device-only draft store (so a draft survives navigation).
  const store = useMemo(() => {
    try { return rosterDraftStore(window.localStorage, draftContext); } catch { return null; }
  }, [draftContext]);
  const [edit, setEdit] = useState<{ draft: Team; baseline: Team; token: string | null; problem?: string } | null>(() => {
    try {
      const entry = store?.read(team.teamId);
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
  const gameSummaries = useMemo<LibrarySummary[]>(() => teamGames.map(game => game.summary), [teamGames]);

  const keepDraft = (next: { draft: Team; baseline: Team; token: string | null }) => {
    setErrors([]);
    try {
      if (!store) throw new Error('Device storage is unavailable.');
      const entry = store.write({ team: next.draft, baseline: next.baseline }, next.token);
      setEdit({ draft: entry.draft.team, baseline: next.baseline, token: entry.token });
    } catch (e) {
      // The edit stays in memory; say that a refresh would lose it.
      setEdit({ ...next, problem: e instanceof Error ? e.message : 'Device storage is unavailable.' });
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
  const save = async () => {
    if (!edit || !onSaveTeam || saving || busy) return;
    const cleaned = cleanTeam(edit.draft, new Date().toISOString());
    const problems = teamProblems(cleaned);
    setErrors(problems);
    if (problems.length) return;
    setSaving(true);
    try {
      if (edit.token !== null) store?.assertCurrent(team.teamId, edit.token);
      const ok = await onSaveTeam(cleaned, false, edit.baseline);
      if (!ok) { setErrors(['Team not saved. Your roster draft was kept.']); return; }
      if (edit.token !== null) store?.discard(team.teamId, edit.token);
      setEdit(null); setErrors([]);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : 'Team not saved. Your roster draft was kept.']);
    } finally {
      setSaving(false);
    }
  };

  const sections: [TeamSection, string][] = [
    ['overview', 'Overview'],
    ['roster', 'Roster'],
    ['games', 'Games'],
  ];
  if (caps.access) sections.push(['access', 'Access']);
  // A Device_Team has no Access section (Requirement 9.6); a stale deep link shows Overview.
  const shownSection: TeamSection = section === 'access' && !caps.access ? 'overview' : section;
  const sectionNav = <div className="seg side-pill stats-tabs" role="group" aria-label="Team sections">
    {sections.map(([key, label]) => <button type="button" key={key} aria-pressed={shownSection === key}
      onClick={() => onSectionChange?.(key)}>{label}</button>)}
  </div>;

  const primary = (() => {
    switch (action) {
      case 'resume':
        return resumeTarget && onResume
          ? <button type="button" className="primary big full" disabled={busy} onClick={() => onResume(resumeTarget)}>Resume Scoring</button>
          : null;
      case 'start':
        return nextPlan && onStartPlan
          ? <button type="button" className="primary big full" disabled={busy} onClick={() => onStartPlan(team, nextPlan)}>Start Scoring</button>
          : null;
      case 'prepare':
        return nextPlan && (onPrepareLineup || onSectionChange)
          ? <button type="button" className="primary big full" disabled={busy}
              onClick={() => onPrepareLineup ? onPrepareLineup(team, nextPlan) : onSectionChange?.('games')}>Prepare Lineup</button>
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
    <button type="button" className="primary full big" disabled={busy || saving || stale} onClick={() => void save()}>Save team</button>
    {dirty && <button type="button" className="quiet" disabled={saving} onClick={discard}>Discard draft</button>}
  </> : null;

  const rosterSection = <section className="panel" aria-labelledby="team-roster-heading">
    <div className="section-heading"><h2 id="team-roster-heading">Roster</h2>
      <span className="muted">{current.players.filter(p => p.active).length} active of {current.players.length}</span></div>
    {canEdit ? <>
      <label>Team name<input value={current.name} maxLength={100} onChange={e => update({ name: e.target.value })} /></label>
      <label>Team type<select value={current.teamType ?? ''} onChange={e => update({ teamType: (e.target.value || undefined) as TeamType | undefined })}>
        {!team.teamType && <option value="">Not set</option>}
        {TEAM_TYPES.map(t => <option key={t} value={t}>{TEAM_TYPE_LABEL[t]}</option>)}
      </select></label>
      <p className="muted">{current.teamType ? `New players start as ${defaultCategory(current.teamType)}${current.teamType === 'coed' ? ' (tap F to switch)' : ''}. Players already on the roster are never changed when you change the type.` : 'Choose a type to speed up roster entry: Men’s teams start new players as M, Women’s as F, Co-ed as M with one tap to F.'}</p>
      <p className="muted">Players are listed in default batting order. A <strong>Regular</strong> or <strong>Call-up</strong> can be put in a game lineup; an <strong>Inactive</strong> player stays on the roster, with their history, but is not loaded into a new game. Starter, bench and not attending are chosen when you set up each game. M / F is optional here and only used for coed games.</p>
      <TeamRosterList players={current.players} onChange={players => update({ players })} />
      <button type="button" className="secondary" disabled={saving || current.players.length >= MAX_PLAYERS}
        onClick={() => update({ players: [...current.players, newRosterPlayer(newId(), current.teamType)] })}>+ Add player</button>
    </> : <>
      <p className="muted">Players are listed in default batting order. Starter, bench and not attending are chosen when you set up each game.</p>
      <ol className="summary-list" aria-label={`${team.name} roster`}>{current.players.map(player => <li key={player.id}>{player.name}{player.number ? ` · #${player.number}` : ''}{player.active ? '' : ' · Inactive'}</li>)}</ol>
    </>}
    <TeamLineups team={current} onChange={update} disabled={!canEdit || saving} />
    {saveActions}
  </section>;

  const gamesSection = <section className="panel" aria-label="Games">
    <TeamGames team={current} games={gameSummaries} onOpenStats={onOpenStats} profiles={profiles}
      onChange={canEdit && caps.schedule ? replaceDraft : undefined}
      canEdit={canEdit && caps.schedule}
      canStart={caps.score}
      onStartPlan={onStartPlan ? plan => onStartPlan(current, plan) : undefined} />
    {saveActions}
  </section>;

  const accessSection = <section className="panel" aria-labelledby="team-access-heading">
    <div className="section-heading"><h2 id="team-access-heading">Access</h2></div>
    {gateway && myId
      ? <TeamAccess gateway={gateway} teamId={team.teamId} myId={myId} isOwner={isOwner} onRestore={onRestoreGame} />
      : <p className="muted">Team access loads when the cloud is available.</p>}
  </section>;

  if (shownSection !== 'overview') {
    return <>
      <section className="panel" aria-labelledby="team-section-heading">
        <div className="section-heading">
          <div><span className="eyebrow">{seasonYear} season</span><h1 id="team-section-heading">{team.name}</h1></div>
          {badge && <span className="badge">{badge}</span>}
        </div>
        {sectionNav}
      </section>
      {shownSection === 'roster' ? rosterSection : shownSection === 'games' ? gamesSection : accessSection}
    </>;
  }

  return <>
    <section className="panel" aria-labelledby="team-overview-heading">
      <div className="section-heading">
        <div><span className="eyebrow">{seasonYear} season</span><h1 id="team-overview-heading">{team.name}</h1></div>
        {badge && <span className="badge">{badge}</span>}
      </div>
      {sectionNav}
      <dl className="info-list">
        <div><dt>Record (W–L–T)</dt><dd>{kpis?.wins ?? 0}–{kpis?.losses ?? 0}–{kpis?.ties ?? 0}</dd></div>
        <div><dt>Runs for</dt><dd>{kpis?.runsFor ?? 0}</dd></div>
        <div><dt>Runs against</dt><dd>{kpis?.runsAgainst ?? 0}</dd></div>
      </dl>
      {/* Requirement 20.4: the Primary_Action stays in the first panel, above the fold. */}
      {primary && <div className="button-row">{primary}</div>}
    </section>

    <section className="panel" aria-labelledby="team-next-heading">
      <div className="section-heading"><h2 id="team-next-heading">Next game</h2></div>
      {nextPlan
        ? <p><strong>{nextPlan.side === 'home' ? 'vs' : '@'} {nextPlan.opponent}</strong><span className="muted"> · {nextPlan.date}{nextPlan.time ? ` · ${nextPlan.time}` : ''}</span></p>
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

    {onSectionChange && (caps.editRoster || caps.schedule) && <section className="panel" aria-labelledby="team-quick-heading">
      <div className="section-heading"><h2 id="team-quick-heading">Quick links</h2></div>
      <div className="button-row">
        {caps.editRoster && <button type="button" className="secondary" onClick={() => onSectionChange('roster')}>Roster</button>}
        {caps.schedule && <button type="button" className="secondary" onClick={() => onSectionChange('games')}>Schedule a game</button>}
      </div>
    </section>}
  </>;
}