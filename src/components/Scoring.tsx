import { Dialog } from './Dialog.tsx';
import { PlayIcon } from './PlayIcon.tsx';
import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { availableActions, capFor, isOurHalf, mercyOffer, needsConfirmation, opponentWalkoffMargin } from '../domain/engine.ts';
import { allowanceCount, fenceGate, fenceHalf, fenceHeadroom } from '../domain/fence.ts';
import { absenceTreatment, allUnavailable, dueSlot, gameLine, playerById, playerName, upcoming } from '../domain/lineup.ts';
import { fenceTap } from '../domain/overLimit.ts';
import { courtesyAllowed } from '../domain/courtesy.ts';
import type { Action, CaughtKind, GameState, Outcome, TimerState } from '../domain/types.ts';

export function timerRemainingMs(t: TimerState, now: number): number | null {
  if (!t.startedAt || t.minutes === null) return null;
  const end = t.pausedAt ? Date.parse(t.pausedAt) : now;
  return t.minutes * 60000 + t.adjustMs - (end - Date.parse(t.startedAt) - t.pausedMs);
}
export const clock = (ms: number) => { const s = Math.max(0, Math.round(Math.abs(ms) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** Re-renders every second; flags a wall-clock discontinuity (device clock change / long suspend) for review. */
export function useClock(): { now: number; suspect: boolean } {
  const [now, setNow] = useState(Date.now()); const [suspect, setSuspect] = useState(false);
  const last = useRef({ wall: Date.now(), mono: performance.now() });
  useEffect(() => {
    const id = window.setInterval(() => {
      const wall = Date.now(), mono = performance.now();
      if (Math.abs((wall - last.current.wall) - (mono - last.current.mono)) > 60_000) setSuspect(true);
      last.current = { wall, mono }; setNow(wall);
    }, 1000);
    return () => window.clearInterval(id);
  }, []);
  return { now, suspect };
}
export type TimeOffer = { reached: boolean; offer: boolean; text: string } | null;
export function timeOffer(state: GameState, now: number): TimeOffer {
  const remaining = timerRemainingMs(state.view.control.timer, now);
  if (remaining === null || remaining > 0 || state.view.status !== 'active') return remaining === null ? null : { reached: false, offer: false, text: '' };
  const v = state.view, expiry = state.config.league.gameplay.time.expiry;
  const inningDone = (v.half === 'bottom' && !!v.stopReason) || (v.half === 'top' && v.halfUnits === 0 && !v.stopReason && v.inning > 1);
  const offer = expiry !== 'finish-inning' || inningDone;
  return { reached: true, offer, text: expiry === 'finish-inning' ? (offer ? 'Time reached and the inning is complete.' : 'Time reached — finish the current inning (no new inning).') : expiry === 'finish-pa' ? 'Time reached — the current plate appearance is complete.' : 'Time reached — umpire hard stop.' };
}
export function ScoreHeader({ state, now, clockSuspect, onWhyFence, onLastInning, disabled = false }: { state: GameState; now: number; clockSuspect: boolean; onWhyFence: () => void; onLastInning?: () => void; disabled?: boolean }) {
  const v = state.view, c = state.config, ours = isOurHalf(c, v), cap = capFor(c, v);
  const fenceOn = !['none', 'unlimited'].includes(c.league.gameplay.fence.mode), gate = fenceGate(c, v, ours ? 'us' : 'opponent');
  const remaining = timerRemainingMs(v.control.timer, now);
  const final = v.inning >= v.control.finalInning;
  return <section className="panel scoreboard" aria-label="Score">
    <div className="scoreline"><div><span className="team">{c.teamName}</span><strong>{v.score.us}</strong></div><span className="muted">vs</span><div><span className="team">{c.opponent}</span><strong>{v.score.opponent}</strong></div></div>
    {v.status === 'active' && <div className="half-row"><p className="half-label">{v.half === 'top' ? '▲ TOP' : '▼ BOTTOM'} {v.inning}{final ? ' · LAST INNING' : ` of ${v.control.finalInning}`} · {ours ? 'OUR HALF' : `${c.opponent.toUpperCase()} BATTING`}{v.control.declared ? ' · CALLED' : ''}</p>{onLastInning && !final && <button className="secondary small last-inning" disabled={disabled} onClick={onLastInning}>{v.control.declared ? `Last: inning ${v.control.finalInning} · change` : 'Call last inning'}</button>}</div>}
    {v.status === 'active' && <div className="half-summary">
      <div><span className="value" aria-label={`Outs ${v.outs ?? 'untracked'}`}>{v.outs === null ? '—' : `${v.outs}/3`}{v.outs !== null && <span className="outs-dots" aria-hidden="true">{[0, 1, 2].map(i => <i key={i} className={i < (v.outs ?? 0) ? 'on' : ''} />)}</span>}</span><span className="label">{v.outs === null ? 'OUTS UNTRACKED' : 'OUTS'}</span></div>
      <div><span className="value">{v.halfRuns}</span><span className="label">RUNS THIS HALF</span></div>
      <div><span className="value">{cap === null ? 'OPEN' : cap}</span><span className="label">{cap === null ? 'NO RUN CAP' : 'RUN CAP'}</span></div></div>}
    <div className="board-foot">
    {fenceOn && <div className={`rule-row${['review', 'unconfirmed', 'wait', 'blocked'].includes(gate.status) ? ' amber' : ''}`}><span><strong>Fence HR</strong> · Us {allowanceCount(c, v, 'us') ?? '?'} / {c.opponent} {allowanceCount(c, v, 'opponent') ?? '?'} · {ours ? '' : `${c.opponent}: `}{gate.short}</span>{gate.reason && <button className="quiet small" onClick={onWhyFence}>Why?</button>}</div>}
    {remaining !== null && <div className={`rule-row${remaining <= 0 || clockSuspect ? ' amber' : ''}`} role="timer"><span><strong>Timer</strong> · {remaining > 0 ? `${clock(remaining)} remaining${v.control.timer.pausedAt ? ' · PAUSED' : ''}` : 'Time reached — umpire decision required'}</span>{clockSuspect && <span className="badge amber">Timer needs review (device clock changed)</span>}</div>}
    </div>
  </section>;
}
/** Secondary information stays reachable below the play controls. Limited budgets stay live on the board. */
export function ScoreDetails({ state }: { state: GameState }) {
  const { config: c, view: v } = state;
  const mode = c.league.gameplay.fence.mode;
  return <div className="score-details">
    {mode === 'none' && <div className="rule-row">Fence HR · No fence (N/A) · HR(I) available</div>}
    {mode === 'unlimited' && <div className="rule-row">Fence HR · Us {allowanceCount(c, v, 'us') ?? '?'} / {c.opponent} {allowanceCount(c, v, 'opponent') ?? '?'} · Unlimited</div>}
    <details><summary>Line score</summary><div className="table-scroll"><table className="inning-table"><caption className="sr-only">Runs by inning</caption><thead><tr><th>Team</th>{v.innings.map((_, i) => <th key={i} className={i + 1 === v.inning ? 'current-inning' : ''}>{i + 1}</th>)}<th>R</th></tr></thead><tbody>
      <tr><th>{c.teamName}</th>{v.innings.map((r, i) => <td key={i}>{r.us ?? '—'}{r.us !== null && !r.usEnded ? '*' : ''}</td>)}<td><strong>{v.score.us}</strong></td></tr>
      <tr><th>{c.opponent}</th>{v.innings.map((r, i) => <td key={i}>{r.opponent ?? '—'}{r.opponent !== null && !r.opponentEnded ? '*' : ''}</td>)}<td><strong>{v.score.opponent}</strong></td></tr></tbody></table></div><p className="muted">* half in progress · — not played</p></details>
  </div>;
}
export function FieldAndLineup({ state, onManage, onCourtesy }: { state: GameState; onManage: () => void; /** v0.9.3 (SK-11): shown only when the league allows courtesy runners and someone is on base in our half. */ onCourtesy?: () => void }) {
  const v = state.view, c = state.config;
  const courtesy = onCourtesy && courtesyAllowed(c) && isOurHalf(c, v) && v.status === 'active' && !v.stopReason && Object.values(v.bases).some(Boolean);
  const strip = upcoming(c, v), labels = ['NOW', 'ON DECK', 'IN HOLE'], cls = ['now', 'deck', 'hole'];
  return <div className="field-lineup">
    <div className="field" aria-label="Bases">
      <div className="diamond" aria-hidden="true" />{([1, 2, 3] as const).map(base => { const r = v.bases[base]; const p = r && playerById(c, r.playerId), cr = r?.runBy ? playerById(c, r.runBy) : undefined;
        // v0.9.3 (SK-11): the base keeps showing the player who reached; a courtesy runner adds a small CR tag (the name is read out).
        return <div className={`base base-${base}${r ? ' occupied' : ''}`} key={base}><span>{base}B</span><strong>{p ? p.name : 'Empty'}{cr && <> <span className="cr-tag" aria-hidden="true">CR</span><span className="sr-only">, courtesy runner {cr.name}</span></>}</strong></div>; })}<div className="home-plate" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M3 17V8l7-6 7 6v9Z" fill="none" stroke="currentColor" strokeWidth="2" /></svg></div></div>
    <ol className="upcoming" aria-label="Batting order: now, on deck, in the hole">{strip.map((u, i) => { const p = playerById(c, u.playerId); return <li key={u.slotId + i} className={cls[i]}><span className="slot-label">{labels[i]}{i === 0 && <span className="game-line"> · {gameLine(v.stats[u.playerId])}</span>}</span><span className="who">{p?.name}{p?.number?.trim() && <> <span className="muted">#{p.number}</span></>}{c.league.gameplay.coed.enabled && p?.category && <span className={`mf mf-${p.category}`} aria-label={p.category === 'F' ? 'female' : 'male'}>{p.category}</span>}</span>{u.marker && <span className="marker">{u.marker}</span>}</li>; })}</ol>
    <div className="runner-controls">
      <button className="secondary" onClick={onManage} aria-label="Manage lineup / substitutes">Manage lineup</button>
      {courtesy && <button className="secondary courtesy-action" onClick={onCourtesy} aria-label="Courtesy runner…"><PlayIcon />Courtesy runner</button>}
    </div>
  </div>;
}
/** Opponent half: our lineup is secondary information, shown compactly BELOW the opponent scoring panel. */
export function DueUp({ state, onManage }: { state: GameState; onManage: () => void }) {
  const c = state.config, strip = upcoming(c, state.view);
  return <div className="due-up"><span><strong>Due up for us:</strong> {strip.map(u => { const p = playerById(c, u.playerId); return `${p?.name ?? '?'}${c.league.gameplay.coed.enabled && p?.category ? ` (${p.category})` : ''}${u.marker ? ' · absent' : ''}`; }).join(' → ')}</span><button className="quiet small" onClick={onManage}>Lineup</button></div>;
}
type PlayButton = [Outcome, string, string];
// D-62: league-specific actions end each group so hiding them never moves another button.
const GROUPS: [string, PlayButton[]][] = [
  ['Hits / Walks', [
    ['1B', '1B', 'Single'], ['2B', '2B', 'Double'], ['3B', '3B', 'Triple'],
    ['HRI', 'HR(I)', 'Inside park'], ['BB', 'BB', 'Walk'], ['HR', 'HR(F)', 'Fence HR'],
  ]],
  ['Outs / Other plays', [
    ['K', 'K', 'Strikeout'], ['airout', 'Caught', 'Fly, line or pop out'], ['groundout', 'Ground out', 'Thrown out'],
    ['GIDP', 'GIDP', 'Ground DP'], ['FC', 'FC', 'Fielder’s choice'], ['ROE', 'ROE', 'Reached on error'],
  ]],
];
const GRID = GROUPS.flatMap(([, buttons]) => buttons);
const CATCHES: [CaughtKind, string][] = [['fly', 'Fly out'], ['line', 'Line out'], ['pop', 'Pop out']];
const OUTISH: readonly Outcome[] = ['airout', 'groundout', 'K', 'GIDP', 'FC'];
const SHORT_WHY: Partial<Record<Outcome, (s: GameState) => string>> = {
  HR: s => fenceGate(s.config, s.view).short,
  FC: () => 'Needs a runner', GIDP: s => (s.view.outs ?? 0) >= 2 ? 'Two out' : 'Needs 1B',
};
export type PickOptions = { umpireOverride?: boolean; caught?: CaughtKind };
/** v0.8.1: HR(F) is never locked by the fence limit. Over the limit, onOverLimit records what the league says happens (an out, or the umpire's ruling). */
export function PlayGrid({ state, disabled, onPick, onOverLimit, extra }: { state: GameState; disabled: boolean; onPick: (o: Outcome, options?: PickOptions) => void; onOverLimit?: () => void; extra?: ReactNode }) {
  const options = availableActions(state), override = availableActions(state, { umpireOverride: true }).find(a => a.value === 'HR')!;
  const runners = Object.values(state.view.bases), groupId = useId(), tap = onOverLimit ? fenceTap(state) : null;
  const [catchVersion, setCatchVersion] = useState<number | null>(null);
  useEffect(() => { setCatchVersion(null); }, [disabled, state.config.id, state.version]);
  const button = ([o, short, long]: PlayButton) => {
    const rules = state.config.league.gameplay;
    if ((o === 'HR' && rules.fence.mode === 'none') || (o === 'ROE' && !rules.roeEnabled)) return null;
    const e = options.find(a => a.value === o)!;
    const over = o === 'HR' && (tap?.kind === 'out' || tap?.kind === 'umpire'), enabled = e.enabled || over;
    const gate = o === 'HR' ? fenceGate(state.config, state.view) : null;
    const note = over ? (tap?.kind === 'out' ? 'Over limit · out' : gate && (gate.status === 'blocked' || gate.status === 'wait') ? 'Over limit · umpire' : gate?.short ?? '') : e.enabled ? long : SHORT_WHY[o]?.(state) ?? 'Unavailable';
    const pick = () => {
      if (over) onOverLimit?.();
      else if (o === 'airout' && !needsConfirmation(state, o)) setCatchVersion(state.version);
      else onPick(o);
    };
    return <button key={o} className={`play ${OUTISH.includes(o) ? 'outish' : 'hit'}${over ? ' over-limit' : ''}`}
      disabled={disabled || !enabled} aria-describedby={`why-${o}`} onClick={pick}>
      <strong>{short}</strong><small id={`why-${o}`} className={e.enabled && !over ? 'sr-only' : undefined}>{note}</small>
    </button>;
  };
  return <div>
    {GROUPS.map(([title, buttons], i) => <div key={title} className="play-group" role="group" aria-labelledby={`${groupId}-${i}`}><p className="play-group-label" id={`${groupId}-${i}`}>{title}</p>
      <div className="play-grid">{buttons.map(button)}</div></div>)}
    {!disabled && catchVersion === state.version && <Dialog sheet title="Caught out" onClose={() => setCatchVersion(null)}>
      <header className="review-header"><div className="review-title"><h2>Caught out</h2>
        <button className="quiet" onClick={() => setCatchVersion(null)}>Cancel</button>
      </div></header>
      <div className="review-content"><div className="catch-choices">
        {CATCHES.map(([caught, label]) => <button key={caught} className="secondary" onClick={() => {
          setCatchVersion(null);
          onPick('airout', { caught });
        }}>{label}</button>)}
      </div></div>
    </Dialog>}
    <details className="more"><summary>More · Why unavailable? · umpire rulings</summary>
      {options.filter(o => !o.enabled && GRID.some(g => g[0] === o.value)).map(o => <p key={o.value} className="muted"><strong>{GRID.find(g => g[0] === o.value)![1]}:</strong> {o.reason}</p>)}
      <div className="button-row">
        {(() => { const e = options.find(a => a.value === 'IFF')!; return <button className="secondary" disabled={disabled || !e.enabled} title={e.reason} onClick={() => onPick('IFF')}>Declared infield fly</button>; })()}
        {(() => { const e = options.find(a => a.value === 'XFR')!; return <button className="secondary" disabled={disabled || !e.enabled} title={e.reason} onClick={() => onPick('XFR')}>Over-limit fence ball / umpire ruling</button>; })()}
        {!options.find(a => a.value === 'HR')!.enabled && override.enabled && <button className="secondary" disabled={disabled} onClick={() => onPick('HR', { umpireOverride: true })}>Umpire-confirmed legal fence HR</button>}
      </div>
      {runners.length > 0 && extra}
      <p className="muted">Not supported: interference, obstruction and appeals. Record the umpire’s ruling in a note.{courtesyAllowed(state.config) ? '' : ' Courtesy runners are not allowed by this game’s league rules.'}</p></details>
  </div>;
}
/** Grid stays visible but gray and inert underneath the large completion panel. */
export function InertGrid({ inert, children }: { inert: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (ref.current) (ref.current as HTMLDivElement & { inert: boolean }).inert = inert; }, [inert]);
  return <div ref={ref} className={inert ? 'inert-grid' : ''} aria-hidden={inert || undefined}>{children}</div>;
}
export function CompletionPanel({ state, disabled, onConfirm, onUndo, onEndGame }: { state: GameState; disabled: boolean; onConfirm: () => void; onUndo: () => void; onEndGame: (reason: 'mercy') => void }) {
  const v = state.view, c = state.config, heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [v.stopReason]);
  const reason = v.stopReason === 'three-outs' ? '3 outs' : v.stopReason === 'run-cap' ? 'run cap reached' : v.stopReason === 'walkoff' ? 'winning run scored' : 'opponent total confirmed';
  const fence = fenceHalf(v, v.inning, v.half), endsGame = v.inning >= v.control.finalInning && (v.half === 'bottom' || (c.side === 'home' ? v.score.us > v.score.opponent : v.score.opponent > v.score.us));
  const mercy = mercyOffer(c, v);
  return <section className="completion" role="region" aria-labelledby="completion-title">
    <h2 id="completion-title" ref={heading} tabIndex={-1}>Half complete — {reason}</h2>
    <div className="facts"><div><span>THIS HALF</span>{v.halfRuns} run{v.halfRuns === 1 ? '' : 's'}</div><div><span>OUTS</span>{v.outs === null ? 'UNTRACKED' : `${v.outs}/3`}</div><div><span>SCORE</span>{v.score.us}–{v.score.opponent}</div>{fence && <div><span>FENCE HR</span>{fence.credited === null ? 'NOT RECORDED' : fence.credited}</div>}</div>
    {mercy && <div className="offer-card"><strong>{mercy}</strong><button className="primary full" disabled={disabled} onClick={() => onEndGame('mercy')}>End Game — mercy</button></div>}
    <button className="primary full big" disabled={disabled} onClick={onConfirm}>Confirm End Half{endsGame ? ' · ends the game' : ''} →</button>
    <button className="secondary full" disabled={disabled} onClick={onUndo}>↶ Undo latest action unit</button>
  </section>;
}
export function DueTurnCard({ state, disabled, run }: { state: GameState; disabled: boolean; run: (a: Action) => Promise<boolean> }) {
  const c = state.config, v = state.view, slot = dueSlot(c, v), name = playerName(c, v.membership[slot.slotId]);
  const treatment = absenceTreatment(c, v, slot.slotId), [note, setNote] = useState('');
  if (allUnavailable(c, v)) return <div className="due-card" role="alert"><strong>Every lineup slot is unavailable.</strong><p>Mark someone available or substitute (Manage lineup), or end the half or game on the umpire’s call.</p></div>;
  const g = c.league.gameplay.absence;
  return <div className="due-card" role="region" aria-label="Absent batter due"><h3>{name} (slot {v.cursor + 1}) is due but unavailable</h3>
    <p>{v.availability[slot.slotId]?.reason ? `Reason: ${v.availability[slot.slotId].reason}. ` : ''}{treatment === 'skip' ? 'Profile: skip — no PA, no AB, no out.' : treatment === 'auto-out' ? `Profile: auto-out (${g.repeat === 'once' ? 'once per slot' : 'each due turn'}); ${g.stat === 'pending' ? 'player PA/AB pending until attribution is confirmed' : 'team-only, player PA 0 / AB 0'}.` : 'Absence policy unresolved: record the umpire’s ruling.'}</p>
    {treatment === 'umpire' && <label>Umpire’s ruling (required)<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="e.g. Umpire: skip this turn" /></label>}
    <div className="button-row">
      {treatment !== 'auto-out' && <button className="primary" disabled={disabled || (treatment === 'umpire' && !note.trim())} onClick={() => void run({ type: 'slotSkip', slotId: slot.slotId, ...(note.trim() ? { note: note.trim() } : {}) })}>Record skip · {name}</button>}
      {treatment !== 'skip' && <button className="danger" disabled={disabled || (treatment === 'umpire' && !note.trim())} onClick={() => void run({ type: 'absentOut', slotId: slot.slotId, ...(note.trim() ? { note: note.trim() } : {}) })}>Confirm absent-slot auto-out (+1 OUT)</button>}
    </div><p className="muted">Or open Manage lineup to mark the slot available or substitute.</p></div>;
}
export function CoedPrompt({ state, disabled, run, onWalk }: { state: GameState; disabled: boolean; run: (a: Action) => Promise<boolean>; onWalk: () => void }) {
  const e = state.view.entitlement; if (!e || e.status !== 'pending') return null;
  const due = state.view.membership[dueSlot(state.config, state.view).slotId] === e.playerId, name = playerName(state.config, e.playerId);
  return <div className="coed-card" role="region" aria-label="Coed walk choice"><strong>Coed walk · {name}: take first base or bat?</strong><p className="muted">The walked man is on second. {due ? `${name} chooses now.` : `${name} chooses when due (absent slots are skipped over).`} Taking first base counts as a walk (BB, no at-bat).</p>
    {due && <div className="button-row coed-buttons"><button className="primary big" disabled={disabled} onClick={onWalk}>{name} takes first base</button><button className="secondary big" disabled={disabled} onClick={() => void run({ type: 'coedChoice', choice: 'bat' })}>{name} bats</button></div>}</div>;
}
const HR_KINDS: [number, string][] = [[1, 'Solo'], [2, '2-run'], [3, '3-run'], [4, 'Grand slam']];
export function OpponentHalf({ state, disabled, run }: { state: GameState; disabled: boolean; run: (a: Action) => Promise<boolean> }) {
  const v = state.view, c = state.config, fenced = c.league.gameplay.fence.mode !== 'none', cap = capFor(c, v), stopped = !!v.stopReason;
  const [runs, setRuns] = useState(0); const [fence, setFence] = useState<'unset' | 'unknown' | number>('unset');
  const [picker, setPicker] = useState(false); const [override, setOverride] = useState(''); const [showOverride, setShowOverride] = useState(false);
  const fresh = v.halfUnits === 0 && v.halfRuns === 0 && !v.quickScoreRecorded;
  const gate = fenceGate(c, v, 'opponent'), headroom = fenceHeadroom(c, v, 'opponent');
  const fenceValid = !fenced || fence === 'unknown' || (typeof fence === 'number' && fence >= 0 && fence <= runs && (headroom === null || fence <= headroom));
  const half = fenceHalf(v, v.inning, v.half);
  // The umpire-override path exists only while the gate is closed (an undo or reconciliation can reopen it).
  const overriding = showOverride && !gate.enabled, margin = opponentWalkoffMargin(c, v);
  const closePicker = () => { setPicker(false); setOverride(''); setShowOverride(false); };
  const hr = (n: number) => void run({ type: 'opponentFence', runs: n, ...(overriding && override.trim() ? { umpireOverride: override.trim() } : {}) }).then(ok => { if (ok) closePicker(); });
  if (v.opponentMode === 'live') return <div className="opponent-score"><div className="section-heading"><span className="badge">LIVE · {c.opponent} batting</span>{fresh && !stopped && <button className="quiet small" disabled={disabled} onClick={() => void run({ type: 'opponentMode', mode: 'quick' })}>Quick Score instead</button>}</div>
    <div className="live-buttons"><button className="primary" disabled={disabled || stopped} onClick={() => void run({ type: 'opponentRun', amount: 1 })}>+1 Run</button><button className="danger" disabled={disabled || stopped} onClick={() => void run({ type: 'opponentOut' })}>+ OUT</button>{fenced && <button className={`secondary${picker ? ' active' : ''}`} aria-expanded={picker} disabled={disabled || stopped} onClick={() => picker ? closePicker() : setPicker(true)}>Fence HR…</button>}</div>
    <div className="run-chips" role="group" aria-label="Add several runs">{[2, 3, 4].map(n => <button key={n} className="secondary small" disabled={disabled || stopped || (cap !== null && v.halfRuns + n > cap) || (margin !== null && n > margin)} onClick={() => void run({ type: 'opponentRun', amount: n })}>+{n} runs</button>)}</div>
    {fenced && picker && !stopped && <section className="hr-picker" aria-label="Opponent fence HR"><p><strong>{c.opponent} fence HR · runs scored on it?</strong> <span className="muted">Fence HRs: {c.opponent} {allowanceCount(c, v, 'opponent') ?? '?'} / us {allowanceCount(c, v, 'us') ?? '?'} · {gate.short}</span></p>
      {gate.enabled || overriding ? <div className="hr-kinds">{HR_KINDS.map(([n, label]) => <button key={n} className="primary" disabled={disabled || (overriding && !override.trim())} onClick={() => hr(n)}>{label}</button>)}</div>
        : <><p className="notice" role="status">{gate.reason}</p><button className="danger full" disabled={disabled} onClick={() => void run({ type: 'opponentOut', reason: 'over-limit-hr' }).then(ok => { if (ok) closePicker(); })}>Over-limit HR → batter OUT</button></>}
      {!gate.enabled && <details open={showOverride} onToggle={e => setShowOverride((e.target as HTMLDetailsElement).open)}><summary>Umpire allowed it anyway</summary><label>Umpire’s decision (required)<input value={override} maxLength={300} onChange={e => setOverride(e.target.value)} placeholder="e.g. Umpire ruled the count was 1–2" /></label></details>}
</section>}
    {fenced && <p className="muted">{c.opponent} fence HRs this half: {half?.credited ?? 0}.</p>}</div>;
  return <div className="opponent-score"><div className="section-heading"><span className="badge">QUICK SCORE</span>{fresh && !stopped && <button className="quiet small" disabled={disabled} onClick={() => void run({ type: 'opponentMode', mode: 'live' })}>Track live instead</button>}</div><h3>{c.opponent}: final runs this half</h3><p>Outs are <strong>UNTRACKED</strong>, never invented. One entry saves the runs{fenced ? ' and fence HRs' : ''}.</p>
    <label>Final runs<input className="big-number" type="number" min={0} max={cap ?? 999} value={runs} disabled={disabled || stopped} onChange={e => setRuns(Math.max(0, Number(e.target.value)))} /></label>
    {fenced && <section aria-label="Opponent fence HR count"><p><strong>Fence HR count this half:</strong> {fence === 'unset' ? 'not recorded yet — choose one' : fence === 'unknown' ? 'NOT RECORDED (unknown — not zero)' : fence}{headroom !== null ? <span className="muted"> · limit allows at most {headroom} more</span> : null}</p>
      <div className="seg"><button type="button" className="secondary" aria-pressed={fence === 0} disabled={disabled || stopped} onClick={() => setFence(0)}>0 (confirmed none)</button>{[1, 2, 3].map(n => <button type="button" key={n} className="secondary" aria-pressed={fence === n} disabled={disabled || stopped || n > runs || (headroom !== null && n > headroom)} onClick={() => setFence(n)}>{n}</button>)}<button type="button" className="secondary" aria-pressed={fence === 'unknown'} disabled={disabled || stopped} onClick={() => setFence('unknown')}>Not recorded</button></div>
      {typeof fence === 'number' && fence > runs && <p className="error">A credited fence HR scores at least the batter: count cannot exceed runs.</p>}
      {typeof fence === 'number' && headroom !== null && fence > headroom && <p className="error">Over the fence-HR limit: an over-limit ball is an out, not a home run.</p>}
</section>}
    <button className="primary full big" disabled={disabled || stopped || !fenceValid || (fenced && fence === 'unset')} onClick={() => void run({ type: 'quickScore', runs, fenceHR: !fenced || fence === 'unknown' || fence === 'unset' ? null : fence }).then(ok => { if (ok) { setRuns(0); setFence('unset'); } })}>Record final half</button></div>;
}
