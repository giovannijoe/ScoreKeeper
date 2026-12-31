// D-91 (WP-6): where the read-only Game page takes its game from. Pure, so the choice is testable without a screen.
import type { GameCopyState, GameLifecycle } from './permissions.ts';

export interface GamePageFacts {
  gameId: string;
  /** The account may read this game (slot scope, team membership, or a local device game). */
  readable: boolean;
  /** The game in the single scoring slot, if any. */
  slotGameId?: string | null;
  /** Game IDs with a readable copy in this device's library. */
  libraryGameIds?: readonly string[];
  /** The game's entry in the team game index, when a cloud team lists it. */
  index?: { teamId: string; copy: GameCopyState; lifecycle: GameLifecycle } | null;
  online: boolean;
}

export type GamePageSource = 'slot' | 'library' | 'cloud' | 'listed' | 'unavailable';

/** Slot first, then this device's copy, then the cloud (without saving), then the listed offline state. Nothing is readable last. */
export function gamePageSource(facts: GamePageFacts): GamePageSource {
  if (!facts.readable) return 'unavailable';
  if (facts.slotGameId === facts.gameId) return 'slot';
  if (facts.libraryGameIds?.includes(facts.gameId)) return 'library';
  if (facts.index?.teamId && facts.online) return 'cloud';
  if (facts.index?.teamId) return 'listed';
  return 'unavailable';
}
