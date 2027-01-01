import { useEffect, useRef } from 'react';
import { isOurHalf, mercyOffer } from '../domain/engine.ts';
import { fenceHalf } from '../domain/fence.ts';
import type { GameState } from '../domain/types.ts';
import { NavIcon } from './BottomNav.tsx';
import { Dialog } from './Dialog.tsx';
import { ControlIcon } from './GameControls.tsx';

export function halfName({ view }: Pick<GameState, 'view'>) {
  return `${view.half === 'top' ? 'Top' : 'Bottom'} ${view.inning}`;
}

// Preview only. The endHalf event still owns both advancement and finalization.
function nextHalf({ config: c, view: v }: GameState) {
  const homeAhead = c.side === 'home' ? v.score.us > v.score.opponent : v.score.opponent > v.score.us;
  if (v.inning >= v.control.finalInning && (v.half === 'bottom' || homeAhead)) return null;
  const half = v.half === 'top' ? `Bottom ${v.inning}` : `Top ${v.inning + 1}`;
  return `${half} · ${isOurHalf(c, v) ? c.opponent : c.teamName}`;
}

type EndingProps = { state: GameState; disabled: boolean; onUndo: () => void; onBook: () => void };

export function CompletionPanel({ state, disabled, onConfirm, onUndo, onEndGame, onBook }: EndingProps & {
  onConfirm: () => void; onEndGame: (reason: 'mercy' | 'umpire') => void;
}) {
  const v = state.view, heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [v.stopReason]);
  const reason = v.stopReason === 'three-outs' ? '3 outs' : v.stopReason === 'run-cap' ? 'run cap reached' : v.stopReason === 'walkoff' ? 'winning run scored' : 'opponent total confirmed';
  const fence = fenceHalf(v, v.inning, v.half), next = nextHalf(state), mercy = mercyOffer(state.config, v);
  return <section className="ending completion" aria-labelledby="completion-title">
    <div>
      <h2 id="completion-title" ref={heading} tabIndex={-1}>Half complete — {reason}</h2>
      <p>{halfName(state)}{fence && ` · Fence HR ${fence.credited ?? 'not recorded'}`}</p>
    </div>
    {mercy && <div className="offer-card"><strong>{mercy}</strong><button className="primary full" disabled={disabled} onClick={() => onEndGame('mercy')}>End Game — mercy</button></div>}
    <button className="primary advance" aria-label={next ? undefined : 'Confirm End Half · ends the game'} disabled={disabled} onClick={onConfirm}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M5 2v20l15-10Z" /></svg>
      <span>Confirm End Half<small>{next ? `Next: ${next}` : 'Ends the game'}</small></span>
    </button>
    <div className="control-stack">
      {next && !mercy && <button disabled={disabled} onClick={() => onEndGame('umpire')}><ControlIcon name="end" />End game…</button>}
      <button onClick={onBook}><NavIcon name="book" />Review scorebook</button>
      <button disabled={disabled} aria-label="↶ Undo latest action unit" onClick={onUndo}><ControlIcon name="undo" />Undo latest action</button>
    </div>
  </section>;
}

export function FinalPanel({ state, disabled, onUndo, onBook, onGames, onBox, onMore }: EndingProps & {
  onGames: () => void; onBox: () => void; onMore: () => void;
}) {
  const { completionReason, control: { ended }, score } = state.view;
  return <section className="ending" aria-label="Game complete">
    <div>
      <h2>{completionReason}</h2>
      {ended && <p>Official score {ended.official.us}–{ended.official.opponent}{ended.treatment === 'revert' ? ` (reverted to inning ${ended.officialCutoff}; observed ${score.us}–${score.opponent})` : ''}.</p>}
    </div>
    <button className="primary advance" onClick={onBox}><NavIcon name="box-score" />View box score</button>
    <div className="control-stack">
      <button onClick={onBook}><NavIcon name="book" />Review scorebook</button>
      <button onClick={onGames}><ControlIcon name="back" />Return to games</button>
      <button onClick={onMore}><NavIcon name="more" />Export or start a new game →</button>
      <button disabled={disabled} onClick={onUndo}><ControlIcon name="undo" />Reopen / undo latest</button>
    </div>
  </section>;
}

export function EarlyEndSheet({ state, note, onNote, disabled, onClose, onConfirm }: {
  state: GameState; note: string; onNote: (value: string) => void; disabled: boolean; onClose: () => void; onConfirm: () => void;
}) {
  const { halfRuns, outs } = state.view, next = nextHalf(state);
  return <Dialog title="End half early" sheet onClose={onClose}>
    <header className="review-header">
      <div className="review-title"><h2>End half early</h2>
        <button className="quiet" aria-label="Cancel and close" onClick={onClose}>✕</button>
      </div>
    </header>
    <div className="review-content">
      <p><strong>{halfName(state)} · {halfRuns} run{halfRuns !== 1 && 's'} · {outs === null ? 'outs untracked' : `${outs} out${outs === 1 ? '' : 's'}`}.</strong> Ending before three outs or the cap needs a reason.</p>
      <label>Why is this half ending early?<textarea value={note} maxLength={300} placeholder="e.g. Umpire called time" onChange={e => onNote(e.target.value)} /></label>
    </div>
    <footer className="review-footer">
      <div className="review-result">{next ? `Next: ${next}` : 'Confirming ends the game'}</div>
      <div className="review-actions early-actions">
        <button className="secondary" onClick={onClose}>Keep half open</button>
        <button className="primary" disabled={disabled || !note.trim()} onClick={onConfirm}>Confirm end</button>
      </div>
    </footer>
  </Dialog>;
}
