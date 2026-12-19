import { useState, type ReactNode } from 'react';
import { BattingGrid, BattingTable } from './BattingTable.tsx';
import { isOurHalf, latestActiveEvent, mercyOffer, undoneIds } from '../domain/engine.ts';
import { isThirdToFirstDP } from '../domain/rules.ts';
import { fencePreview, FIELD_LABELS, RULE_FIELDS, statusOf } from '../domain/profiles.ts';
import { statPolicyLabel } from '../domain/statLabels.ts';
import { unknownFenceHalves } from '../domain/fence.ts';
import { playerById, playerName, upcoming } from '../domain/lineup.ts';
import { courtesyAllowed } from '../domain/courtesy.ts';
import { boxScore } from '../domain/boxScore.ts';
import { policyLine } from '../domain/export.ts';
import type { Action, CreditField, GameEndReason, GameState } from '../domain/types.ts';
import type { GameState as FrozenState } from '../frozen/v03/domain/types.ts';
import { rates as frozenRates } from '../frozen/v03/domain/engine.ts';
import type { GameState as V3State } from '../frozen/v04/domain/types.ts';
import { rates as v3Rates } from '../frozen/v04/domain/engine.ts';
import { Dialog } from './Dialog.tsx';
import { clock, timerRemainingMs } from './Scoring.tsx';

