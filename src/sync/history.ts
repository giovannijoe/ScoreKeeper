import { importBackup } from '../domain/export.ts';
import type { GameConfig, GameEvent } from '../domain/types.ts';
import { canonicalJson, eventPayload } from './canonical.ts';

/** The immutable configuration and the ordered event log. */
export interface PlayHistory { config: GameConfig; events: readonly GameEvent[] }

/** True when `next` holds every play of `base`, in the same order, for the same game: putting `next` in place of `base` loses
 *  nothing. False when `base` has more plays, or a different play at any position (including a history of equal length). */
export function keepsHistory(base: PlayHistory, next: PlayHistory): boolean {
  if (base.config.id !== next.config.id || next.events.length < base.events.length) return false;
  try {
    return canonicalJson(base.config) === canonicalJson(next.config)
      && base.events.every((event, i) => canonicalJson(eventPayload(event)) === canonicalJson(eventPayload(next.events[i])));
  } catch { return false; }
}

/** Verify that the configuration and events replay before using a backup as scoring history. */
export function historyOfBackup(json: string): PlayHistory | null {
  const result = importBackup(json);
  return result.ok ? result.state : null;
}

/** Use the saved conflict unless the current game is a verified continuation of it. */
export function conflictVersionJson(savedJson: string, currentJson?: string): string {
  if (currentJson === undefined || currentJson === savedJson) return savedJson;
  const saved = historyOfBackup(savedJson), current = historyOfBackup(currentJson);
  return saved && current && keepsHistory(saved, current) ? currentJson : savedJson;
}
