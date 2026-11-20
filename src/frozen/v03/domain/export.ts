import { isLegacy, rates, replay } from './engine.ts';
import type { GameState, PlayerStats, ReplayResult } from './types.ts';

export function csvCell(value: string | number): string {
  const text = String(value);
  const safe = /^[\s]*[=+\-@]/u.test(text) || /^[\t\r\n]/u.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
export function statsCsv(state: GameState): string {
  const header = ['Player', 'Number', 'PA', 'AB', 'H', 'BB', 'TB', 'R', 'RBI', 'AVG', 'OBP', 'SLG', 'OPS'];
  const total: PlayerStats = { PA: 0, AB: 0, H: 0, BB: 0, TB: 0, R: 0, RBI: 0 };
  const row = (name: string, number: string, s: PlayerStats): (string | number)[] => {
    const r = rates(s);
    return [name, number, s.PA, s.AB, s.H, s.BB, s.TB, s.R, s.RBI, ...(!isLegacy(state) ? [s.SF ?? 0, s.GIDP ?? 0] : []), r.AVG.toFixed(3), r.OBP.toFixed(3), r.SLG.toFixed(3), r.OPS.toFixed(3)];
  };
  if (!isLegacy(state)) { header.splice(9, 0, 'SF', 'GIDP'); total.SF = 0; total.GIDP = 0; }
  const rows = state.config.roster.map(player => {
    const s = state.view.stats[player.id];
    for (const key of Object.keys(total) as (keyof PlayerStats)[]) total[key] = (total[key] ?? 0) + (s[key] ?? 0);
    return row(player.name, player.number, s);
  });
  rows.push(row('TEAM TOTAL', '', total));
  return '\uFEFF' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export function inningsCsv(state: GameState): string {
  const rows: (string | number)[][] = [['Inning', state.config.teamName, state.config.opponent, 'Our half ended', 'Opponent half ended']];
  state.view.innings.forEach((r, index) => rows.push([index + 1, r.us ?? '', r.opponent ?? '', String(r.usEnded), String(r.opponentEnded)]));
  rows.push(['TOTAL', state.view.score.us, state.view.score.opponent, '', '']);
  return '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export function backupJson(state: GameState): string {
  return JSON.stringify({ schemaVersion: isLegacy(state) ? 1 : 2, config: state.config, events: state.events }, null, 2);
}
export function importBackup(text: string): ReplayResult {
  try {
    if (text.length > 20_000_000) throw new Error('Backup exceeds the 20 MB safety limit.');
    const data = JSON.parse(text);
    if (!data || ![1, 2].includes(data.schemaVersion) || !Array.isArray(data.events) || data.events.length > 10_000) throw new Error('Unsupported backup format or event count.');
    const policy = data.config?.policy?.sacrifices;
    if ((data.schemaVersion === 1 && policy !== 'ordinary-at-bat') || (data.schemaVersion === 2 && policy !== 'official-v2')) throw new Error('Backup schema and scoring policy do not match. Original game retained.');
    return replay(data.config, data.events);
  } catch (error) { return { ok: false, error: { code: 'REPLAY_INVALID', message: error instanceof Error ? error.message : 'Invalid backup.' } }; }
}
