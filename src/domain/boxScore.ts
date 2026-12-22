// Display projections only. Strikeouts come from replay, so undo and official cutoffs
// work without adding a counter to stored games, PlayerStats or the CSV schema.
import { includedRecords } from './clutch.ts';
import { zeroStats } from './engine.ts';
import { officialProjection, STAT_FIELDS } from './export.ts';
import { pendingFor, seasonPlayer, type SeasonView } from './library.ts';
import type { CreditField, GameState } from './types.ts';

function strikeouts(state: GameState) {
  const counts = new Map<string, number>();
  for (const record of includedRecords(state)) {
    if (record.kind === 'play' && record.outcome === 'K') {
      counts.set(record.batterId, (counts.get(record.batterId) ?? 0) + 1);
    }
  }
  return counts;
}

export function seasonBatting(view: SeasonView) {
  const counts = new Map<string, number>();
  for (const game of view.games) {
    const byId = strikeouts(game.state);
    for (const player of game.state.config.roster) {
      const count = byId.get(player.id);
      if (!count) continue;
      const { key } = seasonPlayer(game, player);
      counts.set(key, (counts.get(key) ?? 0) + count);
    }
  }
  return view.players.map(line => ({ ...line, SO: counts.get(line.key) ?? 0 }));
}

export function boxScore(state: GameState) {
  const { stats, label } = officialProjection(state);
  const pending = pendingFor(state);
  const byId = strikeouts(state);
  const totals = { ...zeroStats(), SO: 0, HR: 0 };
  const players = state.config.roster.map(({ id, name, number }) => {
    const line = stats[id];
    const values = { ...line, SO: byId.get(id) ?? 0, HR: line.HR_F + line.HR_I };
    for (const field of STAT_FIELDS) totals[field] += line[field];
    totals.SO += values.SO;
    totals.HR += values.HR;
    const fields = new Set(pending.filter(p => p.playerId === id).flatMap(p => p.fields));
    return { id, name, number, values, fields };
  });
  const fields = new Set<CreditField>(pending.flatMap(p => p.fields));
  const highlights = (['2B', '3B', 'HR', 'TB'] as const).map(field => ({
    field,
    entries: players.filter(p => p.values[field] > 0 || (field === 'TB' && p.fields.has('TB')))
      .sort((a, b) => b.values[field] - a.values[field])
      .map(p => ({
        id: p.id, name: p.name, number: players.some(other => other.id !== p.id && other.name === p.name) ? p.number : '',
        count: p.values[field], pending: field === 'TB' && p.fields.has('TB'),
      })),
  })).filter(group => group.entries.length > 0);
  return { players, totals, fields, highlights, label, pendingCount: pending.length };
}
