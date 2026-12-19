import { createContext, useContext, useEffect, useState } from 'react';
import type { Team } from '../domain/teams.ts';
import type { GameState } from '../domain/types.ts';
import { rollPreviousLineup } from '../domain/rollingLineup.ts';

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
  const order = source && rollPreviousLineup(source, ids);
  const leadoff = order && team.players.find(p => p.id === order[0])?.name;
  const rolled = order?.every((id, i) => ids[i] === id);
  const note = failed ? 'Could not read the previous game on this device.'
    : source === undefined ? 'Checking saved games…'
    : !source ? 'No previous final game on this device.'
    : !order ? 'No eligible returning batter in this order.'
    : rolled ? `Order matches the game against ${source.config.opponent} on ${source.config.date}. ${leadoff} leads off.`
    : `${leadoff} is due up after the game against ${source.config.opponent} on ${source.config.date}. New batters go last.`;
  return <div className="rule-field">
    <button type="button" className="secondary" disabled={!order} onClick={() => order && apply(order)}>Roll Previous Lineup</button>
    <span className="muted" role="status">{note}</span>
  </div>;
}
