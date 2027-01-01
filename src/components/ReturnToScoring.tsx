import type { GameState } from '../domain/types.ts';
import { halfName } from './GameEnding.tsx';

/**
 * D-95 (1), Requirement 26: the one Return to scoring control on every screen without Game_Nav while this device scores an unfinished
 * game. One tap opens Score with the same batter, runners, outs and plays; the caller decides when it shows (never for a followed
 * game, a Final, or after a handoff). The accessible name carries the whole matchup; the visible detail may shorten on a narrow phone.
 */
export function ReturnToScoring({ state, teamName, onReturn }: { state: GameState; teamName: string; onReturn: () => void }) {
  const detail = `${teamName || state.config.teamName || 'Our team'} vs ${state.config.opponent} · ${halfName(state)}`;
  return <button type="button" className="primary return-bar" aria-label={`Return to scoring · ${detail}`} onClick={onReturn}>
    <span className="return-bar-label">Return to scoring</span>
    <span className="return-bar-detail" aria-hidden="true">{detail}</span>
  </button>;
}
