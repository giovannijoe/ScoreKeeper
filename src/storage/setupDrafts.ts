// v1.2.2 (#60, D-82): Game Setup keeps a local draft per account, team and prepared game, with the roster baseline it began from,
// so a refresh, remount or account change restores the prepared lineup and plan link (or the app says setup was lost).
// After Start the same record holds what became of the start (#94): the game started from the plan and whether the team's link
// is pending or was refused, so the plan is not offered for a second start while that game exists.
// Separate localStorage keys, modelled on rosterDrafts.ts. The app passes legacy receipts to sync for upgrade.
// Since v1.2.3 the authoritative start intent lives in IndexedDB. Team and game exports omit both.
// Never game data: no game format changes, and losing a record only loses an unstarted setup.
import { MAX_NAME, MAX_PLAYERS, readTeam } from '../domain/teams.ts';
import type { Team } from '../domain/teams.ts';
import type { SetupBasics } from '../domain/quickSetup.ts';
import type { PlanStart } from '../domain/preparedGame.ts';
import type { Player } from '../domain/types.ts';

export type SetupDraftContext = string | null;
interface SetupSelection { teamId: string; planId: string }
export interface SetupRecord {
  teamId: string; planId: string; savedAt: string;
  /** The unstarted setup and the saved team it began from. */
  draft?: { baseline: Team; basics: SetupBasics };
  /** Set once a game was started from the plan on this device. */
  start?: PlanStart;
}
const prefix = (account: SetupDraftContext) => `diamond-ledger-setup-draft-1:${encodeURIComponent(JSON.stringify(account))}:`;
const recordKey = (account: SetupDraftContext, teamId: string, planId: string) => `${prefix(account)}${encodeURIComponent(teamId)}:${encodeURIComponent(planId)}`;
const selectionKey = (account: SetupDraftContext) => `diamond-ledger-setup-selection-1:${encodeURIComponent(JSON.stringify(account))}`;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = MAX_NAME): v is string => typeof v === 'string' && v.length <= max;
const id = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 200;
const int = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
function readPlayers(raw: unknown): Player[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PLAYERS) return null;
  const out: Player[] = [];
  for (const p of raw) {
    if (!isObject(p) || !id(p.id) || !text(p.name) || !text(p.number, 12)) return null;
    if (p.category !== undefined && p.category !== 'M' && p.category !== 'F') return null;
    out.push({ id: p.id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}) });
  }
  return out;
}
function readBasics(raw: unknown): SetupBasics | null {
  if (!isObject(raw)) return null;
  const { teamName, opponent, date, side, innings, runCap, openLastInning, coed, coedOverride, savedTeamId, lineupChoice, profileKey, scheduledPlanId } = raw;
  const lineup = readPlayers(raw.lineup), bench = readPlayers(raw.bench);
  if (!lineup || !bench || !text(teamName) || !text(opponent) || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if ((side !== 'home' && side !== 'away') || !int(innings, 1, 12) || !int(runCap, 1, 99) || typeof openLastInning !== 'boolean' || typeof coed !== 'boolean') return null;
  if ((coedOverride !== undefined && typeof coedOverride !== 'boolean') || !id(savedTeamId) || !id(scheduledPlanId)) return null;
  if ((lineupChoice !== undefined && !text(lineupChoice)) || (profileKey !== undefined && !text(profileKey, 300))) return null;
  return { teamName, opponent, date, side, innings, runCap, openLastInning, coed, lineup, bench, savedTeamId, scheduledPlanId,
    ...(coedOverride !== undefined ? { coedOverride } : {}), ...(lineupChoice !== undefined ? { lineupChoice } : {}), ...(profileKey !== undefined ? { profileKey } : {}) };
}
function readStart(raw: unknown): PlanStart | null {
  if (!isObject(raw) || !id(raw.gameId) || (raw.link !== 'pending' && raw.link !== 'refused')) return null;
  if (raw.reason !== undefined && !text(raw.reason)) return null;
  return { gameId: raw.gameId, link: raw.link, ...(raw.reason !== undefined ? { reason: raw.reason } : {}) };
}
function parse(rawText: string, teamId: string, planId: string): SetupRecord | null {
  try {
    const raw: unknown = JSON.parse(rawText);
    if (!isObject(raw) || raw.teamId !== teamId || raw.planId !== planId || typeof raw.savedAt !== 'string') return null;
    const record: SetupRecord = { teamId, planId, savedAt: raw.savedAt };
    if (raw.draft !== undefined) {
      if (!isObject(raw.draft)) return null;
      const baseline = readTeam(raw.draft.baseline), basics = readBasics(raw.draft.basics);
      if (!baseline || !basics || baseline.teamId !== teamId || basics.savedTeamId !== teamId || basics.scheduledPlanId !== planId) return null;
      record.draft = { baseline, basics };
    }
    if (raw.start !== undefined) {
      const start = readStart(raw.start);
      if (!start) return null;
      record.start = start;
    }
    return record.draft || record.start ? record : null;
  } catch { return null; }
}

/** One account's Setup drafts on this device (a guest uses the null account). Every failure to read is "no draft". */
export function setupDraftStore(storage: Storage, account: SetupDraftContext) {
  const read = (teamId: string, planId: string): SetupRecord | null => {
    const raw = storage.getItem(recordKey(account, teamId, planId));
    return raw === null ? null : parse(raw, teamId, planId);
  };
  const list = (): SetupRecord[] => {
    const out: SetupRecord[] = [], start = prefix(account);
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k?.startsWith(start)) continue;
      const [team, plan] = k.slice(start.length).split(':');
      try { const r = team && plan ? read(decodeURIComponent(team), decodeURIComponent(plan)) : null; if (r) out.push(r); } catch { /* a malformed key */ }
    }
    return out;
  };
  const write = (record: SetupRecord) => storage.setItem(recordKey(account, record.teamId, record.planId), JSON.stringify(record));
  return {
    read, list,
    /** Only identity, kept separately from edited drafts. No selection means open a fresh setup. */
    selection: (): SetupSelection | null => {
      try {
        const raw: unknown = JSON.parse(storage.getItem(selectionKey(account)) ?? 'null');
        return isObject(raw) && id(raw.teamId) && id(raw.planId) ? { teamId: raw.teamId, planId: raw.planId } : null;
      } catch { return null; }
    },
    select: (selection: SetupSelection | null) => {
      if (selection) storage.setItem(selectionKey(account), JSON.stringify(selection));
      else storage.removeItem(selectionKey(account));
    },
    saveDraft: (teamId: string, planId: string, baseline: Team, basics: SetupBasics, now: string) => write({ teamId, planId, savedAt: now, draft: { baseline, basics } }),
    /** After Start the draft is replaced by what became of the start; null forgets the plan's record (linked, or its game removed). */
    recordStart: (teamId: string, planId: string, start: PlanStart | null, now: string) => {
      if (start) write({ teamId, planId, savedAt: now, start }); else storage.removeItem(recordKey(account, teamId, planId));
    },
    discard: (teamId: string, planId: string) => storage.removeItem(recordKey(account, teamId, planId)),
  };
}
export type SetupDraftStore = ReturnType<typeof setupDraftStore>;
