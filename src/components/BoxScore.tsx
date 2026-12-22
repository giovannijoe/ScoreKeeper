import { useEffect, useRef, useState } from 'react';
import { boxScore } from '../domain/boxScore.ts';
import { matchup, summarize } from '../domain/library.ts';
import { statPolicyLabel } from '../domain/statLabels.ts';
import type { CreditField, GameState } from '../domain/types.ts';
import { BattingGrid, BattingTable } from './BattingTable.tsx';
import { Dialog } from './Dialog.tsx';

export const RESULT_TEXT = { W: 'Win', L: 'Loss', T: 'Tie', live: 'In progress' } as const;
export const dateText = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); };

/** The active game and saved games use the same official score, without changing the active slot. */
export function BoxScore({ state, onBack }: { state: GameState; onBack?: () => void }) {
  const [help, setHelp] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const fromLibrary = !!onBack;
  useEffect(() => {
    if (fromLibrary) {
      window.scrollTo(0, 0);
      heading.current?.focus({ preventScroll: true });
    }
  }, [fromLibrary]);
  const s = summarize(state);
  const { innings, score, control } = state.view;
  const reverted = control.ended?.treatment === 'revert';
  const order = s.side === 'away' ? ['us', 'opponent'] as const : ['opponent', 'us'] as const;
  return <section className="panel game-batting" aria-label="Box Score">
    <div className="section-heading">
      <h2 ref={heading} tabIndex={-1}>Box Score</h2>
      {onBack && <button className="quiet small" onClick={onBack}>← All games</button>}
      <button className="quiet stats-help" type="button" aria-label="About batting statistics" onClick={() => setHelp(true)}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="9" /><path d="M12 11v5m0-9v.2" />
        </svg>
      </button>
    </div>
    <div className="box-matchup">
      <div className="game-detail-line">
        <span className="muted">{dateText(s.date)}</span>
        <strong>{s.status === 'complete' ? `Final · ${RESULT_TEXT[s.result]}` : `${s.detail} ·`} {s.us}–{s.them}</strong>
      </div>
      <h3>{s.teamName} {matchup(s)}</h3>
      {s.status === 'complete' && s.detail !== 'Final' && <p className="muted">{s.detail}</p>}
      {reverted && <p className="muted">Observed runs before reversion to inning {control.ended?.officialCutoff}.</p>}
      <div className="table-scroll" role="region" aria-label="Score by inning" tabIndex={0}>
        <table className="line-score">
          <thead><tr><th>Team</th>{innings.map((_, i) => <th key={i}>{i + 1}</th>)}<th>R</th></tr></thead>
          <tbody>{order.map(side => <tr key={side}>
            <th scope="row">{side === 'us' ? s.teamName : s.opponent}</th>
            {innings.map((r, i) => <td key={i}>{r[side] ?? ''}</td>)}
            <td><strong>{score[side]}</strong></td>
          </tr>)}</tbody>
        </table>
      </div>
    </div>
    <GameTotals state={state} help={help} closeHelp={() => setHelp(false)} />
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
