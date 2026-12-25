// v1.2.1 (#89): how two copies of one game's plays relate. Events are compared by ID: a downloaded event keeps the ID whose
// payload hash the server verified, and two devices that record a play each give it a new ID, so equal IDs mean the same play.

/** The part of a game copy this check reads: its game ID and its plays in order. */
export interface PlayHistory { config: { id: string }; events: readonly { id: string }[] }

/** True when `next` holds every play of `base`, in the same order, for the same game: putting `next` in place of `base` loses
 *  nothing. False when `base` has more plays, or a different play at any position (including a history of equal length). */
export function keepsHistory(base: PlayHistory, next: PlayHistory): boolean {
  if (base.config.id !== next.config.id || next.events.length < base.events.length) return false;
  return base.events.every((event, i) => next.events[i]?.id === event.id);
}

/** Reads the game ID and play IDs from a game backup (the JSON `backupJson` writes); null when the text is not one. */
export function historyOfBackup(json: string): PlayHistory | null {
  try {
    const data = JSON.parse(json) as { config?: { id?: unknown }; events?: unknown };
    if (typeof data?.config?.id !== 'string' || !Array.isArray(data.events)) return null;
    if (!data.events.every(e => typeof (e as { id?: unknown })?.id === 'string')) return null;
    return { config: { id: data.config.id }, events: data.events as { id: string }[] };
  } catch { return null; }
}
