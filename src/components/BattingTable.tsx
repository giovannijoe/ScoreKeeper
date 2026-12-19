import { useId, useState, type ReactNode } from 'react';

const gameColumns = ['AB', 'R', 'H', 'RBI', 'BB', 'SO'];
const seasonColumns = ['GP', 'H', 'R', 'RBI', 'OBP', 'OPS'];
type Values = Record<string, number | string>;
type Line = { key: string; name: string; number: string; pending: boolean; values: Values };
type TableProps = { rows: Line[]; totals?: Values; season?: boolean };

export function BattingGrid({ rows, columns, totals, season, label, id }: TableProps & {
  columns: readonly string[]; label: string; id?: string;
}) {
  return <div className="table-scroll batting-scroll" id={id} tabIndex={0} role="region" aria-label={label}>
    <table className={season ? 'batting-table season-table' : 'batting-table'}>
      <thead><tr><th scope="col">Player</th>{columns.map(field => <th scope="col" key={field}>{field}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.key}>
        <th scope="row">{row.name}{row.number.trim() && <span className="jersey-text"> #{row.number}</span>}{row.pending && <> …<span className="sr-only"> pending credit</span></>}</th>
        {columns.map(field => <td key={field}>{row.values[field]}</td>)}
      </tr>)}</tbody>
      {totals && <tfoot><tr><th scope="row">TEAM</th>{columns.map(field => <td key={field}>{totals[field]}</td>)}</tr></tfoot>}
    </table>
  </div>;
}

export function BattingTable({ rows, summary, season = false, hasCourtesy, totals }: TableProps & {
  summary: ReactNode; hasCourtesy?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const compact = season ? seasonColumns : gameColumns;
  const full = season
    ? ['GP', 'PA', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'BB', 'SO', 'SF', 'GIDP', 'TB', 'BB2', 'HR(F)', 'HR(I)', ...(hasCourtesy ? ['CR'] : []), 'AVG', 'OBP', 'SLG', 'OPS']
    : [...gameColumns, '2B', '3B', 'HR', 'SF', 'GIDP', 'TB'];
  return <>
    <div className="column-controls">
      {summary}
      <button type="button" className="secondary small column-toggle" aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded(!expanded)}>{expanded ? 'Fewer columns' : 'More columns'}
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="m4 7 6 6 6-6" /></svg>
      </button>
    </div>
    {expanded && <p className="muted column-hint">Scroll across for all columns.</p>}
    <BattingGrid id={id} rows={rows} columns={expanded ? full : compact} totals={totals} season={season}
      label={season ? 'Season batting totals' : 'Game batting totals'} />
  </>;
}
