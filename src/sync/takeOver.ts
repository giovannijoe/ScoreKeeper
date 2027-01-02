// #148 (NEW-14, D-111, Requirement 39): the one Take over confirmation used by Score, Account & sync and the Game page.
// The only time fact is the last accepted event's game_events.received_at. The game row's updated_at is not used: claim, release,
// take-over, discard and reopen all change it.
import type { CloudGateway } from './gateway.ts';

/** The rest of the explanation, kept when the time is unknown (only the time sentence is omitted). */
export const TAKE_OVER_LATER_PLAYS = 'Plays it recorded after that will not be added. They stay on that device, where they can be downloaded.';
export const TAKE_OVER_QUESTION = 'Take over scoring on this device?';

export type TakeOverTimeFormatter = (receivedAt: string) => string;
/** The app's local-time convention, e.g. "6:05 PM". Injectable so tests do not depend on the host locale. */
export const formatTakeOverTime: TakeOverTimeFormatter = receivedAt =>
  new Date(receivedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

const validTime = (receivedAt: string | null | undefined): receivedAt is string =>
  typeof receivedAt === 'string' && receivedAt.length > 0 && !Number.isNaN(Date.parse(receivedAt));

/** Builds the exact confirmation. A null, invalid or unformattable time omits only the first sentence. */
export function takeOverMessage(receivedAt: string | null | undefined, formatTime: TakeOverTimeFormatter = formatTakeOverTime): string {
  let time: string | null = null;
  if (validTime(receivedAt)) {
    try {
      const formatted = formatTime(receivedAt);
      if (formatted && !/invalid date/i.test(formatted)) time = formatted;
    } catch { time = null; }
  }
  return [
    time ? `The scoring device's last play reached the team at ${time}.` : null,
    TAKE_OVER_LATER_PLAYS,
    TAKE_OVER_QUESTION,
  ].filter((part): part is string => part !== null).join(' ');
}

/** Alias used by callers that prefer the builder's name. */
export const buildTakeOverMessage = takeOverMessage;

/** Reads the last accepted play; offline, no gateway, an empty game or a read failure all mean "time unknown". */
export async function takeOverConfirmation(
  gateway: Pick<CloudGateway, 'lastAcceptedPlayAt'> | null | undefined,
  gameId: string | null | undefined,
  formatTime: TakeOverTimeFormatter = formatTakeOverTime,
): Promise<string> {
  let receivedAt: string | null = null;
  if (gateway && gameId) {
    try { receivedAt = await gateway.lastAcceptedPlayAt(gameId); } catch { receivedAt = null; }
  }
  return takeOverMessage(receivedAt, formatTime);
}

const browserConfirm = (message: string): boolean =>
  typeof window !== 'undefined' && typeof window.confirm === 'function' ? window.confirm(message) : false;

/** Shows the shared confirmation and reports the person's choice. The read happens before the question. */
export async function confirmTakeOver(
  gateway: Pick<CloudGateway, 'lastAcceptedPlayAt'> | null | undefined,
  gameId: string | null | undefined,
  confirm: (message: string) => boolean = browserConfirm,
  formatTime: TakeOverTimeFormatter = formatTakeOverTime,
): Promise<boolean> {
  return confirm(await takeOverConfirmation(gateway, gameId, formatTime));
}