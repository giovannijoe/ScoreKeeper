import { RollPreviousLineup } from './RollPreviousLineup.tsx';
import { rotateLineup } from '../domain/rollingLineup.ts';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Dialog } from './Dialog.tsx';
import { activePlayers, cleanTeam, createTeam, draftChanges, keepInactive, MAX_PRESETS, pruneSpec, resolveLineup, startedGameLinkTargets, teamProblems, TEAM_TYPE_LABEL, TEAM_TYPES, upcomingPlans, withScheduledPlan, withScheduledPlanCancelled } from '../domain/teams.ts';
import type { LineupSpec, ScheduledPlan, Team, TeamType } from '../domain/teams.ts';
import type { LeagueProfile } from '../domain/profiles.ts';
import { profileKey } from '../domain/quickSetup.ts';
import { orderGames } from '../domain/library.ts';
import type { LibrarySummary, TimeOf } from '../domain/library.ts';
import { ReadOnlyRoster, SaveTeam, TeamRoster, TeamSettings, TeamTypeBadge } from './TeamRoster.tsx';
import { ScheduledGame } from './ScheduledGame.tsx';
import { newId } from '../newId.ts';
import { Monogram, moveItem, RowMenu, useDragLists } from './RosterParts.tsx';
import { rosterDraftKey, rosterDraftStore, sameSavedTeam } from '../storage/rosterDrafts.ts';
import type { DraftContext, RosterDraft } from '../storage/rosterDrafts.ts';
import type { PlanStart } from '../domain/preparedGame.ts';
import { showsAsStarted } from '../sync/gameIndex.ts';
import type { GameIndexEntry } from '../sync/gameIndex.ts';
import type { CloudGameRow, CloudGateway, StartedScheduleOperation } from '../sync/gateway.ts';
import { commandFailure, STARTED_SCHEDULE_OFFLINE } from '../sync/engine.ts';

interface TeamsProps {
  teams: Team[]; busy: boolean; message: string;
  onSave: (team: Team, isNew: boolean, expected: Team | null) => Promise<boolean>;
  onDelete: (team: Team) => Promise<boolean>; onExport: () => void; onImport: (file: File | undefined) => void; onBack: () => void;
  backLabel?: string; inGame?: boolean;
  draftContext?: DraftContext;
  /** Integrations can ensure cached records belong to the current account/team context before reopening them. */
  canReadDraft?: (teamId: string) => boolean;
  canEdit?: (team: Team) => boolean;
  canDelete?: (team: Team) => boolean;
  cloudStatus?: (team: Team) => string;
  /** v0.9.6: false when the signed-in account may not create cloud teams (Standard User or revoked League Admin). */
  canCreate?: boolean;
  /** v0.9.6: remaining League Admin allocation; 0 disables creation even though the form is shown. Null/undefined = unknown or not applicable. */
  allocationLeft?: number | null;
  /** v0.9.6: where a team belongs in the signed-in list. Defaults to device-only (the build without cloud). */
  teamGroup?: (team: Team) => TeamGroup;
  /** v0.9.6: open this team once, e.g. from the Account panel's "Open team" action. */
  openTeamId?: string | null;
  onOpenTeamConsumed?: () => void;
  /** v0.9.6: open a team's dashboard from the standalone Teams list. */
  onOpenTeam?: (teamId: string) => void;
  /** D-94 (1, 5), #131: signed in, every row opens the one team screen ("Open <team>"), Create team saves the team and opens its
   *  screen, and the list has no Back to setup or team files (those are on Account). Guests keep the older editor and both. */
  signedIn?: boolean;
  /** Signed in: opens a team's screen on Roster (a team just created here, or a draft resumed from this list). */
  onCreated?: (teamId: string) => void;
  /** #131: a signed-in account that cannot create cloud teams (Standard User) creates a team on this device; the note says so. */
  deviceTeamsOnly?: boolean;
  /** v0.9.2 (SK-09): this device's saved games, for each team's Games section. */
  games?: readonly LibrarySummary[]; onOpenStats?: () => void;
  /** WP-4 (D-87): the team a game belongs to (cloud binding, the device team chosen at Start, or the game index); never its name. */
  teamOf?: (gameId: string) => string | null;
  /** D-99: the time of the scheduled game each game was started from. */
  timeOf?: TimeOf;
  /** v0.9.5 (SK-10): profiles available to a prepared game, and who may start one. */
  profiles?: LeagueProfile[];
  templates?: LeagueProfile[];
  canStart?: (team: Team) => boolean;
  startProblem?: (team: Team) => string | null;
  onStartPlan?: (team: Team, plan: ScheduledPlan) => void;
  /** v1.2.2 (#94): a game already started from this plan on this device (pending or refused link), and the repair action. */
  planStart?: (team: Team, plan: ScheduledPlan) => PlanStart | null;
  /** v1.2.4 (#100): a started plan's game from the game index. */
  linkedGame?: (gameId: string) => Pick<GameIndexEntry, 'teamId' | 'lifecycle'> | null;
  onRetryLink?: (team: Team, plan: ScheduledPlan) => void;
}
export type TeamGroup = 'owned' | 'member' | 'device';
/** What "Import teams (JSON)" does for a build with the cloud (TEAMS for guests, Account for signed-in accounts, D-94 (5)). */
export const TEAM_IMPORT_NOTE = 'Import adds device-only teams and may update newer copies of device-only teams. Shared teams cannot be changed by import.';
type Section = 'roster' | 'lineups' | 'games';
type Editing = { draft: RosterDraft; token: string | null; dirty: boolean; problem?: string };
// If durable storage fails, retain the current edit across same-document navigation and warn before refresh.
const volatileDrafts = new Map<string, Editing>();
const warnBeforeRefresh = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
function keepVolatile(key: string, entry: Editing | null) {
  if (entry) volatileDrafts.set(key, entry); else volatileDrafts.delete(key);
  if (volatileDrafts.size) window.addEventListener('beforeunload', warnBeforeRefresh);
  else window.removeEventListener('beforeunload', warnBeforeRefresh);
}

/** Audit B3: an existing team's draft kept only in memory (device storage failed), so the team screen continues it. */
export function volatileTeamDraft(draftContext: DraftContext, teamId: string): { draft: RosterDraft; token: string | null } | null {
  const entry = volatileDrafts.get(rosterDraftKey(draftContext, teamId));
  return entry && entry.draft.baseline ? { draft: entry.draft, token: entry.token } : null;
}

