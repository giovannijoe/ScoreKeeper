import { useState } from 'react';
import { Dialog } from './Dialog.tsx';
import { activePlayers, cleanTeam, createTeam, newRosterPlayer, teamProblems } from '../domain/teams.ts';
import type { RosterPlayer, Team } from '../domain/teams.ts';
import type { RuleCategory } from '../domain/types.ts';
import { newId } from '../newId.ts';
import { Monogram, moveItem, RowMenu, useDragReorder } from './RosterParts.tsx';

/** Team Management (v0.6): create / edit / delete saved teams and their rosters, plus JSON export / import. Storage is owned by App. */
export function Teams({ teams, busy, message, onSave, onDelete, onExport, onImport, onBack, canEdit, canDelete, cloudStatus, backLabel = '← Back to setup', inGame = false }: {
  teams: Team[]; busy: boolean; message: string;
  canEdit?: (team: Team) => boolean; canDelete?: (team: Team) => boolean; cloudStatus?: (team: Team) => string;
  onSave: (team: Team, isNew: boolean, expectedTeam: Team | null) => Promise<boolean>; onDelete: (team: Team) => Promise<boolean>; onExport: () => void; onImport: (file: File | undefined) => void; onBack: () => void;
  /** v0.7.2: Teams is also a bottom-bar view during a game. Saved teams are separate from the active game, which keeps its own roster copy. */
  backLabel?: string; inGame?: boolean;
}) {
  const [draft, setDraft] = useState<{ team: Team; isNew: boolean } | null>(null);
  const [editorBase, setEditorBase] = useState<Team | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Team | null>(null);
  const [newName, setNewName] = useState(''); const [errors, setErrors] = useState<string[]>([]);
  const nowIso = () => new Date().toISOString();
  if (draft) {
    const { team, isNew } = draft;
    if (!isNew && canEdit && !canEdit(team)) return <section className="panel" aria-label="Edit team"><p role="status">This roster is read-only until your editing access can be verified.</p><button className="secondary" onClick={() => setDraft(null)}>Back to teams</button></section>;
    const update = (change: Partial<Team>) => setDraft({ team: { ...team, ...change }, isNew });
    const save = async () => {
      const cleaned = cleanTeam(team, nowIso()), problems = teamProblems(cleaned);
      setErrors(problems); if (problems.length) return;
      if (await onSave(cleaned, isNew, editorBase)) { setDraft(null); setErrors([]); }
    };
    return <section className="panel" aria-label="Edit team">
      <div className="section-heading"><h2>{isNew ? 'New team' : 'Edit team'}</h2><button type="button" className="quiet small" onClick={() => { setDraft(null); setErrors([]); }}>Cancel</button></div>
      <label>Team name<input value={team.name} maxLength={100} onChange={e => update({ name: e.target.value })} /></label>
      <div className="section-heading"><h2>Roster</h2><span className="muted">{team.players.filter(p => p.active).length} active of {team.players.length}</span></div>
      <p className="muted">Players are listed in default batting order. Inactive players stay on the roster but are not loaded into a new game. M / F is optional here and only used for coed games.</p>
      <TeamRosterList players={team.players} onChange={players => update({ players })} />
      <button type="button" className="secondary" onClick={() => update({ players: [...team.players, newRosterPlayer(newId())] })}>+ Add player</button>
      {errors.length > 0 && <div className="error" role="alert"><ul className="summary-list">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
      <button type="button" className="primary full big" disabled={busy} onClick={() => void save()}>Save team</button>
    </section>;
  }
  const create = async () => {
    const team = createTeam(newName, newId(), nowIso()), problems = teamProblems(team);
    setErrors(problems); if (problems.length) return;
    setNewName(''); setEditorBase(null); setDraft({ team, isNew: true });
  };
  return <section className="panel" aria-label="Teams and rosters">
    <div className="section-heading"><h2>Teams &amp; rosters</h2><button type="button" className="quiet small" onClick={onBack}>{backLabel}</button></div>
    <p className="muted">{cloudStatus ? 'Team changes are saved on this device first. Each team shows its cloud status.' : 'Saved on this device only. Use export to move your teams to another browser.'}{inGame ? ' Changes here never change the game in progress: it keeps its own copy of the roster.' : ''}</p>
    {message && <p className="info" role="status">{message}</p>}
    {teams.length === 0 ? <p className="muted">No saved teams yet.</p> : <ul className="summary-list" aria-label="Saved teams">{teams.map(t => <li key={t.teamId} className="team-row">
      <div className="team-card"><Monogram name={t.name} /><div><strong>{t.name}</strong><span className="muted"> · {activePlayers(t).length} active / {t.players.length} players</span>{cloudStatus && <p className="muted">{cloudStatus(t)}</p>}</div></div>
      <div className="button-row">{(!canEdit || canEdit(t)) ? <button type="button" className="secondary small" aria-label={`Edit ${t.name}`} onClick={() => { setErrors([]); setEditorBase(t); setDraft({ team: structuredClone(t), isNew: false }); }}>Edit</button> : <button type="button" className="secondary small" aria-expanded={viewId === t.teamId} onClick={() => setViewId(viewId === t.teamId ? null : t.teamId)}>View roster</button>}{(!canDelete || canDelete(t)) && <button type="button" className="secondary small" aria-label={`Delete ${t.name}`} onClick={() => setConfirmDelete(t)}>Delete</button>}</div>{viewId === t.teamId && <div><p className="muted">Roster read-only</p><ol aria-label={`${t.name} roster`}>{t.players.map(player => <li key={player.id}>{player.name}{player.number ? ` · #${player.number}` : ''}{player.active ? '' : ' · Inactive'}</li>)}</ol></div>}</li>)}</ul>}
    <label>New team name<input value={newName} maxLength={100} placeholder="e.g. Sunday Sluggers" onChange={e => setNewName(e.target.value)} /></label>
    {errors.length > 0 && <div className="error" role="alert"><ul className="summary-list">{errors.map(e => <li key={e}>{e}</li>)}</ul></div>}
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
