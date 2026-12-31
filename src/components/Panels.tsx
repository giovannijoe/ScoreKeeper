import { useState } from 'react';
import { latestActiveEvent, undoneIds } from '../domain/engine.ts';
import { isThirdToFirstDP } from '../domain/rules.ts';
import { statPolicyLabel } from '../domain/statLabels.ts';
import { playerName } from '../domain/lineup.ts';
import type { Action, CreditField, GameState } from '../domain/types.ts';
import type { GameState as FrozenState } from '../frozen/v03/domain/types.ts';
import { rates as frozenRates } from '../frozen/v03/domain/engine.ts';
import type { GameState as V3State } from '../frozen/v04/domain/types.ts';
import { rates as v3Rates } from '../frozen/v04/domain/engine.ts';

type Run = (a: Action) => Promise<boolean>;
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
export function Scorebook({ state, disabled, run, readOnly = false }: { state: GameState; disabled: boolean; run: Run; readOnly?: boolean }) {
  const undone = undoneIds(state), latest = latestActiveEvent(state);
  const thirdToFirst = new Set(state.events.filter(e => e.action.type === 'play' && isThirdToFirstDP(e.action)).map(e => e.id));
  const units = state.events.filter(e => e.action.type !== 'undo').map(e => state.units[e.id]).filter(Boolean);
  const groups: { key: string; inning: number; half: string; side: string; items: typeof units }[] = [];
  for (const u of units) { const key = `${u.inning}-${u.half}`; let g = groups.at(-1); if (!g || g.key !== key) { g = { key, inning: u.inning, half: u.half, side: u.side, items: [] }; groups.push(g); } g.items.push(u); }
  // v0.8.1: an opponent fence HR is a scoring entry, not a control entry (it showed grey before).
  const isControl = (kind: string) => !['play', 'group', 'opponentRun', 'opponentOut', 'opponentFence', 'quickScore', 'absentOut', 'runnerOut'].includes(kind);
  return <section className="panel scorebook"><div className="section-heading"><h2>Scorebook</h2><span className="badge">{statPolicyLabel(state.config.stat.label)}</span></div>
    {!readOnly && <p className="muted">Newest first. Undo the latest entry first. Crossed-out entries stay in the history and can’t be redone.</p>}
    {state.view.customLabels.length > 0 && <p className="info">Team scoring choices used in this game: {state.view.customLabels.join(', ')}.</p>}
    {!readOnly && <PendingResolver state={state} disabled={disabled} run={run} />}
    {[...groups].reverse().map(g => { const last = [...g.items].reverse().find(u => !undone.has(u.id));
      return <div key={g.key} className="book-half"><h3><span>{g.half === 'top' ? 'Top' : 'Bottom'} {g.inning} · {g.side === 'us' ? state.config.teamName : state.config.opponent}</span><span>{last ? `${last.halfRunsAfter} R${last.outsAfter !== null ? ` · ${last.outsAfter} out` : ''}` : ''}</span></h3>
        <ol className="book-list">{[...g.items].reverse().map(u => { const isUndone = undone.has(u.id), isLatest = latest?.id === u.id;
          return <li key={u.id} className={`${isUndone ? 'undone' : ''} ${isControl(u.kind) ? 'control' : ''}`}><div><p>{u.text}{thirdToFirst.has(u.id) && ' Batter out before 1B.'}</p>{(u.labels.length > 0 || isUndone) && <div className="labels">{isUndone && <span className="badge">UNDONE</span>}{u.labels.map(l => <span key={l} className={`badge${/custom|pending|umpire/.test(l) ? ' amber' : ''}`}>{l}</span>)}</div>}{u.detail && <details><summary>Details</summary><p>{u.detail}</p></details>}</div>
            {!readOnly && !isUndone && <button className={isLatest ? 'secondary small' : 'quiet small'} disabled={disabled || !isLatest} title={isLatest ? 'Undo this unit' : 'Undo later events first'} aria-label={isLatest ? `Undo: ${u.text}` : 'Undo later events first'} onClick={() => void run({ type: 'undo', targetId: u.id })}>{isLatest ? (u.kind === 'endGame' ? 'Reopen' : 'Undo') : 'Undo later first'}</button>}</li>; })}</ol></div>; })}
    {!units.length && <p>No plays yet.</p>}</section>;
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
