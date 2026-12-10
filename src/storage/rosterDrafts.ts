import { MAX_PLAYERS, readTeam } from '../domain/teams.ts';
import type { Team } from '../domain/teams.ts';

export type DraftContext = string | null;
export type RosterDraft = { team: Team; baseline: Team | null };
export type DraftEntry = { draft: RosterDraft; token: string };
const prefix = (account: DraftContext) => `diamond-ledger-roster-draft-1:${encodeURIComponent(JSON.stringify(account))}:`;
export const rosterDraftKey = (account: DraftContext, teamId: string) => `${prefix(account)}${encodeURIComponent(teamId)}`;

// Compare all committed fields, including order and presets, not just a wall-clock timestamp.
export function sameSavedTeam(a: Team | null | undefined, b: Team | null | undefined): boolean {
  return JSON.stringify(readTeam(a)) === JSON.stringify(readTeam(b));
}

function parseDraft(raw: string): RosterDraft | null {
  try {
    const { team, baseline } = JSON.parse(raw);
    if (!Array.isArray(team?.players) || team.players.length > MAX_PLAYERS || typeof team.name !== 'string' ||
      team.players.some((p: unknown) => !p || typeof (p as { name?: unknown }).name !== 'string')) return null;
    // Validate IDs, metadata and shape using the saved-team reader without rejecting unfinished names.
    const valid = readTeam({ ...team, name: team.name.trim() ? team.name : 'Draft team', players: team.players.map((p: Team['players'][number]) => ({ ...p, name: p.name.trim() ? p.name : 'Draft player' })) });
    const base = baseline === null ? null : readTeam(baseline);
    if (!valid || (baseline !== null && (!base || base.teamId !== valid.teamId))) return null;
    return { team: { ...valid, name: team.name, players: valid.players.map((p, i) => ({ ...p, name: team.players[i].name })) }, baseline: base };
  } catch { return null; }
}

/** Separate localStorage keys, never read by team export/import, IndexedDB team reads, or the sync engine. */
export function rosterDraftStore(storage: Storage, account: DraftContext) {
  const key = (teamId: string) => rosterDraftKey(account, teamId);
  const read = (teamId: string): DraftEntry | null => {
    const token = storage.getItem(key(teamId));
    if (token === null) return null;
    const draft = parseDraft(token);
    return draft && draft.team.teamId === teamId ? { draft, token } : null;
  };
  const assertCurrent = (teamId: string, token: string | null) => {
    if (storage.getItem(key(teamId)) !== token) throw new Error('This draft changed in another tab. Close and reopen the latest draft before editing it.');
  };
  return {
    read,
    handles: (storageKey: string | null) => storageKey === null || storageKey.startsWith(prefix(account)),
    list: (): DraftEntry[] => {
      const drafts: DraftEntry[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (!k?.startsWith(prefix(account))) continue;
        try { const entry = read(decodeURIComponent(k.slice(prefix(account).length))); if (entry) drafts.push(entry); }
        catch { /* ignore a malformed key */ }
      }
      return drafts;
    },
    write: (draft: RosterDraft, previousToken: string | null): DraftEntry => {
      assertCurrent(draft.team.teamId, previousToken);
      const token = JSON.stringify(draft);
      storage.setItem(key(draft.team.teamId), token);
      return { draft, token };
    },
    assertCurrent,
    discard: (teamId: string, token: string) => {
      assertCurrent(teamId, token);
      storage.removeItem(key(teamId));
    },
  };
}
