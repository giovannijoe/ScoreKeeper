import { createContext, useContext, useEffect, useState } from 'react';
import type { Team } from '../domain/teams.ts';
import type { GameState } from '../domain/types.ts';
import { previewName, rollPreview } from '../domain/rollingLineup.ts';

export const PreviousGame = createContext<((team: Team, date: string) => Promise<GameState | null>) | null>(null);

export function RollPreviousLineup({ team, date, ids, apply }: {
  team: Team; date: string; ids: string[]; apply: (order: string[]) => void;
}) {
  const load = useContext(PreviousGame);
  const [source, setSource] = useState<GameState | null>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setSource(undefined);
    setFailed(false);
    load?.(team, date).then(game => { if (current) setSource(game); },
      () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [load, team, date]);
  const preview = source ? rollPreview(source, ids) : null;
  const order = preview?.order;
  const name = (id: string) => source ? previewName(id, team.players, source) : id;
  const names = (list: readonly string[]) => list.length ? list.map(name).join(', ') : 'none';
  const note = failed ? 'Could not read the previous game on this device.'
    : source === undefined ? 'Checking saved games…'
    : !source ? 'No previous final game on this device.'
    : !preview ? 'No eligible returning batter in this order.'
    : `Source: ${source.config.opponent} on ${source.config.date}.`;
  return <div className="rule-field">
    <button type="button" className="secondary" disabled={!order} onClick={() => order && apply(order)}>Roll Previous Lineup</button>
    <span className="muted" role="status">{note}</span>
    {preview && source && <ul className="muted roll-preview" aria-label="Roll Previous Lineup preview">
      <li>Continues from {name(preview.order[0])}.</li>
      <li>Carried: {names(preview.carried)}.</li>
      <li>Dropped: {names(preview.dropped)}.</li>
      <li>Added: {names(preview.added)}.</li>
    </ul>}
  </div>;
}
