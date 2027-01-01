import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { correctableOpponentHalves, latestActiveEvent, mercyOffer, transition } from '../domain/engine.ts';
import { fencePreview, FIELD_LABELS, RULE_FIELDS, statusOf } from '../domain/profiles.ts';
import { unknownFenceHalves } from '../domain/fence.ts';
import { policyLine } from '../domain/export.ts';
import type { Action, GameEndReason, GameState } from '../domain/types.ts';
import { Dialog } from './Dialog.tsx';
import { Stepper } from './SetupParts.tsx';
import { clock, timerRemainingMs } from './Scoring.tsx';

type Props = {
  state: GameState;
  disabled: boolean;
  readOnly: boolean;
  run: (action: Action) => Promise<boolean>;
  now: number;
  initialEnd?: GameEndReason;
  onClose: () => void;
  onEarly?: () => void;
  onScorer?: () => void;
  onSave: () => void;
  onDiscard: () => void;
  /** D-100 (#69): offered for a device-only game whose name matches a cloud team the account can score for (gameActions). */
  addToTeam?: { teamName: string; onAdd: () => void } | null;
  /** #84 (WP-3b): Discard follows the discard capability (src/sync/permissions.ts), not scoring authority: a Captain who follows a
   *  game may still discard it. `reason` names why it is unavailable. */
  discard: { disabled: boolean; reason: string | null };
  header: ReactNode;
  board: ReactNode;
  navigation: ReactNode;
  error: string;
};

type Panel = 'menu' | 'last' | 'timer' | 'rules' | 'fence' | 'opponent-runs' | 'end';
const icons = {
  last: 'M12 3 22 21H2Z',
  early: 'M10 2h4M12 2v3M19 7l2-2M12 9v5M21 14a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  timer: 'M10 2h4M12 2v3M19 7l2-2M12 9v5l3 2M21 14a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  rules: 'M3 5h1m5 0h12M3 12h1m5 0h12M3 19h1m5 0h12',
  undo: 'M3 10V4m0 6h6M3 10a9 9 0 1 1 2 8',
  scorer: 'M2 21v-2a6 5 0 0 1 12 0v2M12 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M16 3a4 4 0 0 1 0 8m2 3q4 1 4 6',
  end: 'M4 22V4q4-3 9 0t8 0v10q-4 3-8 0t-9 0M4 9q4-3 9 0t8 0M9 3v10m7-8v10',
  next: 'm9 6 6 6-6 6',
  back: 'M21 12H3m7-7-7 7 7 7',
  edit: 'M4 20h4L19 9l-4-4L4 16v4M14 6l4 4',
};
export function ControlIcon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24">
    <path d={icons[name]} />
    {name === 'end' && <path fill="currentColor" stroke="none" d="M4 4q2-1.5 5-1v5q-3-.5-5 1ZM9 8l7 2v5l-7-2ZM16 5q3 1 5-1v5q-2 2-5 1Z" />}
  </svg>;
}

