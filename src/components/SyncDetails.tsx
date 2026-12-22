// Sync details for troubleshooting (src/sync/diagnostics.ts): a collapsed section at the end of Account & sync. It only reads what
// this device knows, explains per game why it is or is not uploading, and copies a plain-text report to compare two phones.
import { useState } from 'react';
import type { SyncEngine } from '../sync/engine.ts';
import { explainGame, formatDiagnostics } from '../sync/diagnostics.ts';
import type { SyncDiagnostics } from '../sync/diagnostics.ts';

export function SyncDetails({ engine, appVersion }: { engine: SyncEngine | null; appVersion: string }) {
  const [report, setReport] = useState<{ d: SyncDiagnostics; text: string } | null>(null);
  const [note, setNote] = useState('');
  const load = async () => {
    if (!engine) return null;
    try {
      const d = await engine.diagnostics({ app: appVersion, online: typeof navigator === 'undefined' ? null : navigator.onLine });
      const next = { d, text: formatDiagnostics(d) }; setReport(next); return next;
    } catch (e) { setNote(`The sync details could not be read: ${e instanceof Error ? e.message : String(e)}`); return null; }
  };
  const copy = async () => {
    setNote('');
    const r = (await load()) ?? report; if (!r) return;
    try { await navigator.clipboard.writeText(r.text); setNote('Report copied. Paste it into a message to compare it with the other device.'); }
    catch { setNote('This browser did not allow copying. Tap the report below, select all and copy it.'); }
  };
  return <section className="panel" aria-label="Sync details">
    <details onToggle={e => { if ((e.currentTarget as HTMLDetailsElement).open && !report) void load(); }}>
      <summary>Sync details for troubleshooting</summary>
      <p className="muted">What this device knows about each cloud game and why it is or is not uploading. Nothing here changes a game. Copy the report on each device to compare them.</p>
      <div className="button-row">
        <button type="button" className="secondary small" disabled={!engine} onClick={() => { setNote(''); void load(); }}>Refresh details</button>
        <button type="button" className="secondary small" disabled={!engine} onClick={() => void copy()}>Copy report</button>
      </div>
      {note && <p className="info" role="status">{note}</p>}
      {report && <>
        {report.d.games.length === 0 ? <p className="muted">No cloud games on this device.</p>
          : <ul className="summary-list" aria-label="Why games are or are not uploading">{report.d.games.map(g => <li key={g.gameId}>
            <strong>{g.label}</strong>{g.open ? ' · open on this device' : ''}<p className="muted">{explainGame(g, report.d.phase)}</p></li>)}</ul>}
        <label>Full report<textarea readOnly rows={12} value={report.text} onFocus={e => e.target.select()} /></label>
      </>}
    </details>
  </section>;
}
