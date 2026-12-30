import { useEffect, useRef, useState, type ReactNode } from 'react';
import { isOurHalf } from '../domain/engine.ts';
import { absenceTreatment, canAddLateArrival, canMoveDown, dueSlot, playerById, playerName, upcoming } from '../domain/lineup.ts';
import type { Action, GameState, Player } from '../domain/types.ts';
import { Dialog } from './Dialog.tsx';
import { PlayIcon } from './PlayIcon.tsx';
import { RowMenu } from './RosterParts.tsx';
import { canOfferCourtesy } from './Scoring.tsx';
import { newId } from '../newId.ts';

type Props = {
  state: GameState;
  disabled: boolean;
  readOnly: boolean;
  run: (action: Action) => Promise<boolean>;
  error: string;
  onClose: () => void;
  onCourtesy: () => void;
  header: ReactNode;
  board: ReactNode;
  navigation: ReactNode;
};
type Edit = { kind: 'substitute' | 'absence' | 'add'; slotId: string; replacement: string };

function SwapIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 7h18l-4-4m4 14H3l4 4M21 7l-4 4M3 17l4-4" /></svg>;
}

function AvailabilityIcon({ restore = false }: { restore?: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9" /><path d="M8 12h8" />{restore && <path d="M12 8v8" />}
  </svg>;
}

function absenceGuidance({ config, view }: GameState, slotId: string) {
  const { absence } = config.league.gameplay;
  switch (absenceTreatment(config, view, slotId)) {
    case 'skip':
      return absence.policy === 'auto-out'
        ? 'This slot already took its one auto-out. Confirm a skip on later turns while the player is away.'
        : 'Confirm a skip each time this slot comes up. No out, plate appearance or at-bat is recorded.';
    case 'auto-out':
      return absence.repeat === 'once'
        ? 'Confirm one auto-out when this slot comes up. Skip later turns while the player is away.'
        : 'Confirm an auto-out each time this slot comes up while the player is away.';
    case 'umpire':
      return config.league.profileId === 'seed-snl-spn'
        ? 'In SNL, if the player misses a turn and returns, record an auto-out for that turn. If they leave early, skip their remaining turns. Enter the umpire’s ruling each time.'
        : 'When this slot comes up, record the umpire’s ruling and choose a skip or an auto-out.';
  }
}

function Identity({ player, coed }: { player: Player; coed: boolean }) {
  return <>
    <strong className="live-name">{player.name}</strong>
    <span className="team-jersey">{player.number.trim() && <span className="sr-only"> #</span>}{player.number.trim() || '–'}</span>
    {coed && player.category && <span className="live-category">{player.category}<span className="sr-only">-rule</span></span>}
  </>;
}

export function LineupManager({ state, disabled, readOnly, run, error, onClose, onCourtesy, header, board, navigation }: Props) {
  const { config: c, view: v } = state, g = c.league.gameplay;
  const [bench, setBench] = useState(false);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [note, setNote] = useState('');
  const scrollArea = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const selectedView = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const active = new Set(Object.values(v.membership));
  const onBase = new Set(Object.values(v.bases).flatMap(r => r ? [r.playerId, ...(r.runBy ? [r.runBy] : [])] : []));
  const candidates = c.roster.filter(p => !active.has(p.id));
  const canSub = candidates.some(p => !onBase.has(p.id));
  const locked = disabled || v.status !== 'active';
  const replacement = edit?.replacement ?? '';
  const reentry = v.departed.includes(replacement);
  const order = v.order ?? c.lineup;
  const position = order.findIndex(s => s.slotId === edit?.slotId);
  const begin = (kind: Edit['kind'], slotId = dueSlot(c, v).slotId, playerId = '') => {
    setNote('');
    setEdit({ kind, slotId, replacement: playerId });
  };
  useEffect(() => {
    if (edit?.kind && editor.current && scrollArea.current) {
      editor.current.focus({ preventScroll: true });
      const fits = editor.current.offsetHeight <= scrollArea.current.clientHeight;
      editor.current.scrollIntoView({ block: edit.kind === 'absence' && fits ? 'nearest' : 'start' });
    } else if (wasEditing.current) {
      selectedView.current?.focus();
    }
    wasEditing.current = !!edit;
  }, [edit?.kind]);
  const confirm = async () => {
    if (!edit || locked) return;
    const text = note.trim();
    const ok = await run(edit.kind === 'substitute'
      ? { type: 'substitute', slotId: edit.slotId, playerId: replacement, ...(text ? { note: text } : {}) }
      : edit.kind === 'add'
        ? { type: 'lineupAdd', slotId: newId(), playerId: replacement, ...(text ? { note: text } : {}) }
        : { type: 'availability', slotId: edit.slotId, available: false, ...(text ? { reason: text } : {}) });
    if (ok) { setEdit(null); setBench(false); }
  };
  return <Dialog screen title="Manage lineup" onClose={onClose}>
    <div className="lineup-scroll" ref={scrollArea}>
      <div className="app live-lineup">
        {header}
        {board}
        <div className="section-heading"><h2>Lineup</h2>{readOnly && <span className="badge amber">Read-only</span>}<button className="quiet" aria-label="Cancel and close" onClick={onClose}>✕</button></div>
        {edit ? <div className="live-edit panel" ref={editor} tabIndex={-1}>
          {edit.kind === 'add' ? <>
            <h3>Add {playerName(c, replacement)} to the bottom of the order?</h3>
            {reentry && g.reentry !== 'allowed' && <p className="notice">{g.reentry === 'not-allowed' ? 'Re-entry is not allowed by this game’s rules.' : 'Re-entry legality is unconfirmed: record the umpire check below.'}</p>}
            <label>Note / umpire check{reentry && g.reentry === 'unconfirmed' ? ' (required)' : ' (optional)'}<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
            <p className="muted">The new slot bats after the current last slot. The starting order and earlier statistics stay as they are.</p>
          </> : edit.kind === 'substitute' ? <>
            <h3>Substitute</h3>
            <label>Batting slot<select value={edit.slotId} onChange={e => setEdit({ ...edit, slotId: e.target.value })}>
              {order.map(({ slotId }, i) => <option key={slotId} value={slotId}>{i + 1}. {playerName(c, v.membership[slotId])}</option>)}
            </select></label>
            <label>Replace with<select value={replacement} onChange={e => setEdit({ ...edit, replacement: e.target.value })}>
              <option value="">Choose a player…</option>
              {candidates.map(x => <option key={x.id} value={x.id} disabled={onBase.has(x.id)}>{x.name}{x.number.trim() ? ' #' + x.number : ''}{onBase.has(x.id) ? ' (on base)' : v.departed.includes(x.id) ? ' (re-entry)' : ''}</option>)}
            </select></label>
            {reentry && g.reentry !== 'allowed' && <p className="notice">{g.reentry === 'not-allowed' ? 'Re-entry is not allowed by this game’s rules.' : 'Re-entry legality is unconfirmed: record the umpire check below.'}</p>}
            <label>Note / umpire check{reentry && g.reentry === 'unconfirmed' ? ' (required)' : ' (optional)'}<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
            <p className="muted">{replacement
              ? <>After: slot {position + 1} bats {playerName(c, replacement)} from the next time this slot is due. Upcoming now: {upcoming(c, v).map(u => playerName(c, u.slotId === edit.slotId ? replacement : u.playerId)).join(' → ')}.</>
              : 'A substitute bats from the slot’s next turn.'} Runners and earlier statistics stay as they are. Re-entry: {g.reentry}.</p>
          </> : <>
            <h3>Mark {playerName(c, v.membership[edit.slotId])} unavailable?</h3>
            <p>Slot {position + 1} stays in the batting order. No out is recorded now.</p>
            <p className="muted">{absenceGuidance(state, edit.slotId)}</p>
            <label>Reason (optional)<input value={note} maxLength={100} onChange={e => setNote(e.target.value)} placeholder="e.g. late, injured" /></label>
          </>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="button-row">
            <button className="secondary" onClick={() => setEdit(null)}>Cancel</button>
            <button className="primary" disabled={locked || (edit.kind === 'substitute' && !replacement)} onClick={() => void confirm()}>
              {edit.kind === 'substitute' ? 'Confirm substitution' : edit.kind === 'add' ? 'Add to lineup' : 'Mark unavailable'}
            </button>
          </div>
        </div> : <>
          <div className="seg side-pill" role="group" aria-label="Lineup view">
            <button ref={!bench ? selectedView : null} aria-pressed={!bench} onClick={() => setBench(false)}>Batting order</button>
            <button ref={bench ? selectedView : null} aria-pressed={bench} onClick={() => setBench(true)}>Bench ({candidates.length})</button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </>}
        {bench ? <ul className="live-order bench" aria-label="Bench">
          {!candidates.length && <li><span className="live-empty">No players on the bench.</span></li>}
          {candidates.map(p => <li key={p.id}>
            <Identity player={p} coed={g.coed.enabled} />
            <span className="badge">{onBase.has(p.id) ? 'On base' : v.departed.includes(p.id) ? 'Re-entry' : 'Bench'}</span>
            {!edit && !onBase.has(p.id) && <RowMenu label={`Actions for ${p.name}`}>
              {!onBase.has(p.id) && <button disabled={locked} onClick={() => begin('substitute', undefined, p.id)}><SwapIcon />Substitute player</button>}
              {canAddLateArrival(c, v, p.id) && <button disabled={locked} onClick={() => { setNote(''); setEdit({ kind: 'add', slotId: '', replacement: p.id }); }}>Add to bottom of order</button>}
            </RowMenu>}
          </li>)}
        </ul> : <ol className="live-order" aria-label="Batting order">
          {order.map(({ slotId }, i) => {
            const pid = v.membership[slotId], p = playerById(c, pid)!;
            const available = v.availability[slotId]?.available !== false;
            const due = i === v.cursor && isOurHalf(c, v) && !v.stopReason;
            const reason = v.availability[slotId]?.reason;
            return <li key={slotId} className={due ? 'due' : undefined}>
              <span className="live-position">{i + 1}. </span>
              <Identity player={p} coed={g.coed.enabled} />
              {!available ? <span className="badge amber">Unavailable</span>
                : due ? <span className="badge at-bat">At bat</span>
                : <span className="badge safe">{onBase.has(pid) ? 'On base' : 'Active'}</span>}
              {!edit && <RowMenu label={`Actions for ${p.name}, slot ${i + 1}`}>
                {canSub && <button disabled={locked} onClick={() => begin('substitute', slotId)}><SwapIcon />Substitute player</button>}
                {available ? <button disabled={locked} onClick={() => begin('absence', slotId)}><AvailabilityIcon />Mark unavailable</button>
                  : <button disabled={locked} onClick={() => void run({ type: 'availability', slotId, available: true })}><AvailabilityIcon restore />Mark available</button>}
                {canMoveDown(c, v, slotId, i + 2) && <button disabled={locked} onClick={() => void run({ type: 'lineupMove', slotId, position: i + 2 })}>Move down one</button>}
                {i + 2 < order.length && canMoveDown(c, v, slotId, order.length) && <button disabled={locked} onClick={() => void run({ type: 'lineupMove', slotId, position: order.length })}>Move to bottom</button>}
              </RowMenu>}
              {!available && reason && <span className="live-detail">{reason}</span>}
              {(!available || due) && onBase.has(pid) && <span className="live-detail">On base</span>}
              {v.autoOuts[slotId] > 0 && <span className="live-detail badge out">Auto-outs {v.autoOuts[slotId]}</span>}
            </li>;
          })}
        </ol>}
        {!edit && <div className="live-actions">
          {canSub && <button className="secondary" disabled={locked} onClick={() => begin('substitute')}>
            <SwapIcon />Substitute
          </button>}
          {!locked && canOfferCourtesy(state) && <button className="secondary courtesy-action" onClick={onCourtesy}><PlayIcon />Courtesy runner</button>}
          <button className="primary" onClick={onClose}><svg aria-hidden="true" viewBox="0 0 24 24"><path d="M21 12H3m7-7-7 7 7 7" /></svg>Return to scoring</button>
        </div>}
      </div>
    </div>
    {navigation}
  </Dialog>;
}
