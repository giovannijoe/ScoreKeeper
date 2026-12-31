import { pendingFieldsFor, rates, replay, undoneIds, zeroStats } from './engine.ts';
import type { CreditField, GameState, PlayerStats, ReplayResult } from './types.ts';
import { courtesyAllowed, courtesyText } from './courtesy.ts';
import { statPolicyLabel } from './statLabels.ts';

export const EXPORT_VERSION = 'diamond-ledger-v0.5-export-1';
export function csvCell(value: string | number): string {
  const text = String(value);
  const safe = /^[\s]*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
const csv = (rows: (string | number)[][]) => '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const fmt = (n: number | null) => n === null ? '' : n.toFixed(3);
/** v0.5 stats sheet order: doubles and triples added; LDP removed (a caught ball plus a runner out is not a batting statistic). */
export const STAT_FIELDS = ['PA', 'AB', 'R', 'H', '2B', '3B', 'HR_F', 'HR_I', 'RBI', 'BB', 'BB2', 'SF', 'GIDP', 'TB'] as const;
export const STAT_LABELS: Record<(typeof STAT_FIELDS)[number], string> = { PA: 'PA', AB: 'AB', R: 'R', H: 'H', '2B': '2B', '3B': '3B', HR_F: 'HR(F)', HR_I: 'HR(I)', RBI: 'RBI', BB: 'BB', BB2: 'BB2', SF: 'SF', GIDP: 'GIDP', TB: 'TB' };
const CREDIT: readonly CreditField[] = ['PA', 'AB', 'H', 'TB', 'RBI'];
export function policyLine(state: GameState): string {
  const l = state.config.league, s = state.config.stat;
  return `${l.profileName} v${l.profileVersion} · rules ${l.hash} · stat policy ${statPolicyLabel(s.label).toUpperCase()}${s.extraErrorRbi ? ' (extra throw/error RBI eligible)' : ''} ${s.hash}`;
}
export function officialProjection(state: GameState): { stats: Readonly<Record<string, PlayerStats>>; label: string } {
  const ended = state.view.control.ended;
  if (ended?.treatment === 'revert' && state.view.officialStats) return { stats: state.view.officialStats, label: `official projection: reverted to completed inning ${ended.officialCutoff}` };
  return { stats: state.view.stats, label: 'all active events' };
}
export type CsvResult = { ok: true; csv: string } | { ok: false; reason: string };
/** Strict CSV is blocked while required credit is pending; provisional CSV is labeled INCOMPLETE with blank unresolved cells. */
export function statsCsv(state: GameState, mode: 'strict' | 'provisional' = 'strict'): CsvResult {
  const { stats, label } = officialProjection(state);
  const reverted = state.view.control.ended?.treatment === 'revert';
  const pending = reverted ? state.view.pending.filter(p => p.inning <= state.view.control.ended!.officialCutoff) : state.view.pending;
  if (mode === 'strict' && pending.length) return { ok: false, reason: `Strict statistics are blocked: ${pending.length} pending credit entr${pending.length === 1 ? 'y' : 'ies'} (${pending.map(p => `${state.config.roster.find(r => r.id === p.playerId)?.name ?? p.playerId}: ${p.fields.join('/')} — ${p.reason}`).join('; ')}). Resolve them in the Scorebook or export the provisional CSV.` };
  const header = ['Player', 'Number', ...STAT_FIELDS.map(f => STAT_LABELS[f]), 'HR_total', 'OBP', 'OPS', 'SLG', 'AVG', 'Status', 'Pending entries', 'Pending detail'];
  if (mode === 'provisional') header.push(...CREDIT.map(f => `${f}_known_subtotal`));
  const total: PlayerStats = zeroStats(); const totalPending = new Set<CreditField>(); let totalPendingCount = 0;
  const rows: (string | number)[][] = [];
  for (const player of state.config.roster) {
    const s = stats[player.id], mine = pending.filter(p => p.playerId === player.id), fields = new Set(mine.flatMap(p => p.fields));
    const r = rates(s, fields);
    for (const key of STAT_FIELDS) total[key] += s[key];
    fields.forEach(f => totalPending.add(f)); totalPendingCount += mine.length;
    const cell = (f: (typeof STAT_FIELDS)[number]) => fields.has(f as CreditField) ? '' : s[f];
    rows.push([player.name, player.number, ...STAT_FIELDS.map(cell), fields.size ? '' : s.HR_F + s.HR_I, fmt(r.OBP), fmt(r.OPS), fmt(r.SLG), fmt(r.AVG),
      fields.size ? `PENDING ${[...fields].join('/')}` : 'complete', mine.length, mine.map(p => `${p.fields.join('/')} from unit ${p.unitId}: ${p.reason}`).join(' | '),
      ...(mode === 'provisional' ? CREDIT.map(f => s[f]) : [])]);
  }
  const tr = rates(total, totalPending);
  rows.push(['TEAM TOTAL', '', ...STAT_FIELDS.map(f => totalPending.has(f as CreditField) ? '' : total[f]), totalPending.size ? '' : total.HR_F + total.HR_I, fmt(tr.OBP), fmt(tr.OPS), fmt(tr.SLG), fmt(tr.AVG),
    totalPending.size ? `KNOWN SUBTOTAL + ${totalPendingCount} PENDING` : 'complete', totalPendingCount, '', ...(mode === 'provisional' ? CREDIT.map(f => total[f]) : [])]);
  const title = [mode === 'provisional' ? 'PROVISIONAL — INCOMPLETE STATISTICS' : 'STRICT STATISTICS', `${state.config.teamName} vs ${state.config.opponent} ${state.config.date}`, policyLine(state), label, EXPORT_VERSION];
  return { ok: true, csv: csv([title, header, ...rows]) };
}
export function activityCsv(state: GameState): string {
  // v0.9.3 (SK-11): a game whose rules allow courtesy runners gains one column (times run as a courtesy runner); every other game's file is unchanged.
  const cr = courtesyAllowed(state.config), uses = state.view.courtesy ?? [], blank = cr ? [''] : [];
  const rows: (string | number)[][] = [[`ACTIVITY · ${policyLine(state)}`, '', '', '', '', '', '', '', ...blank], ['Player', 'Number', 'BB2 (two-base coed walks; also counted once in BB)', 'Coed walks taken by choice (counted as BB, 0 AB)', 'Absent skips (no PA/AB/out)', 'Absent auto-outs', 'Pending auto-out attribution', 'Subbed in', ...(cr ? ['Courtesy runner (CR) times'] : [])]];
  for (const p of state.config.roster) {
    const a = state.view.activity[p.id];
    rows.push([p.name, p.number, a.BB2, a.electedBB, a.skips, a.autoOuts, state.view.pending.filter(x => x.playerId === p.id && x.fields.includes('PA')).length, a.subsIn, ...(cr ? [uses.filter(u => u.byPlayerId === p.id).length] : [])]);
  }
  const g = state.config.league.gameplay;
  rows.push(['Absent-slot policy', '', `${g.absence.policy} · ${g.absence.repeat} · stat ${g.absence.stat === 'pending' ? 'attribution pending until confirmed' : 'team-only (player PA 0 / AB 0)'}`, '', '', '', '', '', ...blank]);
  if (cr) rows.push(['Courtesy runners', '', courtesyText(g.courtesy), '', '', '', '', '', '']);
  return csv(rows);
}
export function playByPlayCsv(state: GameState): string {
  const undone = undoneIds(state);
  const rows: (string | number)[][] = [['Seq', 'Unit', 'Inning', 'Half', 'Team', 'Status', 'Narrative', 'Detail', 'Outs after', 'Runs this half', 'Score after (us-them)', 'Credited runs', 'RBI', 'Labels']];
  let seq = 0;
  for (const event of state.events) {
    if (event.action.type === 'undo') { rows.push([++seq, event.id, '', '', '', 'UNDO', `Undo of unit ${event.action.targetId}`, '', '', '', '', '', '', '']); continue; }
    const u = state.units[event.id]; if (!u) continue;
    rows.push([++seq, u.id, u.inning, u.half, u.side === 'us' ? state.config.teamName : state.config.opponent, undone.has(u.id) ? 'UNDONE' : 'active', u.text, u.detail,
      u.outsAfter === null ? 'untracked' : u.outsAfter, u.halfRunsAfter, `${u.scoreAfter.us}-${u.scoreAfter.opponent}`, u.credited, u.rbi, u.labels.join('; ')]);
  }
  return csv(rows);
}
export function inningsCsv(state: GameState): string {
  const rows: (string | number)[][] = [['Inning', state.config.teamName, state.config.opponent, 'Our half ended', 'Opponent half ended', 'Our fence HR', 'Opponent fence HR']];
  state.view.innings.forEach((r, index) => {
    const f = (side: 'us' | 'opponent') => { const e = state.view.fence.find(x => x.inning === index + 1 && x.side === side); return !e ? '' : e.credited === null ? 'unknown' : e.credited; };
    rows.push([index + 1, r.us ?? '', r.opponent ?? '', String(r.usEnded), String(r.opponentEnded), f('us'), f('opponent')]);
  });
  rows.push(['TOTAL (observed)', state.view.score.us, state.view.score.opponent, '', '', '', '']);
  const ended = state.view.control.ended;
  if (ended) rows.push([`OFFICIAL (${ended.treatment === 'revert' ? `reverted to inning ${ended.officialCutoff}` : 'actual'}) · ${ended.reason}`, ended.official.us, ended.official.opponent, '', '', '', '']);
  return csv(rows);
}
/** Raw append-only backup: schema, resolved snapshots, original events (including undone originals and undo records). */
/** D-92: one file name for a game's file, wherever it is saved. */
export const gameFileName = (state: Pick<GameState, 'config'>): string => {
  const opponent = state.config.opponent.replace(/[^A-Za-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'game';
  return `diamond-ledger-${state.config.date}-${opponent}.json`;
};

export function backupJson(state: GameState): string {
  return JSON.stringify({ schemaVersion: 4, engine: 'diamond-v4', exportVersion: EXPORT_VERSION, config: state.config, events: state.events }, null, 2);
}
export function importBackup(text: string): ReplayResult {
  try {
    if (text.length > 20_000_000) throw new Error('Backup exceeds the 20 MB safety limit.');
    const data = JSON.parse(text);
    if (!data || data.schemaVersion !== 4 || data.engine !== 'diamond-v4' || !Array.isArray(data.events) || data.events.length > 10_000) throw new Error('Unsupported backup format, schema or event count.');
    return replay(data.config, data.events);
  } catch (error) { return { ok: false, error: { code: 'REPLAY_INVALID', message: error instanceof Error ? error.message : 'Invalid backup.' } }; }
}