/** Team management writes only through the explicit Save team action. */
export function Teams({ draftContext = null, ...props }: TeamsProps) {
  return <TeamsForContext key={JSON.stringify(draftContext)} {...props} draftContext={draftContext} />;
}
function TeamsForContext({ teams, busy, message, onSave, onDelete, onExport, onImport, onBack, backLabel = '← Back to setup', inGame = false, draftContext = null, canReadDraft, canEdit, canDelete, cloudStatus, canCreate = true, allocationLeft = null, teamGroup, openTeamId = null, onOpenTeamConsumed, onOpenTeam, signedIn = false, onCreated, deviceTeamsOnly = false, games = [], teamOf, timeOf, onOpenStats, profiles = [], templates = [], canStart, startProblem, onStartPlan, planStart, onRetryLink, linkedGame }: TeamsProps) {
  const store = useMemo(() => { try { return rosterDraftStore(window.localStorage, draftContext); } catch { return null; } }, [draftContext]);
  const key = (teamId: string) => rosterDraftKey(draftContext, teamId);
  const entries = (): Editing[] => {
    const found = new Map<string, Editing>();
    try { for (const e of store?.list() ?? []) found.set(e.draft.team.teamId, { ...e, dirty: true }); } catch { /* device storage unavailable */ }
    for (const [k, e] of volatileDrafts) if (k === key(e.draft.team.teamId)) found.set(e.draft.team.teamId, e);
    return [...found.values()];
  };
  const [edit, setEdit] = useState<Editing | null>(null);
  const [, rerender] = useState(0);
  const [viewId, setViewId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Team | null>(null);
  const [newName, setNewName] = useState(''); const [newType, setNewType] = useState<TeamType | ''>(''); const [errors, setErrors] = useState<string[]>([]);
  const [section, setSection] = useState<Section>('roster');
  const [scheduleTeamId, setScheduleTeamId] = useState<string | null>(null);
  /** Audit B3: signed in, a new team's draft waiting for Create team. */
  const [pendingNew, setPendingNew] = useState<Editing | null>(null);
  const [saving, setSaving] = useState(false); const savingRef = useRef(false);
  const nowIso = () => new Date().toISOString();
  const allowed = (draft: RosterDraft) => draft.baseline === null || teams.some(t => t.teamId === draft.team.teamId && (canReadDraft?.(t.teamId) ?? true) && (canEdit?.(t) ?? true));
  const available = () => entries().filter(e => allowed(e.draft));
  useEffect(() => {
    const change = (e: StorageEvent) => { if (store?.handles(e.key)) rerender(n => n + 1); };
    window.addEventListener('storage', change);
    return () => window.removeEventListener('storage', change);
  }, [store]);
  useEffect(() => { if (edit && !allowed(edit.draft)) { setEdit(null); setErrors([]); } }, [teams, canReadDraft, canEdit, edit]);
  const remember = (draft: RosterDraft, oldToken: string | null) => {
    try {
      if (!store) throw new Error('Device storage is unavailable.');
      const entry = store.write(draft, oldToken);
      keepVolatile(key(draft.team.teamId), null);
      setEdit({ ...entry, dirty: true });
      return entry.token;
    } catch (e) {
      const entry = { draft, token: oldToken, dirty: true, problem: e instanceof Error ? e.message : 'Device storage is unavailable.' };
      keepVolatile(key(draft.team.teamId), entry);
      setEdit(entry);
      return oldToken;
    }
  };
  const close = () => { setEdit(null); setErrors([]); };
  // v0.9.6: Account's "Open team" opens the team's editor once. The caller clears the id so closing does not reopen it.
  useEffect(() => {
    if (!openTeamId) return;
    const team = teams.find(t => t.teamId === openTeamId);
    if (!team) return;
    // D-94 (1), audit B3: signed in, the one team screen opens; the older editor is for guests only.
    if (signedIn && onOpenTeam) { onOpenTeamConsumed?.(); onOpenTeam(team.teamId); return; }
    const draft = entries().find(e => e.draft.team.teamId === team.teamId);
    setErrors([]); setSection('roster');
    setEdit(draft ?? { draft: { team: structuredClone(team), baseline: team }, token: null, dirty: false });
    onOpenTeamConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openTeamId, teams]);
  if (edit && allowed(edit.draft)) {
    const { team, baseline } = edit.draft;
    const isNew = baseline === null;
    const stale = !sameSavedTeam(baseline, teams.find(t => t.teamId === team.teamId) ?? null);
    const update = (change: Partial<Team>) => { if (!savingRef.current) remember({ team: { ...team, ...change }, baseline }, edit.token); };
    const clearDraft = (discardVolatile = false, token = edit.token) => {
      const preservesNewer = discardVolatile && !!edit.problem && store?.read(team.teamId)?.token !== token;
      if (!preservesNewer && token !== null) store?.discard(team.teamId, token);
      keepVolatile(key(team.teamId), null);
    };
    const discard = () => {
      if (!window.confirm('Discard this draft? This cannot be undone. The saved roster will not change.')) return;
      try { clearDraft(true); close(); }
      catch (e) { setErrors([e instanceof Error ? e.message : 'Draft not discarded.']); }
    };
    const saveDraft = async (draftTeam: Team, token: string | null, closeAfter: boolean): Promise<boolean> => {
      if (savingRef.current || busy) return false;
      if (stale) { setErrors(['The saved team changed since this draft began, so it was not saved. Your change is kept in the draft.']); return false; }
      const cleaned = cleanTeam(draftTeam, nowIso()), problems = teamProblems(cleaned);
      setErrors(problems); if (problems.length) return false;
      savingRef.current = true; setSaving(true);
      try {
        if (token !== null) store?.assertCurrent(team.teamId, token);
        if (!await onSave(cleaned, isNew, baseline)) { setErrors(['Team not saved. Your roster draft was kept.']); return false; }
        // Do not remove a newer same-team draft from another tab after this save completes.
        clearDraft(false, token);
        if (closeAfter) close();
        else setEdit({ draft: { team: cleaned, baseline: cleaned }, token: null, dirty: false });
        return true;
      } catch (e) { setErrors([e instanceof Error ? e.message : 'Team not saved. Your draft was kept.']); return false; }
      finally { savingRef.current = false; setSaving(false); }
    };
    const save = () => { void saveDraft(team, edit.token, true); };
    /** D-68: a scheduled game is saved for the whole team at once; any other draft changes are saved with it. */
    const commit = (next: Team) => savingRef.current ? Promise.resolve(false) : saveDraft(next, remember({ team: next, baseline }, edit.token), false);
    return <section className="panel" aria-label="Edit team">
      <div className="section-heading"><h2>{isNew ? 'New team' : 'Edit team'}</h2><button type="button" className="quiet small" disabled={saving} onClick={close}>{edit.dirty ? 'Keep draft & close' : 'Cancel'}</button></div>
      {edit.dirty && <p className="muted" role="status">{edit.problem ? `Draft not saved on this device. ${edit.problem} Do not refresh or close the browser.` : 'Draft saved on this device only. Select Save team to commit these changes.'}</p>}
      {stale && <p className="notice" role="status">The saved team changed since this draft began. You can review the draft, but it cannot replace the saved roster. To edit the latest roster, discard this draft and reopen the team.</p>}
      <div className="team-title"><strong>{team.name || 'Unnamed team'}</strong><TeamTypeBadge type={team.teamType} /><TeamSettings team={team} allowUnset={!baseline?.teamType} update={update} /></div>
      <div className="seg side-pill team-sections" role="group" aria-label="Team sections">{(['roster', 'lineups', 'games'] as const).map(k => <button type="button" key={k} aria-pressed={section === k} onClick={() => setSection(k)}>{k === 'roster' ? 'Roster' : k === 'lineups' ? 'Lineups' : 'Games'}</button>)}</div>
      {section === 'lineups' && <TeamLineups team={team} onChange={update} disabled={saving} />}
      {section === 'games' && <TeamGames team={team} games={games} teamOf={teamOf} timeOf={timeOf} onOpenStats={onOpenStats} profiles={profiles} templates={templates} onChange={update} onCommit={commit} canEdit={!saving} canStart={canStart?.(team) ?? false} onStartPlan={onStartPlan ? p => onStartPlan(team, p) : undefined}
        startProblem={startProblem?.(team)} planStart={planStart ? p => planStart(team, p) : undefined} onRetryLink={onRetryLink ? p => onRetryLink(team, p) : undefined} otherChanges={edit.dirty ? draftChanges(baseline, team) : []} linkedGame={linkedGame} />}
      {section === 'roster' && <>
      <div className="section-heading"><h2>Roster</h2><span className="muted">{team.players.filter(p => p.active).length} active of {team.players.length}</span></div>
      <TeamRoster team={team} disabled={saving} onChange={players => update({ players })} /></>}
      {errors.length > 0 && <div className="error" role="alert"><ul className="summary-list">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <SaveTeam dirty={edit.dirty} problem={edit?.problem} stale={stale} disabled={busy || saving} onSave={save} />
      {edit.dirty && <button type="button" className="quiet" disabled={saving} onClick={discard}>Discard draft</button>}
    </section>;
  }
  const create = async () => {
    const draft = signedIn ? pendingNew : null;
    const fresh = createTeam(newName, newId(), nowIso(), newType || undefined);
    const team = draft ? { ...draft.draft.team, name: fresh.name, teamType: fresh.teamType } : fresh, problems = teamProblems(team);
    setErrors(problems); if (problems.length) return;
    if (signedIn && onCreated) {
      // D-94 (1): signed in, the team is saved at once and opens on the team screen; the older editor is for guests only.
      if (savingRef.current || busy) return;
      savingRef.current = true; setSaving(true);
      try {
        const cleaned = cleanTeam(team, nowIso());
        if (await onSave(cleaned, true, null)) {
          if (draft) { try { if (draft.token !== null) store?.discard(draft.draft.team.teamId, draft.token); } catch { /* a newer draft in another tab stays */ } keepVolatile(key(draft.draft.team.teamId), null); }
          setPendingNew(null); setNewName(''); setNewType(''); onCreated(cleaned.teamId);
        }
      } finally { savingRef.current = false; setSaving(false); }
      return;
    }
    setNewName(''); setNewType(''); setSection('roster'); remember({ team, baseline: null }, null);
  };
  const drafts = available();
  const scheduleTeam = teams.find(t => t.teamId === scheduleTeamId) ?? null;
  const resume = (entry: Editing) => {
    setErrors([]);
    // D-94 (1), audit B3: signed in, a draft of a saved team continues on its team screen (Roster reads the same draft), and a new
    // team's draft (kept from before v1.3.3) fills Create team, which saves it with its players and opens the team screen.
    if (signedIn && entry.draft.baseline && onCreated) { onCreated(entry.draft.team.teamId); return; }
    if (signedIn && !entry.draft.baseline && onCreated) {
      setPendingNew(entry); setNewName(entry.draft.team.name); setNewType(entry.draft.team.teamType ?? '');
      return;
    }
    setSection('roster'); setEdit(entry);
  };
  const open = (team: Team) => resume(drafts.find(e => e.draft.team.teamId === team.teamId) ?? { draft: { team: structuredClone(team), baseline: team }, token: null, dirty: false });
  // Signed in, every row opens the team screen, also from in-game Teams' list (D-94 (1)); a guest's in-game list keeps the editor.
  const dashboard = signedIn || !inGame ? onOpenTeam : undefined;
  const teamRow = (t: Team) => <li key={t.teamId} className="team-row">
    <div className="team-card">
      <Monogram name={t.name} />
      <div>
        {/* D-94 (1), Requirement 18.1 (audit m2): signed in, the team's name is the button that opens its team screen. */}
        {signedIn && dashboard
          ? <button type="button" className="team-open" aria-label={`Open ${t.name}`} onClick={() => dashboard(t.teamId)}><strong>{t.name}</strong><span className="team-open-go" aria-hidden="true">›</span></button>
          : <strong>{t.name}</strong>}
        <div className="muted">{activePlayers(t).length} active / {t.players.length} players</div>
        {cloudStatus && <div className="muted">{cloudStatus(t)}</div>}
      </div>
    </div>
    <div className="button-row">
      {signedIn && dashboard
        ? null
        : (!canEdit || canEdit(t))
        ? <button type="button" className="secondary small" aria-label={`Edit ${t.name}`} onClick={() => dashboard ? dashboard(t.teamId) : open(t)}>Edit</button>
        : <button type="button" className="secondary small" aria-expanded={dashboard ? undefined : viewId === t.teamId} onClick={() => dashboard ? dashboard(t.teamId) : setViewId(viewId === t.teamId ? null : t.teamId)}>View roster</button>}
      {canStart?.(t) && <button type="button" className="secondary small" aria-label={`Upcoming games for ${t.name}`} onClick={() => setScheduleTeamId(t.teamId)}>Upcoming</button>}
      {(!canDelete || canDelete(t)) && <button type="button" className="danger small" aria-label={`Delete ${t.name}`} onClick={() => setConfirmDelete(t)}>Delete</button>}
    </div>
    {!dashboard && viewId === t.teamId && <div className="team-preview"><p className="muted">Roster read-only</p><ReadOnlyRoster team={t} /></div>}
  </li>;
  const groupOf = teamGroup ?? (() => 'device' as const);
  const teamList = inGame ? <ul className="summary-list" aria-label="Saved teams">{teams.map(teamRow)}</ul>
    : <>{([['owned', 'Teams you own'], ['member', 'Your teams'], ['device', 'On this device only']] as const).map(([key, label]) => {
        const list = teams.filter(t => groupOf(t) === key);
        return list.length ? <section key={key} aria-label={label}><h3>{label}</h3><ul className="summary-list" aria-label={label}>{list.map(teamRow)}</ul></section> : null;
      })}</>;
  const noAllocation = canCreate && allocationLeft !== null && allocationLeft <= 0;
  return <section className="team-directory" aria-label="Teams and rosters">
    <div className="section-heading"><h2>Teams &amp; rosters</h2>{(!signedIn || inGame) && <button type="button" className="quiet small" onClick={onBack}>{backLabel}</button>}</div>
    <p className="muted">{cloudStatus ? 'Team changes save on this device first.' : 'Device only. Export to move teams to another browser.'}{inGame ? ' The current game keeps its own roster.' : ''}</p>
    {message && <p className="info" role="status">{message}</p>}
    {pendingNew && <p className="info" role="status">The draft of {pendingNew.draft.team.name.trim() || 'a new team'} ({pendingNew.draft.team.players.length} {pendingNew.draft.team.players.length === 1 ? 'player' : 'players'}) is ready below. Select Create team to save it.</p>}
    {drafts.length > 0 && <ul className="summary-list" aria-label="Device roster drafts">{drafts.map(e => <li key={e.draft.team.teamId}><button type="button" className="secondary" onClick={() => resume(e)}>Resume draft · {e.draft.team.name.trim() || 'Unnamed team'}</button></li>)}</ul>}
    {teams.length === 0 ? <p className="muted">No saved teams yet.</p> : teamList}
    {canCreate ? <div className="panel new-team">
    <label>New team name<input value={newName} maxLength={100} placeholder="e.g. Sunday Sluggers" disabled={noAllocation} onChange={e => setNewName(e.target.value)} /></label>
    <label>Team type<select value={newType} disabled={noAllocation} onChange={e => setNewType(e.target.value as TeamType | '')}><option value="">Not set</option>{TEAM_TYPES.map(t => <option key={t} value={t}>{TEAM_TYPE_LABEL[t]}</option>)}</select></label>
    {noAllocation && <p className="muted" role="status">No team allocation left. Ask the App Admin for more.</p>}
    {!edit && errors.length > 0 && <div className="error" role="alert"><ul className="summary-list">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
    <button type="button" className="primary full" disabled={busy || saving || noAllocation} onClick={() => void create()}>Create team</button>
    {deviceTeamsOnly && <p className="muted" role="status">Teams you create here are saved on this device only. League Admins create cloud teams.</p>}</div>
      : <p className="muted" role="status">League Admins create cloud teams, and your teams on this device still work.</p>}
    {!signedIn && <><div className="button-row team-files">
      <button type="button" className="secondary" disabled={teams.length === 0} onClick={onExport}>Export teams (JSON)</button>
      <label className="secondary file-picker">Import teams (JSON)<input type="file" accept="application/json,.json" disabled={busy} onChange={e => { onImport(e.target.files?.[0]); e.target.value = ''; }} /></label>
    </div>
    <p className="muted">{cloudStatus ? TEAM_IMPORT_NOTE : 'Import adds teams that are not here yet and replaces a team only when the file holds a newer copy of it. Nothing is deleted.'}</p></>}
    {confirmDelete && <Dialog title="Delete team" onClose={() => setConfirmDelete(null)}>
      <p>Delete <strong>{confirmDelete.name}</strong> and its {confirmDelete.players.length} saved {confirmDelete.players.length === 1 ? 'player' : 'players'}? Games already played keep their own copy of the roster. Export first if you may want it back.</p>
      <div className="button-row"><button type="button" className="secondary" onClick={() => setConfirmDelete(null)}>Keep team</button><button type="button" className="danger" disabled={busy} onClick={() => void onDelete(confirmDelete).then(() => setConfirmDelete(null))}>Delete team</button></div></Dialog>}
    {scheduleTeam && <Dialog title={`Upcoming · ${scheduleTeam.name}`} onClose={() => setScheduleTeamId(null)}>
      <TeamGames team={scheduleTeam} games={games} teamOf={teamOf} timeOf={timeOf} profiles={profiles} canEdit={false} canStart={canStart?.(scheduleTeam) ?? false} onStartPlan={onStartPlan ? p => {
        // The app reports an unavailable Started game outside this modal.
        if (p.status === 'started') setScheduleTeamId(null);
        onStartPlan(scheduleTeam, p);
      } : undefined}
        startProblem={startProblem?.(scheduleTeam)} planStart={planStart ? p => planStart(scheduleTeam, p) : undefined} onRetryLink={onRetryLink ? p => onRetryLink(scheduleTeam, p) : undefined} linkedGame={linkedGame} />
    </Dialog>}
  </section>;
}

/** v0.9.2 (SK-09): this team's saved batting orders. v0.9.3 (F5): they can also be made and changed here (committed with Save team, like the roster). */
export function TeamLineups({ team, onChange, disabled }: { team: Team; onChange: (change: Partial<Team>) => void; disabled: boolean }) {
  const [editing, setEditing] = useState<{ kind: 'default' } | { kind: 'preset'; id: string | null } | null>(null);
  const name = (id: string) => team.players.find(p => p.id === id)?.name || 'Unnamed player';
  const list = (ids: string[]) => ids.length ? ids.map(name).join(', ') : 'nobody';
  const presets = team.presets ?? [];
  if (editing) {
    const preset = editing.kind === 'preset' && editing.id ? presets.find(x => x.id === editing.id) : undefined;
    const spec = editing.kind === 'default' ? team.defaultLineup : preset;
    const save = (label: string, next: LineupSpec): string | null => {
      const clean = pruneSpec(keepInactive(team, spec, next), team);
      if (!clean.lineup.length) return 'Put at least one player in the batting order.';
      if (editing.kind === 'default') { onChange({ defaultLineup: clean }); setEditing(null); return null; }
      const trimmed = label.trim(), key = trimmed.toLowerCase();
      if (!trimmed) return 'Name this lineup first.';
      if (presets.some(x => x.id !== preset?.id && x.name.trim().toLowerCase() === key)) return `There is already a lineup named “${trimmed}”. Choose another name, or edit that one.`;
      onChange({ presets: preset ? presets.map(x => x.id === preset.id ? { id: x.id, name: trimmed, ...clean } : x) : [...presets, { id: newId(), name: trimmed, ...clean }] });
      setEditing(null); return null;
    };
    return <LineupEditor key={editing.kind === 'default' ? 'default' : editing.id ?? 'new'} team={team} spec={spec} named={editing.kind === 'preset'} initialName={preset?.name ?? ''}
      title={editing.kind === 'default' ? 'Default lineup' : preset ? `Lineup “${preset.name}”` : 'New lineup'} disabled={disabled} onSave={save} onCancel={() => setEditing(null)} />;
  }
  return <section className="saved-lineups" aria-label="Saved lineups">
    <div className="section-heading"><h2>Lineups</h2></div>
    <p className="muted">{disabled ? 'Saved batting orders and benches.' : 'Select Save team to keep changes to batting orders and benches.'}</p>
    <ul className="summary-list">
      <li><strong>Default lineup</strong>{team.defaultLineup ? <p className="muted">Bats: {list(team.defaultLineup.lineup)}. Bench: {list(team.defaultLineup.bench)}.</p> : <p className="muted">None saved: a new game starts with every active player in roster order.</p>}
        <div className="button-row"><button type="button" className="secondary small" disabled={disabled || !team.players.some(p => p.active)} onClick={() => setEditing({ kind: 'default' })}>{team.defaultLineup ? 'Edit default lineup' : 'Make a default lineup'}</button>
        {team.defaultLineup && <button type="button" className="secondary small" disabled={disabled} onClick={() => onChange({ defaultLineup: undefined })}>Remove default lineup</button>}</div></li>
      {presets.map(x => <li key={x.id}><strong>{x.name}</strong><p className="muted">Bats: {list(x.lineup)}. Bench: {list(x.bench)}.</p>
        <div className="button-row"><button type="button" className="secondary small" aria-label={`Edit lineup ${x.name}`} disabled={disabled} onClick={() => setEditing({ kind: 'preset', id: x.id })}>Edit</button>
        <button type="button" className="secondary small" aria-label={`Remove lineup ${x.name}`} disabled={disabled} onClick={() => onChange({ presets: presets.filter(p => p.id !== x.id) })}>Remove</button></div></li>)}
    </ul>
    <button type="button" className="secondary" disabled={disabled || presets.length >= MAX_PRESETS || !team.players.some(p => p.active)} onClick={() => setEditing({ kind: 'preset', id: null })}>+ New lineup</button>
    {!team.players.some(p => p.active) && <p className="muted">Add Regular or Call-up players to the roster first.</p>}
  </section>;
}

/** v0.9.3 (F5): batting order and bench for a saved lineup, from the roster's Regulars and Call-ups only (names and numbers come from the roster).
 *  Drag a grip within or between the lists, or use the ⋮ menu. A player not in the batting order is on the bench. */
function LineupEditor({ team, spec, named, initialName, title, disabled, onSave, onCancel }: {
  team: Team; spec: LineupSpec | undefined; named: boolean; initialName: string; title: string; disabled: boolean;
  onSave: (name: string, spec: LineupSpec) => string | null; onCancel: () => void;
}) {
  const [lists, setLists] = useState(() => { const r = resolveLineup(team, spec); return { bat: r.lineup.map(p => p.id), bench: r.bench.map(p => p.id) }; });
  const [label, setLabel] = useState(initialName); const [problem, setProblem] = useState('');
  type Key = keyof typeof lists;
  const moveTo = (from: { list: Key; index: number }, to: { list: Key; index: number }) => setLists(old => {
    if (from.list === to.list) return { ...old, [from.list]: moveItem(old[from.list], from.index, to.index) };
    const id = old[from.list][from.index]; if (!id) return old;
    return { ...old, [from.list]: old[from.list].filter((_, i) => i !== from.index), [to.list]: [...old[to.list].slice(0, to.index), id, ...old[to.list].slice(to.index)] };
  });
  const drag = useDragLists({ bat: lists.bat.length, bench: lists.bench.length }, (from, to) => moveTo(from as { list: Key; index: number }, to as { list: Key; index: number }));
  const player = (id: string) => team.players.find(p => p.id === id);
  const kept = spec ? pruneSpec(spec, team).lineup.concat(pruneSpec(spec, team).bench).filter(id => player(id)?.active === false).map(id => player(id)?.name || 'Unnamed player') : [];
  const group = (key: Key, heading: string) => {
    const ids = lists[key], d = drag(key), last = ids.length - 1, other: Key = key === 'bat' ? 'bench' : 'bat';
    return <section aria-label={heading}><div className="section-heading"><h3>{heading}</h3><span className="muted">{ids.length}</span></div>
      <ol className={`roster-list${d.listClass}`} ref={d.listRef} aria-label={heading}>{ids.map((id, i) => { const p = player(id), who = p?.name || 'Unnamed player'; return <li key={id} className={`roster-row has-grip lineup-edit-row${d.rowClass(i)}`}>
        <button {...d.handle(i, who)}><span aria-hidden="true">⠿</span></button>
        <span className="order-number">{key === 'bat' ? i + 1 : ''}</span>
        <span className="who">{who}{p?.number ? <span className="team-tag">{p.number}</span> : null}{p?.rosterStatus === 'call_up' && <span className="badge call-up">Call-up</span>}</span>
        <RowMenu label={`${who}: move`}>
          <button type="button" aria-label={`Move ${who} to the top`} disabled={i === 0} onClick={() => moveTo({ list: key, index: i }, { list: key, index: 0 })}><span aria-hidden="true">⤒</span> Move {who} to the top</button>
          <button type="button" aria-label={`Move ${who} up`} disabled={i === 0} onClick={() => moveTo({ list: key, index: i }, { list: key, index: i - 1 })}><span aria-hidden="true">↑</span> Move {who} up</button>
          <button type="button" aria-label={`Move ${who} down`} disabled={i === last} onClick={() => moveTo({ list: key, index: i }, { list: key, index: i + 1 })}><span aria-hidden="true">↓</span> Move {who} down</button>
          <button type="button" aria-label={`Move ${who} to the bottom`} disabled={i === last} onClick={() => moveTo({ list: key, index: i }, { list: key, index: last })}><span aria-hidden="true">⤓</span> Move {who} to the bottom</button>
          <button type="button" aria-label={`Move ${who} ${key === 'bat' ? 'to bench' : 'to batting order'}`} onClick={() => moveTo({ list: key, index: i }, { list: other, index: lists[other].length })}><span aria-hidden="true">⇄</span> Move {who} {key === 'bat' ? 'to bench' : 'to batting order'}</button>
        </RowMenu></li>; })}</ol>
      {ids.length === 0 && <p className="muted">{key === 'bat' ? 'Nobody bats yet: drag a player here or use ⋮ on the bench.' : 'Nobody on the bench.'}</p>}</section>;
  };
  return <section className="lineup-editor" aria-label={title}>
    <div className="section-heading"><h2>{title}</h2><button type="button" className="quiet small" onClick={onCancel}>Cancel</button></div>
    {named && <label>Lineup name<input value={label} maxLength={100} placeholder="e.g. vs lefty pitchers" onChange={e => setLabel(e.target.value)} /></label>}
    <p className="muted">Drag or use ⋮ to move players. New roster additions start on the bench.</p>
    {group('bat', 'Batting order')}
    {group('bench', 'Bench')}
    {kept.length > 0 && <p className="muted">Inactive, keeping their saved place for when they return: {kept.join(', ')}.</p>}
    {problem && <p className="error" role="alert">{problem}</p>}
    <div className="button-row"><button type="button" className="secondary" disabled={disabled} onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" disabled={disabled} onClick={() => setProblem(onSave(label, { lineup: lists.bat, bench: lists.bench }) ?? '')}>Done</button></div>
    <p className="muted">Done keeps this lineup in the team’s draft; select Save team to save it.</p>
  </section>;
}

/** v0.9.5 (SK-10): the Games section holds prepared games, their own lineups and the games already saved on this device. */
export function TeamGames({ team, games, teamOf = () => null, timeOf, onOpenStats, profiles = [], templates = [], onChange, onCommit, canEdit = false, canStart = false, startProblem, onStartPlan, planStart, onRetryLink, otherChanges = [], linkedGame, onOpenGame, listedLive = [], canResumeGame, onResumeGame, canManageStarted = false, online = true, gateway = null, onManageStarted }: {
  team: Team; games: readonly LibrarySummary[]; onOpenStats?: () => void; profiles?: LeagueProfile[]; templates?: LeagueProfile[];
  /** WP-4 (D-87): the team a game belongs to, by ID. */ teamOf?: (gameId: string) => string | null; timeOf?: TimeOf;
  onChange?: (team: Team) => void; canEdit?: boolean; canStart?: boolean; onStartPlan?: (plan: ScheduledPlan) => void;
  /** D-91: opens a game's read-only Game page. */
  onOpenGame?: (gameId: string) => void;
  /** #82 review (Requirements 7.1, 13.3): the team's live cloud games this device holds no copy of, from the team record. */
  listedLive?: readonly LibrarySummary[];
  /** D-103: Resume only for a live game this device controls; any other live game shows Follow (the Game page). */
  canResumeGame?: (gameId: string) => boolean; onResumeGame?: (gameId: string) => void;
  startProblem?: string | null;
  /** v1.2.2 (#94): a game already started from the plan on this device; such a plan is not offered for a second start. */
  planStart?: (plan: ScheduledPlan) => PlanStart | null; onRetryLink?: (plan: ScheduledPlan) => void;
  /** v1.2.2 (#97, D-68): the other draft changes Save scheduled game and Cancel game also save. */
  otherChanges?: readonly string[];
  /** v1.2.4 (#100): the started plan's game, from the game index (src/sync/gameIndex.ts); null while this device does not know it. */
  linkedGame?: (gameId: string) => Pick<GameIndexEntry, 'teamId' | 'lifecycle'> | null;
  /** Saving or cancelling a scheduled game commits the team at once (it uploads for a cloud team), instead of leaving a device-only
   *  draft that waits for Save team. Resolves false when the team was not saved; the change is then kept in the draft. */
  onCommit?: (team: Team) => Promise<boolean>;
  /** #125 (D-110): Co-Captain+ from teamCapabilities; never inferred from edit access. */
  canManageStarted?: boolean;
  /** False when the device is offline or the sync snapshot says the cloud cannot be reached. */
  online?: boolean;
  /** Reads the team's cloud games for Link to a different game. */
  gateway?: CloudGateway | null;
  /** Null/undefined reason means the audited Server action succeeded. */
  onManageStarted?: (plan: ScheduledPlan, operation: StartedScheduleOperation, newGameId?: string | null) => Promise<string | null>;
}) {
  const [editing, setEditing] = useState<ScheduledPlan | null>(null);
  const [manageNote, setManageNote] = useState('');
  const [link, setLink] = useState<{ plan: ScheduledPlan; rows: CloudGameRow[] | null; problem: string } | null>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  // #125 review: Remove waits for its Server answer before another submission for the same scheduled game can start.
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const removeInFlight = useRef(new Set<string>());
  const linkRequest = useRef(0);
  const offlineReasonId = useId();
  const apply = (next: Team, done?: () => void) => {
    if (onCommit) void onCommit(next).then(ok => { if (ok) done?.(); });
    else { onChange?.(next); done?.(); }
  };
  const manage = async (p: ScheduledPlan, operation: StartedScheduleOperation, newGameId?: string | null): Promise<string | null> => {
    if (!online) return STARTED_SCHEDULE_OFFLINE;
    if (!onManageStarted) return 'The team cloud is not available yet. Sync and try again.';
    try { return await onManageStarted(p, operation, newGameId); }
    catch (e) { return commandFailure(e); }
  };
  const removeStarted = async (p: ScheduledPlan) => {
    if (!online || removeInFlight.current.has(p.id)) return;
    removeInFlight.current.add(p.id);
    setRemoving(current => new Set(current).add(p.id));
    try {
      setManageNote('');
      if (!window.confirm("Remove this started scheduled game from the schedule? The game and its plays stay in the team's games.")) return;
      const why = await manage(p, 'remove');
      if (why) setManageNote(why);
    } finally {
      removeInFlight.current.delete(p.id);
      setRemoving(current => { const next = new Set(current); next.delete(p.id); return next; });
    }
  };
  const openLink = (p: ScheduledPlan) => {
    if (!online) return;
    const request = ++linkRequest.current;
    setManageNote('');
    if (!gateway) {
      setLink({ plan: p, rows: [], problem: 'The team cloud is not available yet. Sync and try again.' });
      return;
    }
    setLink({ plan: p, rows: null, problem: '' });
    void gateway.listGames(team.teamId).then(rows => {
      setLink(current => request === linkRequest.current && current?.plan.id === p.id ? { ...current, rows } : current);
    }).catch((e: unknown) => {
      setLink(current => request === linkRequest.current && current?.plan.id === p.id ? { ...current, rows: [], problem: commandFailure(e) } : current);
    });
  };
  const closeLink = () => {
    linkRequest.current++;
    setLink(null);
  };
  const chooseLink = async (gameId: string) => {
    const current = link;
    if (!current || linkBusy) return;
    const request = linkRequest.current;
    setLinkBusy(true); setLink({ ...current, problem: '' });
    const why = await manage(current.plan, 'repoint', gameId);
    setLinkBusy(false);
    if (request !== linkRequest.current) return; // a closed or replaced dialog owns no completion
    if (why) setLink(now => now ? { ...now, problem: why } : now);
    else closeLink();
  };
  const linkTargets = link?.rows ? startedGameLinkTargets(link.rows, link.plan, team.scheduledGames ?? []) : null;
  if (editing) return <ScheduledPlanEditor team={team} plan={editing} profiles={profiles} choices={templates} otherChanges={otherChanges}
    onCancel={() => setEditing(null)}
    onSave={plan => apply(withScheduledPlan(team, plan, new Date().toISOString()), () => setEditing(null))} />;
  const upcoming = upcomingPlans(team);
  // #100: a started plan follows its game. Only an entry of this team counts; without one the card shows as before.
  const startedGame = (p: ScheduledPlan) => {
    const entry = p.startedGameId ? linkedGame?.(p.startedGameId) ?? null : null;
    return entry?.teamId === team.teamId ? entry : null;
  };
  const linkedPlans = (team.scheduledGames ?? []).filter(p => !p.deletedAt && p.status === 'started');
  const started = linkedPlans.filter(p => showsAsStarted(startedGame(p)));
  const linkedFinalIds = new Set(linkedPlans.filter(p => startedGame(p)?.lifecycle === 'final').map(p => p.startedGameId));
  // WP-4 (D-87, D-99): the team's games by team ID, in the D-99 order; a same-name game of no team or another team is not listed.
  const mine = orderGames(games.filter(g => (g.status === 'complete' && linkedFinalIds.has(g.gameId)) || teamOf(g.gameId) === team.teamId), timeOf);
  // #82 review (Requirement 7.1, D-106): "In progress" lists every unfinished game of the team that no scheduled-game card shows, with Follow, including an unscheduled
  // game and one removed from this device (Requirement 13.3).
  const planGameIds = new Set((team.scheduledGames ?? []).filter(p => !p.deletedAt).flatMap(p => [p.startedGameId, p.pendingStartGameId]).filter((id): id is string => !!id));
  const liveGames = orderGames([...mine.filter(g => g.status !== 'complete'), ...listedLive.filter(g => !mine.some(m => m.gameId === g.gameId))]
    .filter(g => !planGameIds.has(g.gameId)), timeOf);
  const text = { W: 'Win', L: 'Loss', T: 'Tie', live: 'In progress' } as const;
  const newPlan = (): ScheduledPlan => {
    const r = resolveLineup(team, team.defaultLineup);
    const profile = templates[0];
    return { id: newId(), opponent: '', date: localDay(), time: '', side: 'away', profileId: profile?.profileId ?? 'seed-generic', profileVersion: profile?.version ?? 1,
      lineup: r.lineup.map(p => p.id), bench: r.bench.map(p => p.id), notAttending: [], status: 'scheduled' };
  };
  return <section aria-label="Team games">
    <div className="section-heading plan-heading">
      <h2>Upcoming games</h2>
      {canEdit && onChange && <button type="button" className="secondary small" onClick={() => setEditing(newPlan())}>+ Schedule a game</button>}
    </div>
    {manageNote && <p className="error" role="alert">{manageNote}</p>}
    {startProblem && upcoming.some(p => !planStart?.(p)) && <p className="muted" role="status">{startProblem}</p>}
    {canEdit && onChange && upcoming.length > 0 && <OtherChanges changes={otherChanges} action="Cancel game" />}
    {upcoming.length === 0 ? <p className="muted">No upcoming games. {canEdit && onChange ? 'Schedule one so its lineup is ready before game time.' : 'A Captain or Co-Captain prepares them.'}</p>
      : <ul className="plan-list" aria-label="Upcoming games">{upcoming.map(p => {
        const begun = planStart?.(p) ?? null;
        const start = canStart && !startProblem && onStartPlan && !p.pendingStartGameId && !begun
          ? <button type="button" className="primary" onClick={() => onStartPlan(p)}>Start scoring</button> : null;
        // v1.2.2 (#94): a refused link stays shown with its game; it can be opened or linked again, never started a second time.
        const repair = begun && canStart && onStartPlan ? <>
          <button type="button" className="secondary" onClick={() => onStartPlan(p)}>Open game</button>
          {begun.link === 'refused' && begun.reason !== 'AMBIGUOUS' && begun.reason !== 'PLAN_ALREADY_STARTED' && onRetryLink &&
            <button type="button" className="secondary" onClick={() => onRetryLink(p)}>Try the link again</button>}</> : null;
        const prepare = !start || !p.lineup.length;
        const edit = <button type="button" className="primary" onClick={() => setEditing(p)}>{p.lineup.length ? 'Edit lineup' : 'Prepare lineup'}</button>;
        return <li key={p.id}>
          <ScheduledGame plan={p} profiles={profiles} start={begun}>
            {repair}
            {canEdit && onChange ? <>
              {prepare ? edit : start}
              <RowMenu label={`Manage game against ${p.opponent} ${p.date} ${p.time}`}>
                {prepare ? start : <button type="button" onClick={() => setEditing(p)}>Edit game and lineup</button>}
                <button type="button" className="menu-danger" onClick={() => apply(withScheduledPlanCancelled(team, p.id, new Date().toISOString()))}>Cancel game</button>
              </RowMenu>
            </> : start}
          </ScheduledGame>
        </li>;
      })}</ul>}
    {started.length > 0 && <><h3>Started</h3><ul className="plan-list" aria-label="Started scheduled games">{started.map((p, i) => <li key={p.id}>
      <ScheduledGame plan={p} profiles={profiles}>
        {/* D-104 (3): the Follow rule reaches the Started card; a game this device controls keeps Open game. Both open the Game page. */}
        {p.startedGameId && onOpenGame
          ? <button type="button" className="secondary" onClick={() => onOpenGame(p.startedGameId!)}>{canResumeGame?.(p.startedGameId) ? 'Open game' : 'Follow'}</button>
          : canStart && onStartPlan && <button type="button" className="secondary" onClick={() => onStartPlan(p)}>Open game</button>}
        {canManageStarted && <RowMenu label={`Manage started game against ${p.opponent}`} icon="⋯">
          <button type="button" className="menu-danger" disabled={!online || removing.has(p.id)} aria-describedby={online ? undefined : `${offlineReasonId}-${i}`} onClick={() => void removeStarted(p)}>Remove from schedule</button>
          <button type="button" disabled={!online} aria-describedby={online ? undefined : `${offlineReasonId}-${i}`} onClick={() => openLink(p)}>Link to a different game</button>
          {!online && <p id={`${offlineReasonId}-${i}`} className="muted">{STARTED_SCHEDULE_OFFLINE}</p>}
        </RowMenu>}
      </ScheduledGame></li>)}</ul></>}
    {liveGames.length > 0 && <><h3>In progress</h3><ul className="summary-list" aria-label="In progress">{liveGames.map(g => <li key={g.gameId}><strong>{g.side === 'home' ? 'vs' : '@'} {g.opponent}</strong><span className="muted"> · {g.date} · {text.live} {g.us}–{g.them}</span>
      {canResumeGame?.(g.gameId) && onResumeGame
        ? <button type="button" className="secondary small" onClick={() => onResumeGame(g.gameId)}>Resume</button>
        : onOpenGame && <button type="button" className="secondary small" onClick={() => onOpenGame(g.gameId)}>Follow</button>}</li>)}</ul></>}
    <h3>Final games</h3>
    {mine.filter(g => g.status === 'complete').length === 0 ? <p className="muted">No saved games for this team on this device yet.</p>
      : <ul className="summary-list" aria-label="Final games">{mine.filter(g => g.status === 'complete').map(g => <li key={g.gameId}><strong>{g.side === 'home' ? 'vs' : '@'} {g.opponent}</strong><span className="muted"> · {g.date} · {text[g.result]} {g.us}–{g.them}</span>
        {onOpenGame && <button type="button" className="secondary small" onClick={() => onOpenGame(g.gameId)}>View game</button>}</li>)}</ul>}
    {onOpenStats && <button type="button" className="secondary" onClick={onOpenStats}>Season stats and past games</button>}
    {link && <Dialog title="Link to a different game" onClose={closeLink}>
      <p className="muted">Choose the team game this scheduled game should open.</p>
      {link.problem && <p className="error" role="alert">{link.problem}</p>}
      {link.rows === null ? <p className="muted" role="status">Loading games…</p>
        : linkTargets && linkTargets.length > 0
          ? <ul className="summary-list" aria-label="Games to link">{linkTargets.map(g => <li key={g.id}>
              <button type="button" className="secondary" disabled={linkBusy} onClick={() => void chooseLink(g.id)}>
                {g.side === 'home' ? 'vs' : '@'} {g.opponent?.trim() || 'Opponent'} · {g.game_date ?? 'No date'} · {g.status === 'complete' ? 'Final' : 'In progress'}
              </button>
            </li>)}</ul>
          : !link.problem && <p className="muted">No other games are available to link.</p>}
      <div className="button-row"><button type="button" className="secondary" onClick={() => setLink(null)}>Cancel</button></div>
    </Dialog>}
  </section>;
}

const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Edit the prepared game's metadata. The lineup is edited separately and never writes to the team roster. */
/** v1.2.2 (#97, D-68): Save scheduled game and Cancel game save the whole team draft. Name the other changes before they are saved. */
function OtherChanges({ changes, action }: { changes: readonly string[]; action: string }) {
  if (!changes.length) return null;
  return <div className="notice" role="note" aria-label="Other changes saved with the game">
    <strong>{action} also saves these team changes:</strong>
    <ul className="summary-list">{changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
    <p className="muted">They are saved with the game for the whole team.</p></div>;
}

export function ScheduledPlanEditor({ team, plan, profiles, choices, onCancel, onSave, otherChanges = [] }: { team: Team; plan: ScheduledPlan; profiles: LeagueProfile[]; choices: LeagueProfile[]; onCancel: () => void; onSave: (plan: ScheduledPlan) => void; otherChanges?: readonly string[] }) {
  const [draft, setDraft] = useState(plan);
  const [lineupOpen, setLineupOpen] = useState(false);
  const [problem, setProblem] = useState('');
  if (lineupOpen) return <ScheduledLineupEditor team={team} date={draft.date} spec={{ lineup: draft.lineup, bench: draft.bench, notAttending: draft.notAttending }}
    onCancel={() => setLineupOpen(false)}
    onSave={spec => { setDraft(d => ({ ...d, ...spec })); setLineupOpen(false); }} />;
  const savedKey = `${draft.profileId}@${draft.profileVersion}`;
  const chosen = profiles.find(p => profileKey(p) === savedKey);
  const current = choices.some(p => profileKey(p) === savedKey);
  const latest = choices.find(p => p.profileId === draft.profileId || p.profileId === `template-${draft.profileId}`);
  const selectProfile = (p: LeagueProfile) => setDraft({ ...draft, profileId: p.profileId, profileVersion: p.version });
  return <section className="lineup-editor" aria-label="Scheduled game">
    <div className="section-heading"><h2>{plan.id && team.scheduledGames?.some(p => p.id === plan.id) ? 'Edit scheduled game' : 'Schedule a game'}</h2><button type="button" className="quiet small" onClick={onCancel}>Cancel</button></div>
    <label>Opponent<input value={draft.opponent} maxLength={100} placeholder="e.g. Northside Owls" onChange={e => setDraft({ ...draft, opponent: e.target.value })} /></label>
    <div className="form-grid">
      <label>Game date<input type="date" value={draft.date} onChange={e => setDraft({ ...draft, date: e.target.value })} /></label>
      <label>Time (optional)<input type="time" value={draft.time} onChange={e => setDraft({ ...draft, time: e.target.value })} /></label>
      <label>Home or away<select value={draft.side} onChange={e => setDraft({ ...draft, side: e.target.value as 'away' | 'home' })}><option value="away">Away</option><option value="home">Home</option></select></label>
    </div>
    {!current && <p>{chosen ? `Scheduled rules: ${chosen.name} · v${chosen.version}` : 'Scheduled rule version is unavailable on this device.'}
      {latest && <> <button type="button" className="secondary small" onClick={() => selectProfile(latest)}>Use v{latest.version}</button></>}
    </p>}
    <label>League rules<select value={current ? savedKey : ''} onChange={e => {
      const profile = choices.find(p => profileKey(p) === e.target.value);
      if (profile) selectProfile(profile);
    }}>
      {!current && <option value="" disabled>Choose a current template</option>}
      {choices.map(p => <option key={profileKey(p)} value={profileKey(p)}>{p.name} · v{p.version}</option>)}
    </select></label>
    <p className="muted">Lineup changes apply only to this game.</p>
    <div className="button-row"><button type="button" className="secondary" onClick={() => setLineupOpen(true)}>Edit lineup · {draft.lineup.length} batting · {draft.bench.length} bench · {draft.notAttending.length} not attending</button></div>
    {problem && <p className="error" role="alert">{problem}</p>}
    <OtherChanges changes={otherChanges} action="Save scheduled game" />
    <div className="button-row"><button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" onClick={() => {
        if (!draft.opponent.trim()) { setProblem('Give the opponent a name.'); return; }
        if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(draft.date)) { setProblem('Choose the game date.'); return; }
        if (!chosen) { setProblem('Sync the league profile version, or choose another one, before saving this scheduled game.'); return; }
        onSave({ ...draft, opponent: draft.opponent.trim() });
      }}>Save scheduled game</button></div>
  </section>;
}

/** Three-list lineup for a scheduled game: batting order, bench and not attending. The same drag and ⋮ button paths as Setup. */
function ScheduledLineupEditor({ team, date, spec, onCancel, onSave }: { team: Team; date: string; spec: { lineup: string[]; bench: string[]; notAttending: string[] }; onCancel: () => void; onSave: (spec: { lineup: string[]; bench: string[]; notAttending: string[] }) => void }) {
  const active = team.players.filter(p => p.active), ids = new Set(active.map(p => p.id));
  const [lists, setLists] = useState(() => {
    const seen = new Set<string>();
    const take = (list: string[]) => list.filter(id => ids.has(id) && !seen.has(id) && (seen.add(id), true));
    const bat = take(spec.lineup), bench = take(spec.bench), out = take(spec.notAttending);
    for (const id of ids) if (!seen.has(id)) { out.push(id); seen.add(id); }
    return { bat, bench, out };
  });
  type Key = keyof typeof lists;
  const moveTo = (from: { list: Key; index: number }, to: { list: Key; index: number }) => setLists(old => {
    if (from.list === to.list) return { ...old, [from.list]: moveItem(old[from.list], from.index, to.index) };
    const id = old[from.list][from.index]; if (!id) return old;
    return { ...old, [from.list]: old[from.list].filter((_, i) => i !== from.index), [to.list]: [...old[to.list].slice(0, to.index), id, ...old[to.list].slice(to.index)] };
  });
  const drag = useDragLists({ bat: lists.bat.length, bench: lists.bench.length, out: lists.out.length }, (from, to) => moveTo(from as { list: Key; index: number }, to as { list: Key; index: number }));
  const player = (id: string) => team.players.find(p => p.id === id);
  const group = (key: Key, heading: string) => {
    const list = lists[key], d = drag(key), last = list.length - 1;
    const others = (['bat', 'bench', 'out'] as const).filter(k => k !== key);
    const label = (k: Key) => k === 'bat' ? 'batting order' : k === 'bench' ? 'bench' : 'not attending';
    return <section aria-label={heading}><div className="section-heading"><h3>{heading}</h3><span className="muted">{list.length}</span></div>
      <ol className={`roster-list${d.listClass}`} ref={d.listRef} aria-label={heading}>{list.map((id, i) => { const p = player(id), who = p?.name || 'Unnamed player'; return <li key={id} className={`roster-row has-grip lineup-edit-row${d.rowClass(i)}`}>
        <button {...d.handle(i, who)}><span aria-hidden="true">⠿</span></button>
        <span className="order-number">{key === 'bat' ? i + 1 : ''}</span>
        <span className="who">{who}{p?.number ? <span className="team-tag">{p.number}</span> : null}{p?.rosterStatus === 'call_up' && <span className="badge call-up">Call-up</span>}</span>
        <RowMenu label={`${who}: move`}>
          {key === 'bat' && <button type="button" aria-label={`Set as Leadoff Batter: ${who}`} disabled={i === 0} onClick={() => setLists({ ...lists, bat: rotateLineup(list, i) })}>Set as Leadoff Batter</button>}
          <button type="button" aria-label={`Move ${who} to the top`} disabled={i === 0} onClick={() => moveTo({ list: key, index: i }, { list: key, index: 0 })}><span aria-hidden="true">⤒</span> Move {who} to the top</button>
          <button type="button" aria-label={`Move ${who} up`} disabled={i === 0} onClick={() => moveTo({ list: key, index: i }, { list: key, index: i - 1 })}><span aria-hidden="true">↑</span> Move {who} up</button>
          <button type="button" aria-label={`Move ${who} down`} disabled={i === last} onClick={() => moveTo({ list: key, index: i }, { list: key, index: i + 1 })}><span aria-hidden="true">↓</span> Move {who} down</button>
          <button type="button" aria-label={`Move ${who} to the bottom`} disabled={i === last} onClick={() => moveTo({ list: key, index: i }, { list: key, index: last })}><span aria-hidden="true">⤓</span> Move {who} to the bottom</button>
          {others.map(k => <button type="button" key={k} aria-label={`Move ${who} to ${label(k)}`} onClick={() => moveTo({ list: key, index: i }, { list: k, index: lists[k].length })}><span aria-hidden="true">⇄</span> Move {who} to {label(k)}</button>)}
        </RowMenu></li>; })}</ol>
      {list.length === 0 && <p className="muted">Nobody here. Drag a player or use ⋮.</p>}</section>;
  };
  return <section className="lineup-editor" aria-label="Scheduled game lineup">
    <div className="section-heading"><h2>Scheduled game lineup</h2><button type="button" className="quiet small" onClick={onCancel}>Cancel</button></div>
    <p className="muted">Drag or use ⋮ to move players for this game only.</p>
    <RollPreviousLineup team={team} date={date} ids={lists.bat} apply={bat => setLists({ ...lists, bat })} />
    {group('bat', 'Batting order')}
    {group('bench', 'Bench')}
    {group('out', 'Not attending')}
    <div className="button-row"><button type="button" className="secondary" onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" onClick={() => onSave({ lineup: lists.bat, bench: lists.bench, notAttending: lists.out })}>Done</button></div>
  </section>;
}
