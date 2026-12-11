// v0.9.3 (SK-11): record a courtesy runner from the Score screen. Separate from Manage lineup: it is not a substitution.
// "Allowed, no limit": a plain list, one tap records it. Limited rules: each name shows whether it is within the league's limit; a choice
// outside it is explained, and recorded only after "Record anyway" (tracked, never blocked). Undo removes it like any other entry.
import { useState } from 'react';
import { courtesyCandidates, courtesyLimited, courtesyRulesOf, courtesyText } from '../domain/courtesy.ts';
import { playerById } from '../domain/lineup.ts';
import type { Action, Base, GameState } from '../domain/types.ts';
import { Dialog } from './Dialog.tsx';

export function CourtesyDialog({ state, disabled, run, onClose }: { state: GameState; disabled: boolean; run: (a: Action) => Promise<boolean>; onClose: () => void }) {
  const c = state.config, v = state.view, rules = courtesyRulesOf(c), limited = courtesyLimited(rules);
  const runners = ([3, 2, 1] as Base[]).flatMap(base => { const runner = v.bases[base]; return runner ? [{ base, runner }] : []; });
  const [runnerId, setRunnerId] = useState(runners.length === 1 ? runners[0].runner.id : '');
  const [pick, setPick] = useState<string | null>(null);
  const chosen = runners.find(r => r.runner.id === runnerId), candidates = chosen ? courtesyCandidates(c, v, chosen.runner.id) : [];
  const person = (id: string | undefined) => { const p = playerById(c, id); return p ? `${p.name}${p.number ? ` #${p.number}` : ''}` : 'Unknown player'; };
  const record = (playerId: string) => void run({ type: 'courtesyRunner', runnerId, playerId }).then(ok => { if (ok) onClose(); });
  return <Dialog title="Courtesy runner" onClose={onClose}>
    <p className="muted">League rule: {courtesyText(rules)}. Not a substitution: the player who reached keeps the batting slot, and the base keeps showing them, marked CR.</p>
    {runners.length > 1 && <div className="seg cr-bases" role="group" aria-label="Run for">{runners.map(({ base, runner }) => <button type="button" key={runner.id} className="secondary" aria-pressed={runnerId === runner.id} onClick={() => { setRunnerId(runner.id); setPick(null); }}>{base}B · {person(runner.playerId)}</button>)}</div>}
    {chosen ? <>
      <p><strong>Running for {person(chosen.runner.playerId)} on {chosen.base}B</strong>{chosen.runner.runBy ? <span className="muted"> · now run by {person(chosen.runner.runBy)}</span> : null}</p>
      {candidates.length === 0 ? <p className="notice">Nobody else in today’s game is free to run (everyone else is on base or batting).</p>
        : <ul className="cr-list" aria-label="Who runs">{candidates.map(x => <li key={x.playerId}>
          <button type="button" className="secondary full cr-pick" disabled={disabled} aria-describedby={limited ? `cr-${x.playerId}` : undefined} onClick={() => x.checks.length ? setPick(x.playerId) : record(x.playerId)}>
            <span>{x.name}{x.number ? ` #${x.number}` : ''}{c.league.gameplay.coed.enabled && x.category ? ` · ${x.category}` : ''}</span>
            <small className="muted">{x.where === 'bench' ? 'Bench' : 'Batting order'}</small>
            {limited && <small id={`cr-${x.playerId}`} className={x.checks.length ? 'cr-check' : 'muted'}>{x.checks.length ? 'Outside the league limit' : 'Within the league limit'}</small>}
          </button>
          {pick === x.playerId && <div className="notice" role="alert"><ul className="summary-list">{x.checks.map(t => <li key={t}>{t}</li>)}</ul>
            <p className="muted">The app only keeps track: it records your choice with this note.</p>
            <div className="button-row"><button type="button" className="primary" disabled={disabled} onClick={() => record(x.playerId)}>Record anyway</button><button type="button" className="secondary" onClick={() => setPick(null)}>Pick someone else</button></div></div>}</li>)}</ul>}
    </> : <p className="muted">Choose the runner first.</p>}
    <p className="muted">If this runner scores, the run counts for the player who reached base; the courtesy runner is tracked as a CR. The batter’s RBI does not change. Undo removes it.</p>
  </Dialog>;
}
