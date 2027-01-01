import { backupJson } from '../domain/export.ts';
import type { GameState } from '../domain/types.ts';
import { canScore } from '../sync/gateway.ts';
import { readableGameTeam, readableTeam } from '../sync/syncStore.ts';
import { conflictVersionJson } from '../sync/history.ts';
import type { ConflictCopy, RosterRoleSnapshot, SyncStore } from '../sync/syncStore.ts';
import { accountTeamCopies, canReadGame, gameTeamBinding, importLibrary, preparedStartStore, readGameCopy, replaceLibraryGame, saveGame, visibleTeams } from './persistence.ts';
import type { GameReadScope, GameTeamBinding } from './persistence.ts';

async function rosterAccess(userId: string | null, store: SyncStore) {
  const [known, copies, membership] = await Promise.all([
    store.knownTeamIds(), userId ? accountTeamCopies(userId) : [], userId ? store.rosterRoles(userId) : null,
  ]);
  const pending = new Set(copies.filter(c => c.createName && !known.has(c.team.teamId)).map(c => c.team.teamId));
  return { known, copies, canReadTeam: (id: string) => !!membership && readableTeam(membership, id, pending.has(id)), canReadGameTeam: (id: string) => readableGameTeam(membership, id, pending.has(id)) };
}

/** Recheck only the affected team's local scoring authority, not the rendering/sync epoch. */
export async function localGameWriteGuard(userId: string | null, store: SyncStore, binding: GameTeamBinding, isCurrent: () => boolean, live: () => RosterRoleSnapshot | null | undefined): Promise<() => boolean> {
  if (!userId || binding.userId !== userId) return () => false;
  const { teamId } = binding;
  const [copies, known, records, conflicts] = await Promise.all([
    accountTeamCopies(userId), store.knownTeamIds(), store.getRecords(userId, teamId), store.listConflicts(userId),
  ]);
  // Registration makes the ID known before membership refresh. Only this account's create receipt can bridge that gap.
  const pending = copies.some(c => c.createName && c.team.teamId === teamId)
    && (!known.has(teamId) || records.has(`team:${teamId}`))
    && !conflicts.some(c => c.teamId === teamId && c.case === 'record');
  const membership = await store.rosterRoles(userId);
  return () => {
    if (!isCurrent()) return false;
    const observed = live();
    const latest = observed && observed.version > membership.version ? observed : membership;
    const role = latest.roles.get(teamId);
    return role ? canScore(role) : pending && !latest.seen.has(teamId);   // v0.9.4: scoring authority (Scorer and above)
  };
}

/** The same roster shelf is used by Setup, Teams and roster backup. */
export async function readRosterShelf(userId: string | null, store: SyncStore) {
  const { known, copies, canReadTeam } = await rosterAccess(userId, store);
  const scoped = new Set(copies.map(c => c.team.teamId));
  return { userId, copies, known, teams: (await visibleTeams(userId, known)).filter(t => !scoped.has(t.teamId) || canReadTeam(t.teamId)) };
}

export async function readGameScope(userId: string | null, store: SyncStore): Promise<GameReadScope> {
  const [legacy, { canReadGameTeam }] = await Promise.all([store.legacyGameRefs(), rosterAccess(userId, store)]);
  return { userId, legacyKnown: legacy.known, canReadTeam: canReadGameTeam };
}

/** #82: a team list entry protects its ID in legacyKnown even when nothing was downloaded (#93).
 *  Only a confirmed team discard may proceed without a local copy. Never delete local bytes on that path. */
export async function discardTarget(scope: GameReadScope, gameId: string, binding: GameTeamBinding | undefined, teamId: string | null) {
  if (teamId !== null) {
    if (!scope.userId || !scope.canReadTeam(teamId)) return null;
    if (!binding) return await readGameCopy(gameId) ? null : 'cloud-only';
    if (binding.teamId !== teamId) return null;
  }
  return canReadGame(scope, gameId, binding) ? 'local' : null;
}

export async function mayReadGame(userId: string | null, store: SyncStore, gameId: string, isCurrent: () => boolean) {
  const binding = await gameTeamBinding(gameId);
  return canReadGame(await readGameScope(userId, store), gameId, binding) && isCurrent();
}

export async function mayExportSharedTeam(userId: string, store: SyncStore, teamId: string, isCurrent: () => boolean) {
  return (await store.rosterRoles(userId)).roles.has(teamId) && isCurrent();
}

/** The separately saved conflict is scoped even when no active or library game remains. It is this device's version: the
 *  working copy is preferred only when it still holds every play of the saved copy (this device kept scoring, as after C10).
 *  v1.2.1 (#89): a working copy replaced by another history since (the team's copy, opened from a list) never stands in for it. */
export async function conflictExportJson(userId: string, store: SyncStore, conflict: ConflictCopy, currentJson: string | undefined, isCurrent: () => boolean) {
  if (conflict.userId !== userId || !conflict.teamId || !await mayExportSharedTeam(userId, store, conflict.teamId, isCurrent)) return null;
  return conflictVersionJson(conflict.json, currentJson);
}

/** Only verified downloads from this account's sync engine enter these paths. */
export function cloudLibrary(userId: string, store: SyncStore, isCurrent: () => boolean) {
  return {
    preparedStarts: preparedStartStore(userId, isCurrent),
    async importGames(states: readonly GameState[], teams: ReadonlyMap<string, string>) {
      const { roles } = await store.rosterRoles(userId);
      if (!isCurrent()) return;
      await importLibrary(states.flatMap(state => {
        const teamId = teams.get(state.config.id);
        return teamId && roles.has(teamId) ? [{ state, json: backupJson(state), savedAt: new Date().toISOString(), binding: { userId, teamId, upload: false } }] : [];
      }), undefined, isCurrent);
    },
    async replaceGame(state: GameState, source: GameTeamBinding, expectedJson?: string) {
      const { roles } = await store.rosterRoles(userId);
      if (source.userId !== userId || !isCurrent() || !roles.has(source.teamId)) throw new Error('This account no longer has access to the game.');
      await replaceLibraryGame(state, source, isCurrent, expectedJson);
    },
  };
}

export async function saveCloudGame(state: GameState, expectedRevision: number, source: GameTeamBinding, userId: string | null, store: SyncStore, isCurrent: () => boolean) {
  if (source.userId !== userId || !(await store.rosterRoles(source.userId)).roles.has(source.teamId) || !isCurrent()) throw new Error('This account no longer has access to the game.');
  return saveGame(state, expectedRevision, source, isCurrent);
}
