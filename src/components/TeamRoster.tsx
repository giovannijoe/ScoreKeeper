import { useRef, useState } from 'react';
import { defaultCategory, MAX_PLAYERS, newRosterPlayer, ROSTER_STATUS_LABEL, ROSTER_STATUSES, rosterStatusOf, TEAM_TYPE_LABEL, TEAM_TYPES, withRosterStatus } from '../domain/teams.ts';
import type { RosterPlayer, RosterStatus, Team, TeamType } from '../domain/teams.ts';
import type { RuleCategory } from '../domain/types.ts';
import { newId } from '../newId.ts';
import { NavIcon } from './BottomNav.tsx';
import { moveItem, RowMenu, useDragReorder } from './RosterParts.tsx';

export function TeamTypeBadge({ type }: { type?: TeamType }) {
  return type ? <span className="team-tag team-type"><NavIcon name="teams" />{TEAM_TYPE_LABEL[type]}</span> : null;
}

/** Cloud status in the shell describes committed data, separate from this device-only draft. */
export function SaveTeam({ dirty, problem, stale, disabled, onSave }: {
  dirty: boolean; problem?: string; stale: boolean; disabled: boolean; onSave: () => void;
}) {
  return <div className={dirty ? 'save-draft' : undefined}>
    {dirty && <span className="team-tag empty-order">{stale ? 'Conflict' : problem ? 'Not saved' : 'Device draft'}</span>}
    <button type="button" className={dirty ? 'primary' : 'secondary full'} disabled={disabled || stale} onClick={onSave}>Save team</button>
  </div>;
}

export function TeamSettings({ team, allowUnset, update }: {
  team: Team; allowUnset: boolean; update: (change: Partial<Team>) => void;
}) {
  return <details className="team-settings">
    <summary>Team settings</summary>
    <label>Team name<input value={team.name} maxLength={100} onChange={e => update({ name: e.target.value })} /></label>
    <label>Team type<select value={team.teamType ?? ''} onChange={e => update({ teamType: (e.target.value || undefined) as TeamType | undefined })}>
      {allowUnset && <option value="">Not set</option>}
      {TEAM_TYPES.map(t => <option key={t} value={t}>{TEAM_TYPE_LABEL[t]}</option>)}
    </select></label>
    <p className="muted">{team.teamType ? `New players start as ${defaultCategory(team.teamType)}. Changing type leaves existing players unchanged.` : 'Team type sets the default M or F for new players. Leave unset for no default.'}</p>
    <label>Track reached on error (ROE)<select value={team.roeDefault === undefined ? '' : String(team.roeDefault)}
      onChange={e => update({ roeDefault: e.target.value === '' ? undefined : e.target.value === 'true' })}>
      <option value="">Ask before each game</option><option value="true">On</option><option value="false">Off</option>
    </select></label>
  </details>;
}

function PlayerSummary({ player }: { player: RosterPlayer }) {
  const status = rosterStatusOf(player);
  return <>
    <strong>{player.name.trim() || 'Unnamed player'}</strong>
    <span className="player-tags">
      {player.category && <span className={`team-tag category-${player.category}`}>{player.category}</span>}
      <span className={`team-tag ${status}`}>{ROSTER_STATUS_LABEL[status]}</span>
    </span>
  </>;
}

function Jersey({ number }: { number: string }) {
  return <span className="team-jersey">{number.trim() || '–'}</span>;
}

export function ReadOnlyRoster({ team }: { team: Team }) {
  return <ol className="team-roster" aria-label={`${team.name} roster`}>
    {team.players.map(p => <li key={p.id}><Jersey number={p.number} /><div className="player-summary"><PlayerSummary player={p} /></div></li>)}
  </ol>;
}

