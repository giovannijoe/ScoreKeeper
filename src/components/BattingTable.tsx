import { useId, useState, type ReactNode } from 'react';
import { formatRate } from '../domain/library.ts';

const gameColumns = ['AB', 'R', 'H', 'RBI', 'BB', 'SO'];
const seasonColumns = ['GP', 'H', 'R', 'RBI', 'OBP', 'OPS'];
export const fullSeasonColumns = (hasCourtesy?: boolean) =>
  ['GP', 'PA', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'BB', 'SO', 'SF', 'GIDP', 'TB', 'BB2', 'HR(F)', 'HR(I)', ...(hasCourtesy ? ['CR'] : []), 'AVG', 'OBP', 'SLG', 'OPS'];
const rateFields = new Set(['AVG', 'OBP', 'SLG', 'OPS']);
type Values = Record<string, number | string | null>;
export type BattingLine = { key: string; name: string; number: string; pending: boolean; values: Values };
type BattingSort = { field: string; ascending: boolean };
const defaultSort = { field: 'OPS', ascending: false };
type TableProps = { rows: BattingLine[]; totals?: Values; season?: boolean; onPlayer?: (key: string) => void };

export function BattingGrid({ rows, columns, totals, season, label, id, rowLabel = 'Player', onPlayer, sort }: TableProps & {
  columns: readonly string[]; label: string; id?: string; rowLabel?: string; sort?: BattingSort;
}) {
  return <div className="table-scroll batting-scroll" id={id} tabIndex={0} role="region" aria-label={label}>
    <table className={season ? 'batting-table season-table' : 'batting-table'}>
      <thead><tr><th scope="col">{rowLabel}</th>{columns.map(field => <th scope="col" key={field}
        aria-sort={sort?.field === field ? (sort.ascending ? 'ascending' : 'descending') : undefined}>{field}</th>)}</tr></thead>
      <tbody>{rows.map(row => {
        const name = <>{row.name}{row.number.trim() && <span className="jersey-text"> #{row.number}</span>}{row.pending && <> …<span className="sr-only"> pending credit</span></>}</>;
        return <tr key={row.key}>
          <th scope="row">{onPlayer ? <button type="button" className="batting-player" onClick={() => onPlayer(row.key)}>{name}</button> : name}</th>
          {columns.map(field => {
            const value = row.values[field];
            return <td key={field}>{rateFields.has(field) && (typeof value === 'number' || value === null) ? formatRate(value) : value}</td>;
          })}
        </tr>;
      })}</tbody>
      {totals && <tfoot><tr><th scope="row">TEAM</th>{columns.map(field => <td key={field}>{totals[field]}</td>)}</tr></tfoot>}
    </table>
  </div>;
}

export function BattingTable({ rows, summary, season = false, hasCourtesy, totals, onPlayer }: TableProps & {
  summary: ReactNode; hasCourtesy?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [sort, setSort] = useState<BattingSort>(defaultSort);
  const id = useId();
  const compact = season ? seasonColumns : gameColumns;
  // #87: PA, BB2 and each home-run type stay available in the expanded game table and the exports.
  const full = season
    ? fullSeasonColumns(hasCourtesy)
    : [...gameColumns, 'PA', 'BB2', '2B', '3B', 'HR', 'HR(F)', 'HR(I)', 'SF', 'GIDP', 'TB'];
  const columns = expanded ? full : compact;
  const activeSort = full.includes(sort.field) ? sort : defaultSort;
  const sortedRows = season ? [...rows].sort((a, b) => {
    const left = a.values[activeSort.field], right = b.values[activeSort.field];
    if (left === right) return 0;
    if (typeof left !== 'number') return 1;
    if (typeof right !== 'number') return -1;
    return activeSort.ascending ? left - right : right - left;
  }) : rows;
  return <>
    <div className="column-controls">
      {summary}
      <button type="button" className="secondary small column-toggle" aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded(!expanded)}>{expanded ? 'Fewer columns' : 'More columns'}
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="m4 7 6 6 6-6" /></svg>
      </button>
    </div>
    {season && <div className="filter-row batting-sort-controls" role="group" aria-label="Batting sort">
      <label>Sort by<select value={activeSort.field} onChange={e => setSort({ field: e.target.value, ascending: false })}>
        {full.map(field => <option key={field}>{field}</option>)}
      </select></label>
      <button type="button" className="secondary" onClick={() => setSort({ ...activeSort, ascending: !activeSort.ascending })}>
        {activeSort.ascending ? 'Low to high' : 'High to low'}
      </button>
    </div>}
    {expanded && <p className="muted column-hint">Scroll across for all columns.</p>}
    <BattingGrid id={id} rows={sortedRows} columns={columns} totals={totals} season={season} onPlayer={onPlayer}
      sort={season ? activeSort : undefined}
      label={season ? 'Season batting totals' : 'Game batting totals'} />
  </>;
}
