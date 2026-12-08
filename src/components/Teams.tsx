import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from './Dialog.tsx';
import { activePlayers, cleanTeam, createTeam, MAX_PLAYERS, newRosterPlayer, teamProblems } from '../domain/teams.ts';
import type { RosterPlayer, Team } from '../domain/teams.ts';
import type { RuleCategory } from '../domain/types.ts';
import { newId } from '../newId.ts';
import { Monogram, moveItem, RowMenu, useDragReorder } from './RosterParts.tsx';
import { rosterDraftKey, rosterDraftStore, sameSavedTeam } from '../storage/rosterDrafts.ts';
import type { DraftContext, RosterDraft } from '../storage/rosterDrafts.ts';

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
}
type Editing = { draft: RosterDraft; token: string | null; dirty: boolean; problem?: string };
// If durable storage fails, retain the current edit across same-document navigation and warn before refresh.
const volatileDrafts = new Map<string, Editing>();
const warnBeforeRefresh = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
function keepVolatile(key: string, entry: Editing | null) {
  if (entry) volatileDrafts.set(key, entry); else volatileDrafts.delete(key);
  if (volatileDrafts.size) window.addEventListener('beforeunload', warnBeforeRefresh);
  else window.removeEventListener('beforeunload', warnBeforeRefresh);
}