/** Only the open row has form fields. Draft writes and selection follow the stable player ID through moves. */
export function TeamRoster({ team, disabled, onChange }: {
  team: Team; disabled: boolean; onChange: (players: RosterPlayer[]) => void;
}) {
  const { players } = team;
  const [expanded, setExpanded] = useState<string | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const edit = (id: string, change: Partial<RosterPlayer>) => onChange(players.map(p => p.id === id ? { ...p, ...change } : p));
  const move = (from: number, to: number) => onChange(moveItem(players, from, to));
  const { listRef, handle, rowClass } = useDragReorder(players.length, move);
  const last = players.length - 1;
  const add = () => {
    const player = newRosterPlayer(newId(), team.teamType);
    onChange([...players, player]);
    setExpanded(player.id);
  };
  return <>
    <p className="roster-note">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9v.2" />
      </svg>
      Set Starter, Bench or Not attending per game. Drag jerseys to reorder the roster.
    </p>
    <button type="button" className="primary full" disabled={disabled || players.length >= MAX_PLAYERS} onClick={add}>+ Add player</button>
    <ol className="team-roster" ref={listRef} aria-label={`${team.name} roster`}>{players.map((p, i) => {
      const open = p.id === expanded;
      return <li key={p.id} className={`roster-row${rowClass(i)}`}>
        <button {...handle(i, p.name || `player ${i + 1}`)} title="Drag jersey to reorder"><Jersey number={p.number} /></button>
        <button type="button" ref={open ? toggle : null} className="player-summary" aria-expanded={open}
          aria-label={`Edit player ${i + 1}, ${p.name || 'Unnamed player'}${p.number ? ', number ' + p.number : ''}, ${p.category ? p.category + ', ' : ''}${ROSTER_STATUS_LABEL[rosterStatusOf(p)]}`}
          onClick={() => setExpanded(open ? null : p.id)}><PlayerSummary player={p} /></button>
        <RowMenu label={`${p.name || `Player ${i + 1}`}: move or remove`}>
          <button type="button" aria-label={`Move player ${i + 1} to the top`} disabled={i === 0} onClick={() => move(i, 0)}><span aria-hidden="true">⤒</span> Move player {i + 1} to the top</button>
          <button type="button" aria-label={`Move player ${i + 1} up`} disabled={i === 0} onClick={() => move(i, i - 1)}><span aria-hidden="true">↑</span> Move player {i + 1} up</button>
          <button type="button" aria-label={`Move player ${i + 1} down`} disabled={i === last} onClick={() => move(i, i + 1)}><span aria-hidden="true">↓</span> Move player {i + 1} down</button>
          <button type="button" aria-label={`Move player ${i + 1} to the bottom`} disabled={i === last} onClick={() => move(i, last)}><span aria-hidden="true">⤓</span> Move player {i + 1} to the bottom</button>
          <button type="button" className="menu-danger" aria-label={`Remove player ${i + 1}`} onClick={() => onChange(players.filter(x => x.id !== p.id))}><span aria-hidden="true">✕</span> Remove player {i + 1}</button>
        </RowMenu>
        {open && <div className="player-fields">
          <label>Name<input autoFocus aria-label={`Player ${i + 1} name`} value={p.name} maxLength={100} onChange={e => edit(p.id, { name: e.target.value })} /></label>
          <label>Number<input aria-label={`Player ${i + 1} number`} value={p.number} maxLength={12} onChange={e => edit(p.id, { number: e.target.value })} /></label>
          <span className="mf-toggle" role="group" aria-label={`Player ${i + 1}: male or female (coed rule)`}>{(['M', 'F'] as RuleCategory[]).map(cat => <button type="button" key={cat} className={`mf-btn${p.category === cat ? ' on' : ''}`} aria-pressed={p.category === cat} aria-label={`Player ${i + 1} ${cat === 'M' ? 'male' : 'female'}`} onClick={() => edit(p.id, p.category === cat ? { category: undefined } : { category: cat })}>{cat}</button>)}</span>
          <label>Roster status<select className="status-select" aria-label={`Player ${i + 1} roster status`} value={rosterStatusOf(p)} onChange={e => onChange(players.map(x => x.id === p.id ? withRosterStatus(x, e.target.value as RosterStatus) : x))}>{ROSTER_STATUSES.map(k => <option key={k} value={k}>{ROSTER_STATUS_LABEL[k]}</option>)}</select></label>
          <button type="button" className="secondary small" aria-label="Done editing player" onClick={() => { toggle.current?.focus(); setExpanded(null); }}>Done</button>
        </div>}
      </li>;
    })}</ol>
  </>;
}