export function GameControls({ state, disabled, readOnly, run, now, initialEnd, onClose, onSave, onDiscard, addToTeam, discard,
  onEarly, onScorer, header, board, navigation, error }: Props) {
  const discardReasonId = useId();
  const c = state.config, v = state.view, g = c.league.gameplay, t = v.control.timer, remaining = timerRemainingMs(t, now);
  const [scope, setScope] = useState<'current' | 'next'>('next'), [open, setOpen] = useState(g.openLastInning), [declReason, setDeclReason] = useState('');
  const [adjust, setAdjust] = useState(5), [adjustReason, setAdjustReason] = useState('');
  const [endReason, setEndReason] = useState<GameEndReason>(initialEnd ?? 'umpire'), [treatment, setTreatment] = useState<'actual' | 'revert' | ''>(g.calledScore === 'unconfirmed' ? '' : g.calledScore), [endNote, setEndNote] = useState('');
  const [recon, setRecon] = useState<Record<string, { count: string; note: string }>>({});
  const [fixes, setFixes] = useState<Record<number, { runs: string; note: string }>>({});
  const halves = correctableOpponentHalves(c, v);
  const mercy = mercyOffer(c, v), unknown = unknownFenceHalves(v), active = v.status === 'active';
  const target = v.inning + (scope === 'next' ? 1 : 0);
  const latest = latestActiveEvent(state);
  const [panel, setPanel] = useState<Panel>(initialEnd ? 'end' : 'menu');
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const timerStatus = remaining === null ? (g.time.minutes === null ? 'Off' : `${g.time.minutes} min`)
    : remaining <= 0 ? 'Time reached' : t.pausedAt ? 'Paused' : clock(remaining);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [panel]);

  return <Dialog screen title="Game controls" onClose={onClose}>
    <div className="controls-scroll" ref={scroll}>
      <div className="app game-controls">
        {header}
        {board}
        <div className="section-heading">
          <h2 ref={heading} tabIndex={-1}>Game controls</h2>
          {readOnly && <span className="badge amber">Read-only</span>}
          <button className="quiet" aria-label="Cancel and close" onClick={onClose}>✕</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {panel === 'menu' ? <>
          <div className="control-stack">
            {active && <button disabled={disabled} onClick={() => setPanel('last')}>
              <ControlIcon name="last" />Call last inning
              {v.control.declared && <span className="badge">Inning {v.control.declared.inning}</span>}
            </button>}
            {active && onEarly && <button disabled={disabled} onClick={onEarly}><ControlIcon name="early" />End half early</button>}
            {active && <button onClick={() => setPanel('timer')}>
              <ControlIcon name="timer" />Timer<span className="badge">{timerStatus}</span><ControlIcon name="next" />
            </button>}
            <button onClick={() => setPanel('rules')}>
              <ControlIcon name="rules" />Rules summary<ControlIcon name="next" />
            </button>
            {unknown.length > 0 && <button onClick={() => setPanel('fence')}>
              <ControlIcon name="end" />Fence counts<span className="badge amber">{unknown.length} unknown</span>
            </button>}
            {halves.length > 0 && <button onClick={() => setPanel('opponent-runs')}><ControlIcon name="edit" />Correct opponent runs<ControlIcon name="next" /></button>}
            {active && <button className="control-undo" disabled={disabled || !latest}
              onClick={() => latest && void run({ type: 'undo', targetId: latest.id }).then(ok => { if (ok) onClose(); })}>
              <ControlIcon name="undo" />Undo last action
            </button>}
            {active && onScorer && <button onClick={onScorer}><ControlIcon name="scorer" />Switch scorer<ControlIcon name="next" /></button>}
            {active && <button className="control-end" disabled={disabled} onClick={() => setPanel('end')}>
              <ControlIcon name="end" />End game{mercy && <span className="badge safe">Mercy offered</span>}
            </button>}
          </div>
          <div className="control-files">
            <button className="quiet small" onClick={onSave}>Save game file</button>
            {addToTeam && <button className="quiet small" onClick={addToTeam.onAdd}>Add this game to {addToTeam.teamName}</button>}
            <button className="quiet small" disabled={discard.disabled} aria-describedby={discard.reason ? discardReasonId : undefined} onClick={onDiscard}>Discard this game</button>
          </div>
          {discard.reason && <p id={discardReasonId} className="muted">{discard.reason}</p>}
        </> : <>
          <button className="quiet small control-back" onClick={() => setPanel('menu')}><ControlIcon name="back" />Back to game controls</button>
          {panel === 'rules' && <section className="rule-field">
            <h3>Rules for this game</h3>
            <p><strong>{c.league.profileName} v{c.league.profileVersion}</strong></p>
            <p>{g.innings} innings · {g.runCap} runs per half{g.openLastInning ? ' · Open final inning' : ''}</p>
            <p>{g.time.minutes === null ? 'Time limit unset' : `${g.time.minutes} min`} · ROE {g.roeEnabled ? 'on' : 'off'}</p>
            <p>{fencePreview(g)}</p>
            <details><summary>Field status</summary><p className="muted">{policyLine(state)}</p><ul className="summary-list">{RULE_FIELDS.map(f => <li key={f}>{FIELD_LABELS[f]}: <span className={`status-chip ${statusOf(c.league.fieldStatus, f)}`}>{statusOf(c.league.fieldStatus, f)}</span>{c.league.valueOrigins[f] === 'override' ? ' · changed for this game' : ''}</li>)}</ul></details>
          </section>}
          {panel === 'last' && active && <section className="rule-field"><header><h3>Umpire called last inning</h3>{v.control.declared && <span className="badge">Declared: inning {v.control.declared.inning}</span>}</header>
            <div className="seg"><button className="secondary" aria-pressed={scope === 'current'} onClick={() => setScope('current')}>Current whole inning ({v.inning})</button><button className="secondary" aria-pressed={scope === 'next'} onClick={() => setScope('next')}>Next whole inning ({v.inning + 1})</button></div>
            <label className="check switch"><span>Open (no run cap; outs, fence limits and mercy still apply)</span><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /></label>
            {scope === 'current' && v.half === 'bottom' && <p className="notice">The top of {v.inning} already finished under its previous cap; it is not changed retroactively. Use LIFO undo if the umpire requires a correction.</p>}
            <label>Reason (optional)<input value={declReason} maxLength={300} onChange={e => setDeclReason(e.target.value)} placeholder="e.g. Umpire: last inning due to light" /></label>
            <button className="primary full" disabled={disabled} onClick={() => void run({ type: 'declareFinal', inning: target, scope, open, ...(declReason.trim() ? { reason: declReason.trim() } : {}) }).then(ok => { if (ok) setDeclReason(''); })}>Record: inning {target} is the last{open ? ' (open)' : ''}</button><p className="muted">Also one tap from the score header: “Call last inning”.</p></section>}
          {panel === 'timer' && active && <section className="rule-field"><header><h3>Timer</h3>{remaining !== null && <span className="badge">{remaining > 0 ? `${clock(remaining)} left` : 'Time reached'}</span>}</header>
            {g.time.minutes === null ? <p className="muted">Time limit unconfigured for this game; no period is guessed.</p> : <>
              <p className="muted">{g.time.minutes} min · when reached: {g.time.expiry === 'finish-inning' ? 'no new inning' : g.time.expiry === 'finish-pa' ? 'finish the PA' : 'umpire hard stop'}. Timer zero asks for the umpire’s decision; it never ends the game by itself.</p>
              <div className="button-row">{!t.startedAt && <button className="primary" disabled={disabled} onClick={() => void run({ type: 'timer', op: 'start' })}>Start timer</button>}{t.startedAt && !t.pausedAt && <button className="secondary" disabled={disabled} onClick={() => void run({ type: 'timer', op: 'pause' })}>Pause</button>}{t.pausedAt && <button className="secondary" disabled={disabled} onClick={() => void run({ type: 'timer', op: 'resume' })}>Resume</button>}</div>
              {t.startedAt && <div className="inline-fields"><label>Adjust minutes<input type="number" min={-120} max={120} value={adjust} onChange={e => setAdjust(Number(e.target.value))} /></label><label>Reason<input value={adjustReason} maxLength={300} onChange={e => setAdjustReason(e.target.value)} /></label><button className="secondary" disabled={disabled || !adjustReason.trim() || !adjust} onClick={() => void run({ type: 'timer', op: 'adjust', minutes: adjust, reason: adjustReason.trim() }).then(ok => { if (ok) setAdjustReason(''); })}>Record adjustment</button></div>}</>}</section>}
          {(panel === 'rules' || panel === 'fence') && g.fence.mode !== 'none' && <section className="rule-field"><header><h3>Fence counts</h3><span className="badge">{unknown.length ? `${unknown.length} unknown` : 'all known'}</span></header>
            {!unknown.length ? <p className="muted">All fence counts are known. Corrections of known counts use LIFO undo.</p> : unknown.map(h => { const k = `${h.side}-${h.inning}-${h.half}`, r = recon[k] ?? { count: '', note: '' };
              return <div key={k} className="pending-card"><strong>{h.side === 'us' ? c.teamName : c.opponent} · {h.half} {h.inning}: count unknown</strong><div className="inline-fields"><label>Count<input type="number" min={0} value={r.count} onChange={e => setRecon({ ...recon, [k]: { ...r, count: e.target.value } })} /></label><label>Source (required)<input value={r.note} maxLength={300} onChange={e => setRecon({ ...recon, [k]: { ...r, note: e.target.value } })} placeholder="e.g. opponent scorer" /></label></div>
                <button className="primary full" disabled={disabled || r.count === '' || !r.note.trim()} onClick={() => void run({ type: 'fenceReconcile', side: h.side, inning: h.inning, half: h.half, count: Number(r.count), note: r.note.trim() })}>Reconcile count</button></div>; })}</section>}
          {panel === 'opponent-runs' && <section className="rule-field"><header><h3>Correct opponent runs</h3></header>
            <p className="muted">Set the right total for a finished {c.opponent} half. The score, the line score and the result update; the original entries stay in the scorebook. Undo last action removes a correction.</p>
            {!halves.length && <p className="muted">No finished {c.opponent} half yet. During their half, use +Run, +Out and Undo last.</p>}
            {halves.map(h => { const r = fixes[h.inning] ?? { runs: String(h.runs), note: '' }, n = Number(r.runs), where = `${h.half === 'top' ? 'Top' : 'Bottom'} ${h.inning}`;
              const typed = r.runs.trim() !== '' && Number.isSafeInteger(n), changed = typed && n !== h.runs;
              // Dry run through the engine: the same checks and score the save would produce, without saving anything.
              const trial = changed ? transition(state, { type: 'opponentRunsCorrection', inning: h.inning, runs: n, note: r.note.trim() || 'preview', eventId: 'opponent-runs-preview', expectedVersion: state.version, at: new Date(now).toISOString() }) : null;
              const score = (x: GameState) => x.view.control.ended?.official ?? x.view.score, result = (x: GameState) => { const t = score(x); return t.us > t.opponent ? 'W' : t.us < t.opponent ? 'L' : 'T'; };
              const fromScore = score(state), toScore = trial?.ok ? score(trial.state) : null, ended = !active;
              return <div key={h.inning} className="pending-card"><strong>{where} · {c.opponent} · recorded {h.runs}</strong>
                <Stepper label={`Correct runs, ${where}`} name={`opponent-runs-${h.inning}`} value={r.runs} min={h.min} max={h.max} less="One run fewer" more="One run more" onChange={x => setFixes({ ...fixes, [h.inning]: { ...r, runs: x } })} />
                  <label>Reason (required)<input value={r.note} maxLength={300} placeholder="e.g. Checked with the umpire's card" onChange={e => setFixes({ ...fixes, [h.inning]: { ...r, note: e.target.value } })} /></label>
                {trial && !trial.ok && <p className="error" role="alert">{trial.error.message}</p>}
                {toScore && trial?.ok && <p className="notice" role="status">Score {c.teamName} {fromScore.us}–{fromScore.opponent} {c.opponent} → {toScore.us}–{toScore.opponent}{ended ? (result(state) === result(trial.state) ? ` · result stays ${result(state)}` : ` · result changes ${result(state)} → ${result(trial.state)}`) : ''}</p>}
                <button className="primary full" disabled={disabled || !trial?.ok || !r.note.trim()} onClick={() => void run({ type: 'opponentRunsCorrection', inning: h.inning, runs: n, note: r.note.trim() }).then(ok => { if (ok) { const { [h.inning]: _, ...rest } = fixes; setFixes(rest); } })}>Save correction</button></div>; })}
          </section>}
          {panel === 'end' && active && <section className="rule-field"><header><h3>End Game</h3>{mercy && <span className="badge safe">Mercy offered</span>}</header>
            <p className="muted">Regulation and called-last-inning games end when you confirm the final half. Use this for time, mercy, an umpire stop or an administrative result. Reversible: Reopen via Undo.</p>
            <div className="seg">{(['time', 'mercy', 'umpire', 'forfeit'] as const).map(r => <button key={r} className="secondary" aria-pressed={endReason === r} disabled={r === 'mercy' && !mercy} onClick={() => setEndReason(r)}>{r === 'mercy' ? 'Mercy' : r === 'time' ? 'Time ruling' : r === 'umpire' ? 'Umpire / injury / other' : 'Forfeit / admin'}</button>)}</div>
            {endReason === 'mercy' && mercy && <p className="info">{mercy}</p>}
            <p><strong>Official score</strong>{g.calledScore === 'unconfirmed' ? ' (league rule unconfirmed — choose explicitly)' : ` (profile: ${g.calledScore})`}</p>
            <div className="seg"><button className="secondary" aria-pressed={treatment === 'actual'} onClick={() => setTreatment('actual')}>Keep actual score {v.score.us}–{v.score.opponent}</button><button className="secondary" aria-pressed={treatment === 'revert'} onClick={() => setTreatment('revert')}>Revert to last completed inning</button></div>
            {treatment === 'revert' && <p className="muted">Official statistics then exclude the reverted partial-inning credits; all observations stay in the raw history.</p>}
            <label>Reason / umpire decision{endReason === 'mercy' ? ' (optional)' : ' (required)'}<input value={endNote} maxLength={300} onChange={e => setEndNote(e.target.value)} /></label>
            {(v.pending.length > 0 || unknown.length > 0) && <p className="notice">Warnings: {v.pending.length ? `${v.pending.length} pending statistical credit(s). ` : ''}{unknown.length ? `${unknown.length} unknown fence count(s).` : ''} The score can still be finalized; statistics stay labeled incomplete.</p>}
            <button className="danger full big" disabled={disabled || !treatment || (endReason !== 'mercy' && !endNote.trim()) || (endReason === 'mercy' && !mercy)} onClick={() => void run({ type: 'endGame', reason: endReason, treatment: treatment as 'actual' | 'revert', ...(endNote.trim() ? { note: endNote.trim() } : {}) }).then(ok => { if (ok) onClose(); })}>End Game</button></section>}
        </>}
      </div>
    </div>
    {navigation}
  </Dialog>;
}