type Run = (a: Action) => Promise<boolean>;
export function LineupManager({ state, disabled, run, onClose }: { state: GameState; disabled: boolean; run: Run; onClose: () => void }) {
  const c = state.config, v = state.view, [editing, setEditing] = useState<string | null>(null);
  const [replacement, setReplacement] = useState(''), [note, setNote] = useState(''), [reason, setReason] = useState('');
  const active = new Set(Object.values(v.membership)), onBase = new Set(Object.values(v.bases).flatMap(r => r ? [r.playerId, ...(r.runBy ? [r.runBy] : [])] : []));
  const candidates = c.roster.filter(p => !active.has(p.id));
  const reentry = (pid: string) => v.departed.includes(pid);
  const g = c.league.gameplay;
  return <Dialog title="Manage lineup" onClose={onClose}>
    <p className="muted">A substitute bats from the slot’s next turn; runners and earlier statistics stay as they are. Re-entry: {g.reentry}. Absent batters: {g.absence.policy}{g.absence.policy === 'auto-out' ? ` (${g.absence.repeat})` : ''}.</p>
    <ol className="book-list">{c.lineup.map((slot, i) => { const pid = v.membership[slot.slotId], p = playerById(c, pid), available = v.availability[slot.slotId]?.available !== false, due = i === v.cursor && isOurHalf(c, v);
      return <li key={slot.slotId}><div><p><strong>{i + 1}. {p?.name}</strong> #{p?.number}{g.coed.enabled && p?.category ? ` · ${p.category}-rule` : ''}{due ? ' · NOW' : ''}{onBase.has(pid) ? ' · on base' : ''}</p>
        <div className="labels">{available ? <span className="badge safe">AVAILABLE</span> : <span className="badge amber">UNAVAILABLE{v.availability[slot.slotId]?.reason ? ` · ${v.availability[slot.slotId].reason}` : ''}</span>}{(v.autoOuts[slot.slotId] ?? 0) > 0 && <span className="badge out">AUTO-OUTS {v.autoOuts[slot.slotId]}</span>}</div>
        {editing === slot.slotId && <div className="rule-field"><label>Replace with<select value={replacement} onChange={e => setReplacement(e.target.value)}><option value="">Choose a player…</option>{candidates.map(x => <option key={x.id} value={x.id} disabled={onBase.has(x.id)}>{x.name} #{x.number}{onBase.has(x.id) ? ' (on base)' : reentry(x.id) ? ' (re-entry)' : ''}</option>)}</select></label>
          {replacement && reentry(replacement) && g.reentry !== 'allowed' && <p className="notice">{g.reentry === 'not-allowed' ? 'Re-entry is not allowed by this game’s rules.' : 'Re-entry legality is unconfirmed: record the umpire check below.'}</p>}
          <label>Note / umpire check{replacement && reentry(replacement) && g.reentry === 'unconfirmed' ? ' (required)' : ' (optional)'}<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
          {replacement && <p className="muted">After: slot {i + 1} bats {playerName(c, replacement)} from the next time this slot is due. Upcoming now: {upcoming(c, v).map(u => playerName(c, u.slotId === slot.slotId ? replacement : u.playerId)).join(' → ')}.</p>}
          <div className="button-row"><button className="primary" disabled={disabled || !replacement} onClick={() => void run({ type: 'substitute', slotId: slot.slotId, playerId: replacement, ...(note.trim() ? { note: note.trim() } : {}) }).then(ok => { if (ok) { setEditing(null); setReplacement(''); setNote(''); } })}>Confirm substitution</button><button className="secondary" onClick={() => setEditing(null)}>Cancel</button></div></div>}
        {editing === `avail-${slot.slotId}` && <div className="rule-field"><label>Reason (optional)<input value={reason} maxLength={100} onChange={e => setReason(e.target.value)} placeholder="e.g. late, injured" /></label><div className="button-row"><button className="primary" disabled={disabled} onClick={() => void run({ type: 'availability', slotId: slot.slotId, available: false, ...(reason.trim() ? { reason: reason.trim() } : {}) }).then(ok => { if (ok) { setEditing(null); setReason(''); } })}>Mark unavailable</button><button className="secondary" onClick={() => setEditing(null)}>Cancel</button></div></div>}
      </div><div style={{ display: 'grid', gap: 6 }}><button className="secondary small" disabled={disabled || state.view.status !== 'active'} onClick={() => { setEditing(slot.slotId); setReplacement(''); setNote(''); }}>Replace</button>
        {available ? <button className="secondary small" disabled={disabled || state.view.status !== 'active'} onClick={() => setEditing(`avail-${slot.slotId}`)}>Unavailable</button> : <button className="secondary small" disabled={disabled} onClick={() => void run({ type: 'availability', slotId: slot.slotId, available: true })}>Available</button>}</div></li>; })}</ol>
    <p className="muted">Bench: {c.roster.filter(p => !active.has(p.id)).map(p => `${p.name} #${p.number}`).join(', ') || 'none'}. {courtesyAllowed(c) ? 'A courtesy runner is not a substitution: use Courtesy runner… on the Score screen.' : 'Courtesy runners are not allowed by this game’s league rules.'}</p>
  </Dialog>;
}
export function GameControls({ state, disabled, run, onClose, now, initialEnd, onSave, onDiscard }: { state: GameState; disabled: boolean; run: Run; onClose: () => void; now: number; initialEnd?: GameEndReason; onSave?: () => void; onDiscard?: () => void }) {
  const c = state.config, v = state.view, g = c.league.gameplay, t = v.control.timer, remaining = timerRemainingMs(t, now);
  const [scope, setScope] = useState<'current' | 'next'>('next'), [open, setOpen] = useState(g.openLastInning), [declReason, setDeclReason] = useState('');
  const [adjust, setAdjust] = useState(5), [adjustReason, setAdjustReason] = useState('');
  const [endReason, setEndReason] = useState<GameEndReason>(initialEnd ?? 'umpire'), [treatment, setTreatment] = useState<'actual' | 'revert' | ''>(g.calledScore === 'unconfirmed' ? '' : g.calledScore), [endNote, setEndNote] = useState('');
  const [recon, setRecon] = useState<Record<string, { count: string; note: string }>>({});
  const mercy = mercyOffer(c, v), unknown = unknownFenceHalves(v), active = v.status === 'active';
  const target = v.inning + (scope === 'next' ? 1 : 0);
  return <Dialog title="Game controls" onClose={onClose}>
    {onSave && <section className="rule-field" aria-label="Save this game"><header><h3>Save this game</h3></header><p className="muted">Every play is saved on this device as you go. A game file is a copy you can keep or open on another device.</p><button className="secondary full" onClick={onSave}>Save game file (JSON)</button></section>}
    <section className="rule-field"><header><h3>Rules for this game</h3><span className="badge">{c.league.hash}</span></header><p className="muted">{policyLine(state)}</p><details><summary>Field status</summary><ul className="summary-list">{RULE_FIELDS.map(f => <li key={f}>{FIELD_LABELS[f]}: <span className={`status-chip ${statusOf(c.league.fieldStatus, f)}`}>{statusOf(c.league.fieldStatus, f)}</span>{c.league.valueOrigins[f] === 'override' ? ' · changed for this game' : ''}</li>)}</ul><p className="muted">{fencePreview(g)}</p></details></section>
    {active && <section className="rule-field"><header><h3>Umpire called last inning</h3>{v.control.declared && <span className="badge">Declared: inning {v.control.declared.inning}</span>}</header>
      <div className="seg"><button className="secondary" aria-pressed={scope === 'current'} onClick={() => setScope('current')}>Current whole inning ({v.inning})</button><button className="secondary" aria-pressed={scope === 'next'} onClick={() => setScope('next')}>Next whole inning ({v.inning + 1})</button></div>
      <label className="check"><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} />Open (no run cap; outs, fence limits and mercy still apply)</label>
      {scope === 'current' && v.half === 'bottom' && <p className="notice">The top of {v.inning} already finished under its previous cap; it is not changed retroactively. Use LIFO undo if the umpire requires a correction.</p>}
      <label>Reason (optional)<input value={declReason} maxLength={300} onChange={e => setDeclReason(e.target.value)} placeholder="e.g. Umpire: last inning due to light" /></label>
      <button className="primary full" disabled={disabled} onClick={() => void run({ type: 'declareFinal', inning: target, scope, open, ...(declReason.trim() ? { reason: declReason.trim() } : {}) }).then(ok => { if (ok) setDeclReason(''); })}>Record: inning {target} is the last{open ? ' (open)' : ''}</button><p className="muted">Also one tap from the score header: “Call last inning”.</p></section>}
    {active && <section className="rule-field"><header><h3>Timer</h3>{remaining !== null && <span className="badge">{remaining > 0 ? `${clock(remaining)} left` : 'Time reached'}</span>}</header>
      {g.time.minutes === null ? <p className="muted">Time limit unconfigured for this game; no period is guessed.</p> : <>
        <p className="muted">{g.time.minutes} min · when reached: {g.time.expiry === 'finish-inning' ? 'no new inning' : g.time.expiry === 'finish-pa' ? 'finish the PA' : 'umpire hard stop'}. Timer zero asks for the umpire’s decision; it never ends the game by itself.</p>
        <div className="button-row">{!t.startedAt && <button className="primary" disabled={disabled} onClick={() => void run({ type: 'timer', op: 'start' })}>Start timer</button>}{t.startedAt && !t.pausedAt && <button className="secondary" disabled={disabled} onClick={() => void run({ type: 'timer', op: 'pause' })}>Pause</button>}{t.pausedAt && <button className="secondary" disabled={disabled} onClick={() => void run({ type: 'timer', op: 'resume' })}>Resume</button>}</div>
        {t.startedAt && <div className="inline-fields"><label>Adjust minutes<input type="number" min={-120} max={120} value={adjust} onChange={e => setAdjust(Number(e.target.value))} /></label><label>Reason<input value={adjustReason} maxLength={300} onChange={e => setAdjustReason(e.target.value)} /></label><button className="secondary" disabled={disabled || !adjustReason.trim() || !adjust} onClick={() => void run({ type: 'timer', op: 'adjust', minutes: adjust, reason: adjustReason.trim() }).then(ok => { if (ok) setAdjustReason(''); })}>Record adjustment</button></div>}</>}</section>}
    {g.fence.mode !== 'none' && <section className="rule-field"><header><h3>Fence counts</h3><span className="badge">{unknown.length ? `${unknown.length} unknown` : 'all known'}</span></header>
      {!unknown.length ? <p className="muted">All fence counts are known. Corrections of known counts use LIFO undo.</p> : unknown.map(h => { const k = `${h.side}-${h.inning}-${h.half}`, r = recon[k] ?? { count: '', note: '' };
        return <div key={k} className="pending-card"><strong>{h.side === 'us' ? c.teamName : c.opponent} · {h.half} {h.inning}: count unknown</strong><div className="inline-fields"><label>Count<input type="number" min={0} value={r.count} onChange={e => setRecon({ ...recon, [k]: { ...r, count: e.target.value } })} /></label><label>Source (required)<input value={r.note} maxLength={300} onChange={e => setRecon({ ...recon, [k]: { ...r, note: e.target.value } })} placeholder="e.g. opponent scorer" /></label></div>
          <button className="primary full" disabled={disabled || r.count === '' || !r.note.trim()} onClick={() => void run({ type: 'fenceReconcile', side: h.side, inning: h.inning, half: h.half, count: Number(r.count), note: r.note.trim() })}>Reconcile count</button></div>; })}</section>}
    {active && <section className="rule-field"><header><h3>End Game</h3>{mercy && <span className="badge safe">Mercy offered</span>}</header>
      <p className="muted">Regulation and called-last-inning games end when you confirm the final half. Use this for time, mercy, an umpire stop or an administrative result. Reversible: Reopen via Undo.</p>
      <div className="seg">{(['time', 'mercy', 'umpire', 'forfeit'] as const).map(r => <button key={r} className="secondary" aria-pressed={endReason === r} disabled={r === 'mercy' && !mercy} onClick={() => setEndReason(r)}>{r === 'mercy' ? 'Mercy' : r === 'time' ? 'Time ruling' : r === 'umpire' ? 'Umpire / injury / other' : 'Forfeit / admin'}</button>)}</div>
      {endReason === 'mercy' && mercy && <p className="info">{mercy}</p>}
      <p><strong>Official score</strong>{g.calledScore === 'unconfirmed' ? ' (league rule unconfirmed — choose explicitly)' : ` (profile: ${g.calledScore})`}</p>
      <div className="seg"><button className="secondary" aria-pressed={treatment === 'actual'} onClick={() => setTreatment('actual')}>Keep actual score {v.score.us}–{v.score.opponent}</button><button className="secondary" aria-pressed={treatment === 'revert'} onClick={() => setTreatment('revert')}>Revert to last completed inning</button></div>
      {treatment === 'revert' && <p className="muted">Official statistics then exclude the reverted partial-inning credits; all observations stay in the raw history.</p>}
      <label>Reason / umpire decision{endReason === 'mercy' ? ' (optional)' : ' (required)'}<input value={endNote} maxLength={300} onChange={e => setEndNote(e.target.value)} /></label>
      {(v.pending.length > 0 || unknown.length > 0) && <p className="notice">Warnings: {v.pending.length ? `${v.pending.length} pending statistical credit(s). ` : ''}{unknown.length ? `${unknown.length} unknown fence count(s).` : ''} The score can still be finalized; statistics stay labeled incomplete.</p>}
      <button className="danger full big" disabled={disabled || !treatment || (endReason !== 'mercy' && !endNote.trim()) || (endReason === 'mercy' && !mercy)} onClick={() => void run({ type: 'endGame', reason: endReason, treatment: treatment as 'actual' | 'revert', ...(endNote.trim() ? { note: endNote.trim() } : {}) }).then(ok => { if (ok) onClose(); })}>End Game</button></section>}
    {onDiscard && <section className="rule-field danger-zone" aria-label="Discard this game"><header><h3>Discard this game</h3></header><p className="muted">For a test or throwaway game: deletes it from this device. It is not counted in your stats.</p><button className="danger full" disabled={disabled} onClick={onDiscard}>Discard this game</button></section>}
  </Dialog>;
}
function PendingResolver({ state, disabled, run }: { state: GameState; disabled: boolean; run: Run }) {
  const [values, setValues] = useState<Record<string, Record<string, string>>>({}), [basis, setBasis] = useState<Record<string, string>>({});
  if (!state.view.pending.length) return null;
  return <section aria-label="Pending statistical credit"><h3>Pending statistical credit · {state.view.pending.length}</h3><p className="muted">Unknown is not zero. Resolving changes statistical credit only — never bases, outs, score or fence counts — and is undone in order.</p>
    {state.view.pending.map(p => { const k = `${p.unitId}|${p.playerId}`, v = values[k] ?? {};
      const ready = p.fields.every(f => v[f] !== undefined && v[f] !== '') && (basis[k] ?? '').trim();
      return <div key={k} className="pending-card"><strong>{playerName(state.config, p.playerId)} · {p.half} {p.inning}</strong><p>{p.reason} Pending: {p.fields.join(', ')}.</p>
        <div className="inline-fields">{p.fields.map((f: CreditField) => <label key={f}>{f}<input type="number" min={0} max={f === 'TB' ? 4 : f === 'RBI' ? p.maxRbi : 1} value={v[f] ?? ''} onChange={e => setValues({ ...values, [k]: { ...v, [f]: e.target.value } })} /></label>)}</div>
        <label>Decision basis (required)<input value={basis[k] ?? ''} maxLength={300} onChange={e => setBasis({ ...basis, [k]: e.target.value })} placeholder="e.g. league office ruling" /></label>
        <button className="primary full" disabled={disabled || !ready} onClick={() => void run({ type: 'statResolve', targetId: p.unitId, playerId: p.playerId, values: Object.fromEntries(p.fields.map(f => [f, Number(v[f])])), basis: (basis[k] ?? '').trim() })}>Resolve credit</button></div>; })}</section>;
}
export function Scorebook({ state, disabled, run }: { state: GameState; disabled: boolean; run: Run }) {
  const undone = undoneIds(state), latest = latestActiveEvent(state);
  const thirdToFirst = new Set(state.events.filter(e => e.action.type === 'play' && isThirdToFirstDP(e.action)).map(e => e.id));
  const units = state.events.filter(e => e.action.type !== 'undo').map(e => state.units[e.id]).filter(Boolean);
  const groups: { key: string; inning: number; half: string; side: string; items: typeof units }[] = [];
  for (const u of units) { const key = `${u.inning}-${u.half}`; let g = groups.at(-1); if (!g || g.key !== key) { g = { key, inning: u.inning, half: u.half, side: u.side, items: [] }; groups.push(g); } g.items.push(u); }
  // v0.8.1: an opponent fence HR is a scoring entry, not a control entry (it showed grey before).
  const isControl = (kind: string) => !['play', 'group', 'opponentRun', 'opponentOut', 'opponentFence', 'quickScore', 'absentOut', 'runnerOut'].includes(kind);
  return <section className="panel scorebook"><div className="section-heading"><h2>Scorebook</h2><span className="badge">{statPolicyLabel(state.config.stat.label)}</span></div>
    <p className="muted">Newest first. Undo the latest entry first. Crossed-out entries stay in the history and can’t be redone.</p>
    {state.view.customLabels.length > 0 && <p className="info">Team scoring choices used in this game: {state.view.customLabels.join(', ')}.</p>}
    <PendingResolver state={state} disabled={disabled} run={run} />
    {[...groups].reverse().map(g => { const last = [...g.items].reverse().find(u => !undone.has(u.id));
      return <div key={g.key} className="book-half"><h3><span>{g.half === 'top' ? 'Top' : 'Bottom'} {g.inning} · {g.side === 'us' ? state.config.teamName : state.config.opponent}</span><span>{last ? `${last.halfRunsAfter} R${last.outsAfter !== null ? ` · ${last.outsAfter} out` : ''}` : ''}</span></h3>
        <ol className="book-list">{[...g.items].reverse().map(u => { const isUndone = undone.has(u.id), isLatest = latest?.id === u.id;
          return <li key={u.id} className={`${isUndone ? 'undone' : ''} ${isControl(u.kind) ? 'control' : ''}`}><div><p>{u.text}{thirdToFirst.has(u.id) && ' Batter out before 1B.'}</p>{(u.labels.length > 0 || isUndone) && <div className="labels">{isUndone && <span className="badge">UNDONE</span>}{u.labels.map(l => <span key={l} className={`badge${/custom|pending|umpire/.test(l) ? ' amber' : ''}`}>{l}</span>)}</div>}{u.detail && <details><summary>Details</summary><p>{u.detail}</p></details>}</div>
            {!isUndone && <button className={isLatest ? 'secondary small' : 'quiet small'} disabled={disabled || !isLatest} title={isLatest ? 'Undo this unit' : 'Undo later events first'} aria-label={isLatest ? `Undo: ${u.text}` : 'Undo later events first'} onClick={() => void run({ type: 'undo', targetId: u.id })}>{isLatest ? (u.kind === 'endGame' ? 'Reopen' : 'Undo') : 'Undo later first'}</button>}</li>; })}</ol></div>; })}
    {!units.length && <p>No plays yet.</p>}</section>;
}
// The picker and view buttons stay mounted so changing views preserves keyboard focus.
export function StatsView({ state, controls }: { state: GameState | null; controls?: ReactNode }) {
  const [help, setHelp] = useState(false);
  return <section className="panel game-batting">
    {state && <div className="section-heading">
      <h2>Batting statistics</h2>
      <button className="quiet stats-help" type="button" aria-label="About batting statistics" onClick={() => setHelp(true)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9v.2" />
        </svg>
      </button>
    </div>}
    {controls}
    {state && <GameTotals state={state} help={help} closeHelp={() => setHelp(false)} />}
  </section>;
}

function displayCounts(counts: ReturnType<typeof boxScore>['totals'], pending: ReadonlySet<CreditField>) {
  const values: Record<string, string | number> = { ...counts, 'HR(F)': counts.HR_F, 'HR(I)': counts.HR_I };
  for (const field of pending) values[field] = `${counts[field]}…`;
  return values;
}

function GameTotals({ state, help, closeHelp }: { state: GameState; help: boolean; closeHelp: () => void }) {
  const { label, players, totals, fields, pendingCount, highlights } = boxScore(state);
  const rows = players.map(p => ({
    key: p.id, name: p.name, number: p.number, pending: p.fields.size > 0, values: displayCounts(p.values, p.fields),
  }));
  const team = displayCounts(totals, fields);
  return <>
    {label !== 'all active events' && <p className="notice">{label[0].toUpperCase() + label.slice(1)}.</p>}
    {pendingCount > 0 && <p className="notice">{pendingCount} pending credit entr{pendingCount === 1 ? 'y' : 'ies'}: box score is INCOMPLETE. Resolve in the Scorebook; strict CSV export is blocked until then.</p>}
    <BattingTable summary={<span className={`badge${state.config.stat.label === 'custom' ? ' amber' : ''}`}>{statPolicyLabel(state.config.stat.label)}</span>} rows={rows} totals={team} />
    {highlights.length > 0 && <dl className="box-highlights" aria-label="Batting summary">
      {highlights.map(({ field, entries }) => <div key={field}>
        <dt>{field}</dt>
        <dd>{entries.map((p, i) => <span key={p.id}>{i > 0 && ', '}{p.name}{p.number.trim() && ` #${p.number}`}&nbsp;<strong>{p.count}{p.pending && '…'}</strong></span>)}</dd>
      </div>)}
    </dl>}
    <details className="box-breakdown">
      <summary>Plate appearances, BB2 and HR breakdown</summary>
      <BattingGrid rows={rows} totals={team} label="Game batting breakdown" columns={['PA', 'BB2', 'HR(F)', 'HR(I)']} />
    </details>
    {help && <Dialog title="About batting statistics" onClose={closeHelp}>
      <p>{label[0].toUpperCase() + label.slice(1)}. An ellipsis (…) marks pending credit.</p>
      <dl className="info-list">
        <div><dt>SO</dt><dd>Strikeouts</dd></div>
        <div><dt>TB</dt><dd>Total bases from hits</dd></div>
        <div><dt>HR</dt><dd>HR(F) + HR(I)</dd></div>
        <div><dt>BB2</dt><dd>Coed two-base walk, counted once in BB</dd></div>
        <div><dt>SF</dt><dd>Sacrifice fly, no at-bat</dd></div>
      </dl>
    </Dialog>}
  </>;
}
/** Read-only view of an earlier version's game (schema 1/2 via frozen v0.3; schema 3 via frozen v0.4). Never rescored. */
export function LegacyView({ schema, state, onClose, onDownload }: { schema: number; state: FrozenState | V3State; onClose: () => void; onDownload: (kind: 'json' | 'stats' | 'innings') => void }) {
  const v = state.view, v3 = schema === 3;
  const avg = (id: string) => v3 ? (v3Rates((state as V3State).view.stats[id]).AVG ?? 0) : frozenRates((state as FrozenState).view.stats[id]).AVG;
  return <section className="panel" aria-label="Previous-version game (read-only)"><div className="section-heading"><h2>Previous-version game · read-only</h2><button className="secondary small" onClick={onClose}>Close</button></div>
    <p className="info"><strong>Schema {schema} · {schema === 1 ? 'v0.1 legacy' : schema === 2 ? 'v0.2/v0.3 official-v2' : 'v0.4 league-aware'}.</strong> Opened through the frozen {v3 ? 'v0.4' : 'v0.3'} replay. Its original scoring and exports are unchanged; v0.5 does not continue or rescore it (no v0.5 rule such as the derived sacrifice fly is applied retroactively). To keep scoring it, use the {v3 ? 'v0.4' : 'v0.3'} build.</p>
    <p><strong>{state.config.teamName} {v.score.us} — {v.score.opponent} {state.config.opponent}</strong> · {state.config.date} · {v.status === 'complete' ? `Final · ${v.completionReason ?? ''}` : `in progress (inning ${v.inning}, ${v.half})`}</p>
    <div className="table-scroll"><table><thead><tr><th>Player</th><th>AB</th><th>H</th><th>R</th><th>RBI</th><th>BB</th><th>AVG</th></tr></thead><tbody>{state.config.roster.map(p => { const s = v.stats[p.id]; return <tr key={p.id}><th>{p.name}</th><td>{s.AB}</td><td>{s.H}</td><td>{s.R}</td><td>{s.RBI}</td><td>{s.BB}</td><td>{avg(p.id).toFixed(3)}</td></tr>; })}</tbody></table></div>
    <div className="button-row"><button className="secondary" onClick={() => onDownload('json')}>Original JSON backup</button><button className="secondary" onClick={() => onDownload('stats')}>Original stats CSV</button><button className="secondary" onClick={() => onDownload('innings')}>Original innings CSV</button></div></section>;
}
