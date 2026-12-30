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
  const totals = { ...zeroStats(), SO: 0, HR: 0, 'HR(F)': 0, 'HR(I)': 0 };
  const valuesOf = (id: string) => {
    const line = stats[id];
    return { ...line, SO: byId.get(id) ?? 0, HR: line.HR_F + line.HR_I, 'HR(F)': line.HR_F, 'HR(I)': line.HR_I };
  };
  for (const { id } of state.config.roster) {
    const values = valuesOf(id);
    for (const field of STAT_FIELDS) totals[field] += values[field];
    totals.SO += values.SO; totals.HR += values.HR; totals['HR(F)'] += values['HR(F)']; totals['HR(I)'] += values['HR(I)'];
  }
  // #54 (WP-8a): the box score lists the batting order and the players who entered it. A bench player who never appeared is
  // left out. A substitute stays listed (even at zero) and is marked. A courtesy runner is not a substitute and is not listed
  // here: this game box score has no CR column, so a courtesy-only appearance has no line; season lines keep their CR count.
  const players = state.config.roster.filter(({ id }) => state.view.everInLineup.includes(id)).map(({ id, name, number }) => {
    const fields = new Set(pending.filter(p => p.playerId === id).flatMap(p => p.fields));
    return { id, name, number, values: valuesOf(id), fields, substitute: (state.view.activity[id]?.subsIn ?? 0) > 0 };
  });
  const fields = new Set<CreditField>(pending.flatMap(p => p.fields));
  // #87 (WP-8a): home runs are listed by type in the batting summary; PA and BB2 stay in the detailed exports.
  const highlights = (['2B', '3B', 'HR(F)', 'HR(I)', 'TB'] as const).map(field => ({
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
