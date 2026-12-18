// B-212 (v1.0.0 clutch hitting analytics): Season players panel, Clutch category. Presentation only: every value comes from
// src/domain/clutch.ts (Requirement 9.9); this component computes no statistic.
import { useMemo } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { clutchView, DEFAULT_DIRECTION, formatPercent, OPP_3B_OPTIONS, RISP_AB_OPTIONS } from '../domain/clutch.ts';
import type { ClutchCell, ClutchColumn, ClutchSort, ClutchThresholds } from '../domain/clutch.ts';
import { formatRate } from '../domain/library.ts';
import type { SeasonView } from '../domain/library.ts';

const COLUMNS: ReadonlyArray<[ClutchColumn, string]> = [
  ['player', 'Player'], ['rispAB', 'RISP AB'], ['avg', 'AVG/RISP'], ['ops', 'OPS/RISP'], ['opp3B', '3B OPP'], ['sr3b', 'SR3B'], ['sr3bPct', 'SR3B%'],
];
const optionLabel = (n: number) => (n === 0 ? 'Any' : String(n));

function Cell({ cell, format }: { cell: ClutchCell; format: (v: number) => string }) {
  if ('value' in cell) return <>{format(cell.value)}</>;
  return <><span aria-hidden="true">–</span><span className="sr-only">{cell.missing === 'below-minimum' ? 'below minimum' : 'not available'}</span></>;
}

/** The minimums and sort are held by the Season view (Requirement 11.8), so switching to Batting and back keeps them. */
export function ClutchTable({ view, thresholds, setThresholds, sort, setSort }: {
  view: SeasonView; thresholds: ClutchThresholds; setThresholds: Dispatch<SetStateAction<ClutchThresholds>>; sort: ClutchSort; setSort: Dispatch<SetStateAction<ClutchSort>>;
}) {
  const clutch = useMemo(() => clutchView(view, thresholds, sort), [view, thresholds, sort]);
  const activate = (column: ClutchColumn) => setSort(s => s.column === column
    ? { column, direction: s.direction === 'asc' ? 'desc' : 'asc' }
    : { column, direction: DEFAULT_DIRECTION[column] });
  const total = clutch.filteredPlayers;
  return <>
    <div className="filter-row">
      <label>Min RISP AB<select value={thresholds.minRispAB} onChange={e => setThresholds(t => ({ ...t, minRispAB: Number(e.target.value) }))}>
        {RISP_AB_OPTIONS.map(n => <option key={n} value={n}>{optionLabel(n)}</option>)}</select></label>
      <label>Min 3B OPP<select value={thresholds.min3BOpp} onChange={e => setThresholds(t => ({ ...t, min3BOpp: Number(e.target.value) }))}>
        {OPP_3B_OPTIONS.map(n => <option key={n} value={n}>{optionLabel(n)}</option>)}</select></label>
    </div>
    <p className="muted">{clutch.rows.length} of {total} player{total === 1 ? '' : 's'} · – = no qualifying opportunity or below the minimum</p>
    {clutch.rows.length === 0
      ? <p className="muted">No player has a qualifying opportunity for these filters.</p>
      : <div className="table-scroll batting-scroll" tabIndex={0} role="region" aria-label="Clutch results"><table className="season-table clutch-table">
        <caption className="sr-only">Clutch hitting, sorted by {COLUMNS.find(([c]) => c === sort.column)![1]}, {sort.direction === 'asc' ? 'ascending' : 'descending'}</caption>
        <thead><tr>{COLUMNS.map(([column, label]) => <th key={column} scope="col" aria-sort={sort.column === column ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
          <button type="button" className="sort-header" onClick={() => activate(column)}>{label}</button></th>)}</tr></thead>
        <tbody>{clutch.rows.map(r => <tr key={r.key}>
          <th scope="row">{r.name} {r.number.trim() && <span className="jersey-text">#{r.number}</span>}{r.pending ? ' …' : ''}</th>
          <td>{r.rispAB}</td><td><Cell cell={r.avg} format={formatRate} /></td><td><Cell cell={r.ops} format={formatRate} /></td>
          <td>{r.opp3B}</td><td>{r.sr3b}</td><td><Cell cell={r.sr3bPct} format={formatPercent} /></td></tr>)}</tbody>
      </table></div>}
    <details className="clutch-help"><summary>About clutch stats</summary><dl>
      <dt>RISP</dt><dd>Runners in scoring position: a plate appearance with a runner on second or third base before it.</dd>
      <dt>AVG/RISP</dt><dd>Batting average (hits divided by at-bats) in plate appearances with runners in scoring position.</dd>
      <dt>OPS/RISP</dt><dd>On-base plus slugging in plate appearances with runners in scoring position.</dd>
      <dt>3B OPP</dt><dd>A play with a runner on third base and no one or one out before it.</dd>
      <dt>SR3B</dt><dd>A 3B OPP where the runner on third did not score on the play, the batter had no hit, and the batter was out or reached on a fielder’s choice or error.</dd>
      <dt>SR3B%</dt><dd>SR3B divided by 3B OPP, as a percentage.</dd>
      <dt>Dash (–)</dt><dd>A dash means the player had no qualifying opportunity or is below the chosen minimum.</dd>
      <dt>Better</dt><dd>Higher AVG/RISP and OPS/RISP are better; lower SR3B and SR3B% are better.</dd>
    </dl></details>
  </>;
}
