import { useId, useState, type ReactNode } from 'react';

// D-20 gives OBP and OPS priority among derived rates. Both views supply their own official values.
const compact = ['PA', 'H', 'R', 'RBI', 'OBP', 'OPS'];
type Line = {
  key: string; name: string; number: string; pending: boolean;
  values: Record<string, number | string>;
};

export function BattingTable({ rows, columns, summary, season = false }: {
  rows: Line[]; columns: readonly string[]; summary: ReactNode; season?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const shown = expanded ? [...compact, ...columns.filter(field => !compact.includes(field))] : compact;
  return <>
    <div className="column-controls">
      {summary}
      <button type="button" className="secondary small column-toggle" aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded(!expanded)}>{expanded ? 'Fewer columns' : 'More columns'}
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2"><path d="m4 7 6 6 6-6" /></svg>
      </button>
    </div>
    {expanded && <p className="muted column-hint">Scroll across for all columns.{season && ' G = games with a plate appearance.'}</p>}
    <div className="table-scroll batting-scroll" id={id} tabIndex={0} role="region" aria-label={season ? 'Season batting totals' : 'Game batting totals'}>
      <table className={season ? 'batting-table season-table' : 'batting-table'}>
        <thead><tr><th scope="col">Player</th>{shown.map(field => <th scope="col" key={field}>{field}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.key}>
          <th scope="row">{row.name}{row.number.trim() && <span className="jersey-text"> #{row.number}</span>}{row.pending && <> …<span className="sr-only"> pending credit</span></>}</th>
          {shown.map(field => <td key={field}>{row.values[field]}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