/** Team management writes only through the explicit Save team action. */
export function Teams({ draftContext = null, ...props }: TeamsProps) {
  return <TeamsForContext key={JSON.stringify(draftContext)} {...props} draftContext={draftContext} />;
}
function TeamsForContext({ teams, busy, message, onSave, onDelete, onExport, onImport, onBack, backLabel = '← Back to setup', inGame = false, draftContext = null, canReadDraft, canEdit, canDelete, cloudStatus }: TeamsProps) {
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
  const [newName, setNewName] = useState(''); const [errors, setErrors] = useState<string[]>([]);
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
    } catch (e) {
      const entry = { draft, token: oldToken, dirty: true, problem: e instanceof Error ? e.message : 'Device storage is unavailable.' };
      keepVolatile(key(draft.team.teamId), entry);
      setEdit(entry);
    }
  };
  const close = () => { setEdit(null); setErrors([]); };
  if (edit && allowed(edit.draft)) {
    const { team, baseline } = edit.draft;
    const isNew = baseline === null;
    const stale = !sameSavedTeam(baseline, teams.find(t => t.teamId === team.teamId) ?? null);
    const update = (change: Partial<Team>) => { if (!savingRef.current) remember({ team: { ...team, ...change }, baseline }, edit.token); };
    const clearDraft = (discardVolatile = false) => {
      const preservesNewer = discardVolatile && !!edit.problem && store?.read(team.teamId)?.token !== edit.token;
      if (!preservesNewer && edit.token !== null) store?.discard(team.teamId, edit.token);
      keepVolatile(key(team.teamId), null);
    };
    const discard = () => {
      if (!window.confirm('Discard this draft? This cannot be undone. The saved roster will not change.')) return;
      try { clearDraft(true); close(); }
      catch (e) { setErrors([e instanceof Error ? e.message : 'Draft not discarded.']); }
    };
    const save = async () => {
      if (savingRef.current || stale || busy) return;
      const cleaned = cleanTeam(team, nowIso()), problems = teamProblems(cleaned);
      setErrors(problems); if (problems.length) return;
      savingRef.current = true; setSaving(true);
      try {
        if (edit.token !== null) store?.assertCurrent(team.teamId, edit.token);
        if (!await onSave(cleaned, isNew, baseline)) { setErrors(['Team not saved. Your roster draft was kept.']); return; }
        // Do not remove a newer same-team draft from another tab after this save completes.
        clearDraft(); close();
      } catch (e) { setErrors([e instanceof Error ? e.message : 'Team not saved. Your draft was kept.']); }
      finally { savingRef.current = false; setSaving(false); }
    };
    return <section className="panel" aria-label="Edit team">
      <div className="section-heading"><h2>{isNew ? 'New team' : 'Edit team'}</h2><button type="button" className="quiet small" disabled={saving} onClick={close}>{edit.dirty ? 'Keep draft & close' : 'Cancel'}</button></div>
      {edit.dirty && <p className="muted" role="status">{edit.problem ? `Draft not saved on this device. ${edit.problem} Do not refresh or close the browser.` : 'Draft saved on this device only. Select Save team to commit these changes.'}</p>}
      {stale && <p className="notice" role="status">The saved team changed since this draft began. You can review the draft, but it cannot replace the saved roster. To edit the latest roster, discard this draft and reopen the team.</p>}
      <label>Team name<input value={team.name} maxLength={100} onChange={e => update({ name: e.target.value })} /></label>
      <div className="section-heading"><h2>Roster</h2><span className="muted">{team.players.filter(p => p.active).length} active of {team.players.length}</span></div>
      <p className="muted">Players are listed in default batting order. Inactive players stay on the roster but are not loaded into a new game. M / F is optional here and only used for coed games.</p>
      <TeamRosterList players={team.players} onChange={players => update({ players })} />
      <button type="button" className="secondary" disabled={saving || team.players.length >= MAX_PLAYERS} onClick={() => update({ players: [...team.players, newRosterPlayer(newId())] })}>+ Add player</button>
      {errors.length > 0 && <div className="error" role="alert"><ul className="summary-list">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <button type="button" className="primary full big" disabled={busy || saving || stale} onClick={() => void save()}>Save team</button>
      {edit.dirty && <button type="button" className="quiet" disabled={saving} onClick={discard}>Discard draft</button>}
    </section>;
  }
  const create = async () => {
    const team = createTeam(newName, newId(), nowIso()), problems = teamProblems(team);
    setErrors(problems); if (problems.length) return;
    setNewName(''); remember({ team, baseline: null }, null);
  };
  const drafts = available();
  const resume = (entry: Editing) => { setErrors([]); setEdit(entry); };
  const open = (team: Team) => resume(drafts.find(e => e.draft.team.teamId === team.teamId) ?? { draft: { team: structuredClone(team), baseline: team }, token: null, dirty: false });
  return <section className="panel" aria-label="Teams and rosters">
    <div className="section-heading"><h2>Teams &amp; rosters</h2><button type="button" className="quiet small" onClick={onBack}>{backLabel}</button></div>
    <p className="muted">{cloudStatus ? 'Team changes are saved on this device first. Each team shows its cloud status.' : 'Saved on this device only. Use export to move your teams to another browser.'}{inGame ? ' Changes here never change the game in progress: it keeps its own copy of the roster.' : ''}</p>
    {message && <p className="info" role="status">{message}</p>}
    {drafts.length > 0 && <ul className="summary-list" aria-label="Device roster drafts">{drafts.map(e => <li key={e.draft.team.teamId}><button type="button" className="secondary" onClick={() => resume(e)}>Resume draft · {e.draft.team.name.trim() || 'Unnamed team'}</button></li>)}</ul>}
    {teams.length === 0 ? <p className="muted">No saved teams yet.</p> : <ul className="summary-list" aria-label="Saved teams">{teams.map(t => <li key={t.teamId} className="team-row">
      <div className="team-card"><Monogram name={t.name} /><div><strong>{t.name}</strong><span className="muted"> · {activePlayers(t).length} active / {t.players.length} players</span>{cloudStatus && <p className="muted">{cloudStatus(t)}</p>}</div></div>
      <div className="button-row">{(!canEdit || canEdit(t)) ? <button type="button" className="secondary small" aria-label={`Edit ${t.name}`} onClick={() => open(t)}>Edit</button> : <button type="button" className="secondary small" aria-expanded={viewId === t.teamId} onClick={() => setViewId(viewId === t.teamId ? null : t.teamId)}>View roster</button>}{(!canDelete || canDelete(t)) && <button type="button" className="secondary small" aria-label={`Delete ${t.name}`} onClick={() => setConfirmDelete(t)}>Delete</button>}</div>{viewId === t.teamId && <div><p className="muted">Roster read-only</p><ol aria-label={`${t.name} roster`}>{t.players.map(player => <li key={player.id}>{player.name}{player.number ? ` · #${player.number}` : ''}{player.active ? '' : ' · Inactive'}</li>)}</ol></div>}</li>)}</ul>}
    <label>New team name<input value={newName} maxLength={100} placeholder="e.g. Sunday Sluggers" onChange={e => setNewName(e.target.value)} /></label>
    {!edit && errors.length > 0 && <div className="error" role="alert"><ul className="summary-list">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
    <button type="button" className="primary full" disabled={busy} onClick={() => void create()}>Create team</button>
    <div className="button-row">
      <button type="button" className="secondary" disabled={teams.length === 0} onClick={onExport}>Export teams (JSON)</button>
      <label className="secondary file-picker">Import teams (JSON)<input type="file" accept="application/json,.json" disabled={busy} onChange={e => { onImport(e.target.files?.[0]); e.target.value = ''; }} /></label>
    </div>
    <p className="muted">{cloudStatus ? 'Import adds device-only teams and may update newer copies of device-only teams. Shared teams cannot be changed by import.' : 'Import adds teams that are not here yet and replaces a team only when the file holds a newer copy of it. Nothing is deleted.'}</p>
    {confirmDelete && <Dialog title="Delete team" onClose={() => setConfirmDelete(null)}>
      <p>Delete <strong>{confirmDelete.name}</strong> and its {confirmDelete.players.length} saved {confirmDelete.players.length === 1 ? 'player' : 'players'}? Games already played keep their own copy of the roster. Export first if you may want it back.</p>
      <div className="button-row"><button type="button" className="secondary" onClick={() => setConfirmDelete(null)}>Keep team</button><button type="button" className="danger" disabled={busy} onClick={() => void onDelete(confirmDelete).then(() => setConfirmDelete(null))}>Delete team</button></div></Dialog>}
  </section>;
}

/** v0.8.1: the team editor's roster rows, with drag to reorder and Move to top / up / down / bottom. */
function TeamRosterList({ players, onChange }: { players: RosterPlayer[]; onChange: (players: RosterPlayer[]) => void }) {
  const edit = (id: string, change: Partial<RosterPlayer>) => onChange(players.map(p => p.id === id ? { ...p, ...change } : p));
  const move = (from: number, to: number) => onChange(moveItem(players, from, to));
  const { listRef, handle, rowClass } = useDragReorder(players.length, move);
  const last = players.length - 1;
  return <ol className="roster-list" ref={listRef}>{players.map((p, i) => <li key={p.id} className={`roster-row has-grip${rowClass(i)}`}>
        <button {...handle(i, p.name || `player ${i + 1}`)}><span aria-hidden="true">⠿</span></button>
        <span className="order-number">{i + 1}</span>
        <input className="jersey" aria-label={`Player ${i + 1} number`} value={p.number} maxLength={12} placeholder="#" onChange={e => edit(p.id, { number: e.target.value })} />
        <input className="player-name" aria-label={`Player ${i + 1} name`} value={p.name} maxLength={100} placeholder="Name" onChange={e => edit(p.id, { name: e.target.value })} />
        <RowMenu label={`${p.name || `Player ${i + 1}`}: move or remove`}>
          <button type="button" aria-label={`Move player ${i + 1} to the top`} disabled={i === 0} onClick={() => move(i, 0)}><span aria-hidden="true">⤒</span> Move player {i + 1} to the top</button>
          <button type="button" aria-label={`Move player ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><span aria-hidden="true">↑</span> Move player {i + 1} up</button>
          <button type="button" aria-label={`Move player ${i + 1} down`} disabled={i === last} onClick={() => move(i, i + 1)}><span aria-hidden="true">↓</span> Move player {i + 1} down</button>
          <button type="button" aria-label={`Move player ${i + 1} to the bottom`} disabled={i === last} onClick={() => move(i, last)}><span aria-hidden="true">⤓</span> Move player {i + 1} to the bottom</button>
          <button type="button" className="menu-danger" aria-label={`Remove player ${i + 1}`} onClick={() => onChange(players.filter(x => x.id !== p.id))}><span aria-hidden="true">✕</span> Remove player {i + 1}</button>
        </RowMenu>
        <div className="row-extra">
          <span className="mf-toggle" role="group" aria-label={`Player ${i + 1}: male or female (coed rule)`}>{(['M', 'F'] as RuleCategory[]).map(cat => <button type="button" key={cat} className={`mf-btn${p.category === cat ? ' on' : ''}`} aria-pressed={p.category === cat} aria-label={`Player ${i + 1} ${cat === 'M' ? 'male' : 'female'}`} onClick={() => edit(p.id, p.category === cat ? { category: undefined } : { category: cat })}>{cat}</button>)}</span>
          <button type="button" className="secondary small" aria-pressed={p.active} aria-label={`Player ${i + 1} ${p.active ? 'active' : 'inactive'}`} onClick={() => edit(p.id, { active: !p.active })}>{p.active ? 'Active' : 'Inactive'}</button>
        </div></li>)}</ol>;
}
