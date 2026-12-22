import { useEffect, useRef, useState } from 'react';
import { courtesyCandidates, courtesyLimited, courtesyRulesOf, courtesyText } from '../domain/courtesy.ts';
import { isAvailable, playerById } from '../domain/lineup.ts';
import type { Action, Base, GameState } from '../domain/types.ts';
import { Dialog } from './Dialog.tsx';
import { PlayIcon } from './PlayIcon.tsx';

const ruleNames = { none: 'Not allowed', unlimited: 'Unlimited', once: 'Once per player', 'last-out': 'Last out' };

export function CourtesyDialog({ state, disabled, run, onClose }: { state: GameState; disabled: boolean; run: (a: Action) => Promise<boolean>; onClose: () => void }) {
  const c = state.config, v = state.view, rules = courtesyRulesOf(c), limited = courtesyLimited(rules);
  const runners = ([3, 2, 1] as Base[]).flatMap(base => { const runner = v.bases[base]; return runner ? [{ base, runner }] : []; });
  const [runnerId, setRunnerId] = useState(runners.length === 1 ? runners[0].runner.id : '');
  const [pick, setPick] = useState<string | null>(null);
  const chosen = runners.find(r => r.runner.id === runnerId), candidates = chosen ? courtesyCandidates(c, v, chosen.runner.id) : [];
  const person = (id: string | undefined) => { const p = playerById(c, id); return p ? `${p.name}${p.number ? ` #${p.number}` : ''}` : 'Unknown player'; };
  const record = (playerId: string) => void run({ type: 'courtesyRunner', runnerId, playerId }).then(ok => { if (ok) onClose(); });
  const warning = candidates.find(x => x.playerId === pick && x.checks.length);
  const warningTitle = useRef<HTMLHeadingElement>(null);
  const previousPick = useRef<HTMLButtonElement | null>(null);
  const warningId = warning?.playerId;
  useEffect(() => {
    if (warningId) {
      warningTitle.current?.focus({ preventScroll: true });
      warningTitle.current?.parentElement?.scrollIntoView({ block: 'nearest' });
    }
  }, [warningId]);

  return <Dialog sheet title="Courtesy runner" onClose={onClose}>
    <header className="review-header cr-header">
      <div className="review-title"><h2>Courtesy runner</h2>
        <button className="quiet" aria-label="Cancel and close" onClick={onClose}>✕</button>
      </div>
    </header>
    <div className="review-content cr-scroll">
      <div className="cr-runner">
        <PlayIcon />
        <div>
          <strong>Runner being replaced</strong>
          {runners.length > 1 && <div className="seg cr-bases" role="group" aria-label="Run for">
            {runners.map(({ base, runner }) => <button type="button" key={runner.id} className="secondary" aria-pressed={runnerId === runner.id}
              onClick={() => { setRunnerId(runner.id); setPick(null); }}>{base}B · {person(runner.playerId)}</button>)}
          </div>}
          {chosen ? <>
            <div className="cr-current"><strong><span className="sr-only">Running for </span>{person(chosen.runner.playerId)}</strong>
              <span className="badge"><span className="sr-only"> on </span>{chosen.base}B</span>
            </div>
            {chosen.runner.runBy && <span className="muted">Now run by {person(chosen.runner.runBy)}</span>}
          </> : <p className="muted">Choose the runner first.</p>}
        </div>
      </div>
      <details className="cr-rule">
        <summary>Courtesy-runner rule <span className="badge">{ruleNames[rules.policy]}{rules.sameBatterOnce && ' · Same pair once'}</span></summary>
        <p>{courtesyText(rules)}.</p>
        <p>The original player keeps their batting spot and gets credit for the run. The courtesy runner gets a CR. The batter’s RBI stays the same. You can undo this change.</p>
      </details>
      {chosen && (candidates.length === 0
        ? <p className="notice">Nobody else in today’s game is free to run (everyone else is on base or batting).</p>
        : <>
          <h3>Select courtesy runner</h3>
          <ul className="cr-list" aria-label="Who runs">{candidates.map(x => {
            // Status describes the lineup only. Eligibility and warnings come from courtesyCandidates.
            const slot = c.lineup.find(s => v.membership[s.slotId] === x.playerId);
            const status = x.where === 'bench' ? 'Bench' : slot && !isAvailable(v, slot.slotId) ? 'Unavailable' : 'Active';
            const category = c.league.gameplay.coed.enabled && x.category ? ` · ${x.category}` : '';
            return <li key={x.playerId}>
              <button type="button" className="cr-pick" disabled={disabled}
                aria-label={`${person(x.playerId)}${category} · ${status}`}
                aria-describedby={limited ? `cr-${x.playerId}` : undefined}
                aria-expanded={x.checks.length ? warningId === x.playerId : undefined}
                onClick={e => {
                  if (!x.checks.length) return record(x.playerId);
                  previousPick.current = e.currentTarget;
                  setPick(x.playerId);
                }}>
                <span className="team-jersey">{x.number || '–'}</span>
                <span className="cr-name">{x.name}{category}</span>
                <span className={`badge${status === 'Active' ? ' safe' : status === 'Unavailable' ? ' amber' : ''}`}>{status}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="m9 6 6 6-6 6" /></svg>
                {limited && <small id={`cr-${x.playerId}`} className={x.checks.length ? 'cr-check' : 'muted'}>{x.checks.length ? 'Outside the league limit' : 'Within the league limit'}</small>}
              </button>
              {warning?.playerId === x.playerId && <div className="notice" role="alert">
                <h3 ref={warningTitle} tabIndex={-1}>Rule check for {x.name}</h3>
                {warning.checks.map(t => <p key={t}>{t}</p>)}
                <p>Recording this choice saves the warning.</p>
                <button type="button" className="secondary full" onClick={() => { setPick(null); previousPick.current?.focus(); }}>Pick someone else</button>
              </div>}
            </li>;
          })}</ul>
        </>)}
    </div>
    <footer className="review-footer cr-footer">
      {warning && chosen && <strong>{person(warning.playerId)} for {person(chosen.runner.playerId)} · {chosen.base}B</strong>}
      <button type="button" className="secondary" onClick={onClose}>Cancel</button>
      {warning && <button type="button" className="primary" disabled={disabled} onClick={() => record(warning.playerId)}>Record anyway</button>}
    </footer>
  </Dialog>;
}
