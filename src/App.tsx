import { PreviousGame } from './components/RollPreviousLineup.tsx';
import { previousFinal } from './domain/rollingLineup.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCalmValue } from './useCalmValue.ts';
import { createGame, isOurHalf, latestActiveEvent, mercyOffer, proposePlay, suggestedEndReason, transition } from './domain/engine.ts';
import { confirmationAction } from './domain/controller.ts';
import { fenceTap, overLimitOut } from './domain/overLimit.ts';
import { shouldReviewPlay } from './domain/review.ts';
import { fenceGate } from './domain/fence.ts';
import { GLOBAL_DEFAULTS, ruleTemplateChoices, SEED_PROFILES } from './domain/profiles.ts';
import type { GlobalDefaults, LeagueProfile } from './domain/profiles.ts';
import { activityCsv, backupJson, importBackup, inningsCsv, playByPlayCsv, statsCsv } from './domain/export.ts';
import { importAny, legacyExports, v3Exports } from './domain/dispatch.ts';
import type { ReadOnlyLoaded } from './domain/dispatch.ts';
import type { GameState as V3State } from './frozen/v04/domain/types.ts';
import type { GameState as FrozenState } from './frozen/v03/domain/types.ts';
import { dueSlot, isAvailable } from './domain/lineup.ts';
import type { Action, GameConfig, GameEndReason, GameState, Outcome } from './domain/types.ts';
import { Dialog } from './components/Dialog.tsx';
import { ReviewPlay } from './components/ReviewPlay.tsx';
import type { PendingPlay } from './components/ReviewPlay.tsx';
import { Teams } from './components/Teams.tsx';
import type { TeamGroup } from './components/Teams.tsx';
import { Home } from './components/Home.tsx';
import { TeamDashboard } from './components/TeamDashboard.tsx';
import { BottomNav, AppNav } from './components/BottomNav.tsx';
import { ReturnToScoring } from './components/ReturnToScoring.tsx';
import { JoinTeam } from './components/JoinTeam.tsx';
import type { GameView } from './components/BottomNav.tsx';
import { ConfirmGame, Setup } from './components/Setup.tsx';
import type { Basics } from './components/Setup.tsx';
import { CourtesyDialog } from './components/Courtesy.tsx';
import { courtesyText } from './domain/courtesy.ts';
import { statPolicyLabel } from './domain/statLabels.ts';
import { CompletionPanel, EarlyEndSheet, FinalPanel } from './components/GameEnding.tsx';
import { CoedPrompt, DueTurnCard, DueUp, FieldAndLineup, OpponentHalf, OpponentHeading, PlayGrid, ScoreDetails, ScoreHeader, timeOffer, useClock } from './components/Scoring.tsx';
import { LineupManager } from './components/LineupManager.tsx';
import { GameControls } from './components/GameControls.tsx';
import { LegacyView, Scorebook } from './components/Panels.tsx';
import { BoxScore, dateText } from './components/BoxScore.tsx';
import { asOfText, DiscardGame, StatsScreen } from './components/StatsViews.tsx';
import type { StatsSeasons } from './components/StatsViews.tsx';
import { seasonFetches, seasonGameIds, teamSeasonGames } from './sync/teamSeason.ts';
import { GamePage } from './components/GamePage.tsx';
import { isContinuation, libraryExportJson, libraryGames, matchup, parseLibraryImport, scheduledTimes, seasonCsv, seasonView, summarize, withAcceptedCopies } from './domain/library.ts';
import type { LibraryGame, LibraryRecord, LibrarySummary } from './domain/library.ts';
import { SaveController } from './storage/saveController.ts';
import { OperationLock } from './storage/operationLock.ts';
import { restoreFile } from './storage/restore.ts';
import { parseTeamsImport, teamsExportJson } from './domain/teams.ts';
import type { ScheduledPlan, Team } from './domain/teams.ts';
import { profileKey } from './domain/quickSetup.ts';
import type { QuickPrefs } from './domain/quickSetup.ts';
import { gameFileName } from './domain/export.ts';
import { accountTeamCopies, adoptLegacyGameBindings, canInstallCloudGame, keepTeamOnDevice, linkGameToTeam, canReadGame, completeTeamCreate, deleteDeviceTeam, gameTeamAssignments, gameTeamBinding, importDeviceTeams, writeScopedTeam } from './storage/persistence.ts';
import type { AccountTeamCopy, GameTeamBinding } from './storage/persistence.ts';
import { cloudConfig } from './sync/cloud.ts';
import { conflictLocalGameId, readableGameTeam, readableTeam, SyncStore } from './sync/syncStore.ts';
import { readRuleTemplates, validRuleTemplate } from './sync/ruleTemplates.ts';
import { mergeProfiles, teamProfilesFrom } from './sync/teamProfiles.ts';
import { AppHeader } from './components/AppHeader.tsx';
import { RuleProfiles } from './components/RuleProfiles.tsx';
import { AccountSync, accountPill, cloudPill, REOPEN_CONFIRM, ROLE_LABEL, ScoringElsewhere, TEAM_STATUS_LABEL, useCloud, useScorerRole } from './components/Cloud.tsx';
import { cachedRuleTemplates, cacheRuleTemplates, captureArchive, CorruptStorageError, discardGame, importLibrary, importTeams, listLibrary, readLibraryShelf, listProfiles, loadQuickPrefs, closeDiscardedSlot, readGameCopy, releaseGameCopy, removeDiscardedCopy, saveQuickPrefs, loadGame, loadGlobals, saveGame, saveProfileVersion, saveTeam, StaleStorageError } from './storage/persistence.ts';
import { LEGACY_DB, readLegacySlot, V04_DB } from './storage/legacySource.ts';
import { mayReopen } from './sync/gameIntegrity.ts';
import { gamePageCloudTeam, gamePageSource } from './sync/gamePage.ts';
import { reopenedCopy, shownLifecycle, shownSummary } from './sync/gameIndex.ts';
import { canEditRoster, canScore } from './sync/gateway.ts';
import type { CloudGameRow, StartedScheduleOperation } from './sync/gateway.ts';
import { confirmTakeOver } from './sync/takeOver.ts';
import { keepsHistory } from './sync/history.ts';
import { summaryOf } from './domain/teamActions.ts';
import type { DeviceGame, HomeTeamInput, TeamGameFact } from './domain/teamActions.ts';
import { watchOfflineStatus, activateWaitingUpdate } from './offline.ts';
import type { OfflineStatus } from './offline.ts';
import { backTarget, gamePageFromHash, gamePageHref, navFor, TEAM_SECTIONS, resolveAppRoute, routeHref, teamHref, teamRouteFromHash } from './appRoute.ts';
import type { GamePageView } from './appRoute.ts';
import type { AppRoute, TeamSection } from './appRoute.ts';
import { useAppRoute } from './useAppRoute.ts';
import { awaitingLink, IDENTITY_LABEL, identityMismatches, linkRefusalText, pinToPlan, planStartState } from './domain/preparedGame.ts';
import type { PlanStart } from './domain/preparedGame.ts';
import { setupDraftStore } from './storage/setupDrafts.ts';
import { sameSavedTeam } from './storage/rosterDrafts.ts';
import { addToTeamTarget, GAME_ACTION_REASON, gameActions, gameDiscard, newTeamInCloud, teamCapabilities } from './sync/permissions.ts';
import type { GameCopyState, GameHolder, GameLifecycle } from './sync/permissions.ts';
import type { GameDiscard } from './sync/permissions.ts';

import { newId } from './newId.ts';
import { cloudLibrary, discardTarget, localGameWriteGuard, mayReadGame, readGameScope, readRosterShelf, saveCloudGame } from './storage/scopedAccess.ts';

const id = (): string => newId();
export const BUILD = 'v1.3.4';
declare const __BUILD_COMMIT__: string | undefined;
/** v1.2.1 (#91): the commit this build came from (vite.config.ts), so two development deploys of one version can be told apart. */
export const BUILD_COMMIT = typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : '';
/** What About and Sync details show; error reports keep the plain version. */
const BUILD_LABEL = BUILD_COMMIT ? `${BUILD} (${BUILD_COMMIT})` : BUILD;
/** v1.2.1 (#89): why opening a game from a list did not replace this device's copy. */
const OWN_PLAYS_KEPT = 'This device has plays for this game that the copy being opened does not have, so nothing was replaced. Download your version or resolve it under Account & sync → Conflicts.';
/** The question before another game replaces the one open on this device (Score this game and Take over ask it first, #82 review). */
const switchPrompt = (config?: Pick<GameConfig, 'side' | 'opponent' | 'date'>) =>
  `Open ${config ? `${matchup(config)} (${config.date})` : 'this game'} on this device? The game open now stays in Stats → Games.`;
/** v0.9.0: null unless the build was given the public cloud settings; then the app is v0.8.1 exactly (src/sync/cloud.ts). */
const CLOUD = cloudConfig();
const privacyStore = new SyncStore();
function download(name: string, text: string, type: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type })); const anchor = document.createElement('a');
    anchor.href = url; anchor.download = name; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch { return false; }
}
type LegacyLoaded = ReadOnlyLoaded & { json: string; source: string };
/** D-77 (WP-3b): a file of a game the team discarded is not opened or added back. */
const DISCARDED_FILE = 'This game was discarded for the team, so it was not added back. A Captain can restore it under the team’s Games → Discarded games.';
/** v1.2.2 (#60, D-82): this account's Setup drafts on this device (null when device storage is unavailable). */
const draftsFor = (account: string | null) => { try { return setupDraftStore(window.localStorage, account); } catch { return null; } };
const sortProfiles = (list: LeagueProfile[]) => [...list].sort((a, b) => a.name.localeCompare(b.name) || b.version - a.version);
/** One-tap umpire “last inning” call from the score header (v0.5): no trip into the Game menu, reason optional. */
function LastInningDialog({ state, disabled, run, onClose }: { state: GameState; disabled: boolean; run: (a: Action) => Promise<boolean>; onClose: () => void }) {
  const v = state.view, [open, setOpen] = useState(state.config.league.gameplay.openLastInning), [reason, setReason] = useState('');
  const call = (scope: 'current' | 'next') => void run({ type: 'declareFinal', inning: v.inning + (scope === 'next' ? 1 : 0), scope, open, ...(reason.trim() ? { reason: reason.trim() } : {}) }).then(ok => { if (ok) onClose(); });
  return <Dialog title="Call last inning" onClose={onClose}>
    <div className="last-buttons"><button className="primary big" disabled={disabled} onClick={() => call('current')}>This inning ({v.inning}) is the last</button><button className="secondary big" disabled={disabled} onClick={() => call('next')}>Next inning ({v.inning + 1}) is the last</button></div>
    <label className="check switch"><span>Open inning — no run cap (outs, fence limits and mercy still apply)</span><input type="checkbox" checked={open} onChange={e => setOpen(e.target.checked)} /></label>
    {v.half === 'bottom' && <p className="muted">“This inning” from the bottom half: the top of {v.inning} already finished under its cap and is not changed.</p>}
    <label>Reason (optional)<input value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder="e.g. time, light" /></label>
    <p className="muted">Undo removes the call if it was a mistake.</p></Dialog>;
}
export default function App() {
  const [game, setGame] = useState<GameState | null>(null); const gameRef = useRef<GameState | null>(null);
  const [loading, setLoading] = useState(true); const [busy, setBusy] = useState(false); const busyRef = useRef(new OperationLock());
  const revision = useRef(0); const channel = useRef<BroadcastChannel | null>(null);
  /** #125: one mutation ID per Started-card logical action, reused until the Server confirms it. The key never crosses accounts. */
  const startedMutations = useRef(new Map<string, string>());
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'failed'>('saved'); const [stale, setStale] = useState(false); const staleRef = useRef(false);
  const saveStatusRef = useRef(saveStatus); saveStatusRef.current = saveStatus;
  const [pendingWrites, setPendingWrites] = useState(0); const pendingWritesRef = useRef(0);
  const trackWrite = async <T,>(fn: () => Promise<T>): Promise<T> => {
    pendingWritesRef.current += 1; setPendingWrites(n => n + 1);
    try { return await fn(); }
    finally { pendingWritesRef.current -= 1; setPendingWrites(n => n - 1); }
  };
  const [error, setError] = useState(''); const [info, setInfo] = useState('');
  const [offline, setOffline] = useState<OfflineStatus>({ ready: false, updateWaiting: false, message: 'Checking offline shell…' });
  const [updateAction, setUpdateAction] = useState<'idle' | 'working' | 'timeout'>('idle');
  const updateLockRef = useRef(false);
  const { hash, go, goHref, replaceHref, back } = useAppRoute();
  const [pending, setPending] = useState<PendingPlay | null>(null);
  /** D-67: an import file waiting for the signed-in user to choose the team its games belong to. */
  const [importChoice, setImportChoice] = useState<{ file: File; teams: { teamId: string; name: string }[] } | null>(null);
  const saves = useRef(new SaveController()); const [savedPlay, setSavedPlay] = useState<string | null>(null);
  const [scorerLink, setScorerLink] = useState(false);
  const [dialog, setDialog] = useState<'lineup' | 'controls' | 'early' | 'last' | 'courtesy' | null>(null); const [endPreset, setEndPreset] = useState<GameEndReason | undefined>();
  const [earlyNote, setEarlyNote] = useState('');
  const [basics, setBasics] = useState<Basics | null>(null); const [setupMounted, setSetupMounted] = useState(false);
  // v1.2.2: #95 Start Quick Game remounts an empty Setup; #60 says when a prepared setup could not be restored; the Setup draft
  // store (localStorage) is re-read after each write.
  const [setupSeq, setSetupSeq] = useState(0); const [setupLost, setSetupLost] = useState(false); const [draftEpoch, setDraftEpoch] = useState(0);
  const [checkedSetupAccount, setCheckedSetupAccount] = useState<string | null | undefined>(undefined);
  const [deviceProfiles, setDeviceProfiles] = useState<LeagueProfile[]>(sortProfiles([...SEED_PROFILES]));
  const [teamProfiles, setTeamProfiles] = useState<{ userId: string; list: LeagueProfile[]; entries: { teamId: string; profile: LeagueProfile }[] } | null>(null);
  const [publishedTemplates, setPublishedTemplates] = useState<LeagueProfile[]>([]);
  const [templateRefresh, setTemplateRefresh] = useState(0);
  const [quickPrefs, setQuickPrefs] = useState<QuickPrefs | null>(null);
  const [teamShelf, setTeamShelf] = useState<{ userId: string | null; teams: Team[]; copies: AccountTeamCopy[]; known: ReadonlySet<string> } | null>(null); const [teamsMessage, setTeamsMessage] = useState('');
  // v0.9.6: Account's "Open team" asks the Teams screen to open this team once.
  const [teamFocus, setTeamFocus] = useState<string | null>(null);
  const [globals, setGlobals] = useState<GlobalDefaults>(GLOBAL_DEFAULTS);
  const [libraryShelf, setLibraryShelf] = useState<{ userId: string | null; stamp: string; rows: LibraryRecord[]; bindings: ReadonlyMap<string, string> } | null>(null);
  const [savedGameTeamIds, setSavedGameTeamIds] = useState<Record<string, string>>({});
  const [gameAccessEpoch, setGameAccessEpoch] = useState(0);
  /** v0.9.0 cloud sync reads and writes this device's database only through these (never the active slot). Replays are cached by file. */
  const replays = useRef(new Map<string, GameState>());
  /** #98: the guarded follower update of the open game (set below, once persist exists). */
  const followOpenRef = useRef<(state: GameState, source: { userId: string; teamId: string }) => Promise<boolean>>(async () => false);
  /** D-77 (#47): the guarded close of an open game the team discarded (set below, once the slot's revision is known). */
  /** D-107 (#144): after the Server refused a new team and it was kept on this device (set below, where the screen's state is). */
  const keptOnDeviceRef = useRef<(userId: string, teamId: string, name: string, gameIds: readonly string[], planIds: readonly string[]) => void>(() => {});
  const [bindingStamp, setBindingStamp] = useState(0);
  const closeDiscardedRef = useRef<(gameId: string, expectedJson: string, source: { userId: string; teamId: string }, kept: boolean) => Promise<boolean>>(async () => false);
  const cloud = useCloud(CLOUD, (userId, isCurrent, store) => ({
    activeGame: async () => {
      const state = (await loadGame()).state;
      if (!state) return null;
      const id = state.config.id, scope = await readGameScope(userId, store);
      return isCurrent() && canReadGame(scope, id, await gameTeamBinding(id)) ? state : null;
    },
    libraryGames: async () => (await listLibrary(await readGameScope(userId, store))).flatMap(r => {
      if (!isCurrent()) return [];
      const hit = replays.current.get(r.json); if (hit) return [hit];
      const x = importBackup(r.json); if (!x.ok) return []; replays.current.set(r.json, x.state); return [x.state];
    }),
    teams: async () => (await accountTeamCopies(userId)).map(c => c.team),
    saveTeam,
    profiles: () => listProfiles(), addProfile: async profile => { await saveProfileVersion(profile); },
    teamCopies: () => accountTeamCopies(userId),
    saveCloudTeam: (team, expected) => writeScopedTeam(team, { kind: 'cloud', userId, expected, allow: isCurrent }),
    beginTeamShare: async team => writeScopedTeam(team, { kind: 'share', userId, allow: isCurrent }, await store.knownTeamIds()),
    completeTeamCreate: teamId => completeTeamCreate(userId, teamId),
    keepTeamOnDevice: async teamId => {
      const kept = await keepTeamOnDevice(userId, teamId, await store.knownTeamIds(), isCurrent);
      if (!kept.kept) return null;
      keptOnDeviceRef.current(userId, teamId, kept.name, kept.gameIds, kept.planIds);
      return kept.gameIds;
    },
    gameAssignments: () => gameTeamAssignments(userId),
    adoptLegacyGames: bindings => adoptLegacyGameBindings(bindings, isCurrent),
    canOpenGame: async (gameId, teamId) => {
      const allowed = await canInstallCloudGame(gameId, { userId, teamId });
      return isCurrent() && allowed && (await store.rosterRoles(userId)).roles.has(teamId);
    },
    gameCopy: gameId => readGameCopy(gameId),
    removeLibraryGame: (gameId, expectedJson, teamId) => releaseGameCopy(gameId, expectedJson, isCurrent, { userId, teamId }),
    replaceGameCopy: async (gameId, expectedJson) => {
      try {
        if (expectedJson) await captureArchive(expectedJson, 4, `Copy of game ${gameId} replaced when scoring was taken over here (kept untouched)`);
        await releaseGameCopy(gameId, expectedJson, isCurrent);
        return null;
      } catch (e) { return e instanceof Error ? e.message : 'The copy was not replaced.'; }
    },
    ...cloudLibrary(userId, store, isCurrent),
    followOpenGame: (state, source) => isCurrent() && source.userId === userId ? followOpenRef.current(state, source) : Promise.resolve(false),
    removeDiscardedCopy: (gameId, expectedJson, teamId) => removeDiscardedCopy(gameId, expectedJson, { userId, teamId }, isCurrent),
    closeDiscardedGame: (gameId, expectedJson, source, kept) => isCurrent() && source.userId === userId ? closeDiscardedRef.current(gameId, expectedJson, source, kept) : Promise.resolve(false),
    gameTeams: async () => {
      const { rows, bindings } = await readLibraryShelf(await readGameScope(userId, store));
      const teams = new Map<string, { teamId: string; kind: 'cloud' | 'device' }>();
      if (!isCurrent()) return teams;
      for (const r of rows) {
        const teamId = bindings.get(r.gameId);
        if (teamId) teams.set(r.gameId, { teamId, kind: 'cloud' });
        else if (r.deviceTeamId) teams.set(r.gameId, { teamId: r.deviceTeamId, kind: 'device' });
      }
      return teams;
    },
    legacyStarts: () => {
      try {
        return draftsFor(userId)?.list().flatMap(({ teamId, planId, start }) => start
          ? [{ teamId, gameId: start.gameId, prepared: { planId, link: start.link, reason: start.reason } }] : []) ?? [];
      } catch { return []; } // Local storage can be disabled independently of IndexedDB.
    },
    onPreparedStart: ({ teamId, gameId, prepared }) => {
      if (!isCurrent()) return;
      const { link, planId, reason } = prepared;
      try {
        const drafts = draftsFor(userId);
        const prior = drafts?.read(teamId, planId);
        if (!prior?.start || prior.start.gameId === gameId) {
          drafts?.recordStart(teamId, planId, link === 'pending' || link === 'refused' ? { gameId, link, reason } : null, new Date().toISOString());
        }
      } catch { /* The IndexedDB binding remains authoritative. */ }
      setDraftEpoch(n => n + 1);
    },
  }), (what, userId) => {
    if (what === 'teams') void refreshTeams(userId).catch(() => {});
    else if (what === 'games') setGameAccessEpoch(n => n + 1);
  }, BUILD);
  const accountId = cloud?.session?.userId ?? null;
  const signInId = cloud?.session?.signInId;
  const catalogAuth = cloud?.auth;
  const catalogRoute = hash === '#/setup' || hash === '#/rules' ? hash : null;
  useEffect(() => {
    if (!catalogAuth) return;
    const controller = new AbortController(), { signal } = controller;
    const projectUrl = catalogAuth.config.url;
    let request = 0;
    const install = (profiles: LeagueProfile[]) => {
      if (signal.aborted) return;
      setPublishedTemplates(old => mergeProfiles(profiles, old));
    };
    const refresh = async () => {
      const sequence = ++request;
      try {
        const profiles = await readRuleTemplates(catalogAuth, signal);
        if (signal.aborted || sequence !== request) return;
        install(profiles);
        await cacheRuleTemplates(projectUrl, profiles);
      } catch { /* Built-in and cached templates are available offline. */ }
    };
    void cachedRuleTemplates(projectUrl).then(cached => install((cached ?? []).filter(validRuleTemplate))).catch(() => {}).then(refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [catalogAuth, catalogRoute, templateRefresh]);
  const templatePublished = (profile?: LeagueProfile) => {
    if (profile) setPublishedTemplates(old => mergeProfiles([profile], old));
    setTemplateRefresh(value => value + 1);
  };

  const setupAccount = useRef(accountId);
  const currentSetup = setupAccount.current === accountId;
  useEffect(() => {
    if (setupAccount.current === accountId) return;
    setupAccount.current = accountId;
    setBasics(null); setSetupLost(false); setCheckedSetupAccount(undefined);
    setTeamsMessage(''); setPending(null); setDialog(null); setError(''); setInfo('');
  }, [accountId]);
  const membership = cloud?.membership;
  const liveMembership = useRef({ accountId, membership }); liveMembership.current = { accountId, membership };
  /** The newer of this render's membership and the sync engine's, for a write guard that checks the role when it commits. */
  const latestMembership = () => {
    const live = liveMembership.current.accountId === accountId ? liveMembership.current.membership : null;
    const eng = cloud?.engine?.snapshot().membership;
    return eng && (!live || eng.version > live.version) ? eng : live;
  };
  const membershipStamp = membership?.version ? JSON.stringify([[...membership.roles.keys()].sort(), [...membership.seen].sort()]) : '';
  // Acquiring a new role must not clear an in-progress game form. Remount to remove cached roster detail only after access is lost.
  const removedTeamStamp = membership ? JSON.stringify([...membership.seen].filter(teamId => !membership.roles.has(teamId)).sort()) : '';
  const accessStamp = `${accountId ?? 'device'}:${membership ? 'checked' : 'loading'}:${membershipStamp}:${gameAccessEpoch}`;
  const liveAccessStamp = useRef(accessStamp); liveAccessStamp.current = accessStamp;
  // A sync that only adds or replaces game copies bumps the epoch. Keep showing the result checked under the same account and
  // membership while it is re-read, so the screen does not blank out and jump to the top. A changed account or membership still hides it at once.
  const sameAccess = (stamp: string) => stamp === accessStamp || stamp.slice(0, stamp.lastIndexOf(':')) === accessStamp.slice(0, accessStamp.lastIndexOf(':'));
  const visibleShelf = libraryShelf?.userId === accountId && sameAccess(libraryShelf.stamp) ? libraryShelf : null;
  const library = visibleShelf?.rows ?? null;
  const isCurrentAccount = (userId: string | null = accountId) => {
    const live = cloud?.auth.session();
    return (live?.userId ?? null) === userId && (userId !== accountId || live?.signInId === signInId);
  };
  const isCurrentAccess = () => isCurrentAccount() && liveAccessStamp.current === accessStamp;
  const store = cloud?.store ?? privacyStore;
  const gameScope = () => readGameScope(accountId, store);
  const teamCopy = (teamId: string) => teamShelf?.userId === accountId ? teamShelf.copies.find(c => c.team.teamId === teamId) : undefined;
  const unpublishedTeam = (teamId: string) => !!teamCopy(teamId)?.createName && !teamShelf?.known.has(teamId);
  const canReadScopedTeam = (teamId: string) => !!membership && readableTeam(membership, teamId, unpublishedTeam(teamId));
  const canReadScopedGameTeam = (teamId: string) => readableGameTeam(membership, teamId, unpublishedTeam(teamId));
  const teams = useMemo(() => teamShelf?.userId === accountId
    ? teamShelf.teams.filter(t => !teamCopy(t.teamId) || canReadScopedTeam(t.teamId))
    : [], [teamShelf, accountId, membership]);
  const setupReady = !loading && currentSetup && isCurrentAccount() && teamShelf?.userId === accountId && (!accountId || !!membership);
  const setupTeamUnavailable = setupReady && !!basics?.savedTeamId && !teams.some(t => t.teamId === basics.savedTeamId);
  const visibleBasics = setupReady && !setupTeamUnavailable ? basics : null;
  const canShareTeam = (team: Team) => !!accountId && isCurrentAccount() && teamShelf?.userId === accountId
    && !teamCopy(team.teamId) && !teamShelf.known.has(team.teamId);
  const historicalTeamIds = () => store.knownTeamIds();
  const rosterRefresh = useRef(0);
  const readTeams = (userId: string | null) => readRosterShelf(userId, store);
  const refreshTeams = async (userId = accountId) => {
    const seq = ++rosterRefresh.current, shelf = await readTeams(userId);
    if (seq === rosterRefresh.current && isCurrentAccount(userId)) setTeamShelf(shelf);
    return isCurrentAccount(userId) ? shelf : null;
  };
  useEffect(() => { void refreshTeams().catch(() => {}); }, [accountId, membershipStamp, cloud?.snap?.lastSyncAt]);
  // v0.9.1: the league profiles of the cloud teams this account belongs to, read-only from the team data cached on this device (offline too).
  useEffect(() => {
    if (!accountId || !teamShelf || teamShelf.userId !== accountId) { setTeamProfiles(null); return; }
    let cancelled = false;
    const ids = teamShelf.copies.map(c => c.team.teamId).filter(canReadScopedTeam);
    void Promise.all(ids.map(id => store.getTeamCache(accountId, id))).then(cached => {
      if (!cancelled && isCurrentAccount(accountId)) {
        const entries = ids.flatMap((teamId, i) => teamProfilesFrom([cached[i]]).map(profile => ({ teamId, profile })));
        setTeamProfiles({ userId: accountId, list: teamProfilesFrom(cached), entries });
      }
    }).catch(() => { if (!cancelled) setTeamProfiles(null); });
    return () => { cancelled = true; };
  }, [accountId, membershipStamp, cloud?.snap?.lastSyncAt, teamShelf]);
  const currentTemplates = useMemo(() => ruleTemplateChoices(sortProfiles([...SEED_PROFILES, ...publishedTemplates])), [publishedTemplates]);
  const legacyProfiles = useMemo(() => mergeProfiles(deviceProfiles.filter(p => p.savedAt !== undefined || !p.profileId.startsWith('seed-')),
    teamProfiles?.userId === accountId ? teamProfiles.list : []), [deviceProfiles, teamProfiles, accountId]);
  const profiles = useMemo(() => sortProfiles(mergeProfiles(publishedTemplates, mergeProfiles(deviceProfiles, legacyProfiles))),
    [publishedTemplates, deviceProfiles, legacyProfiles]);
  const scheduledProfile = basics?.scheduledPlanId && basics.profileKey
    ? publishedTemplates.find(p => profileKey(p) === basics.profileKey)
      ?? (teamProfiles?.userId === accountId ? teamProfiles.entries : []).find(e => e.teamId === basics.savedTeamId && profileKey(e.profile) === basics.profileKey)?.profile
      ?? profiles.find(p => profileKey(p) === basics.profileKey)
    : undefined;
  const removedSetupTeam = (id: string | undefined) => !!membership && !!id && !!teamCopy(id) && !canReadScopedTeam(id);
  useEffect(() => {
    if (teamShelf?.copies.some(c => removedSetupTeam(c.team.teamId))) setTeamsMessage('');
  }, [membershipStamp]);
  const canEditTeam = (team: Team) => {
    if (!isCurrentAccount() || !teams.some(t => t.teamId === team.teamId)) return false;
    const copy = teamCopy(team.teamId), role = cloud?.engine?.role(team.teamId);
    return !copy ? !role : (!!copy.createName && (role == null || canEditRoster(role)) && !cloud?.snap?.teams.some(t => t.teamId === team.teamId && t.status === 'blocked')) || !!cloud?.engine?.canEditShared(team.teamId);
  };
  const canDeleteTeam = (team: Team) => canEditTeam(team) && !teamCopy(team.teamId);
  const hasTeamScoringRole = (team: Team) => {
    if (!teamCopy(team.teamId)) return true;
    if (!isCurrentAccount()) return false;
    const role = membership?.roles.get(team.teamId) ?? null;
    return teamCapabilities({ role }).score || (role === null && unpublishedTeam(team.teamId));
  };
  const teamStartProblem = (team: Team | undefined): string | null => {
    if (!team || !teamCopy(team.teamId)) return null;
    if (membership?.roles.get(team.teamId) === 'viewer') return 'Your Viewer role can see this schedule. A Scorer can start the game.';
    if (isCurrentAccount() && (unpublishedTeam(team.teamId)
      || teamCapabilities({ role: cloud?.engine?.startRole(team.teamId, membership) }).score)) return null;
    return 'Connect to confirm scoring access for this team before starting a game.';
  };
  const teamCloudText = (team: Team) => {
    if (!teamCopy(team.teamId)) return 'Saved on this device only';
    const sync = cloud?.snap?.teams.find(t => t.teamId === team.teamId);
    if (sync?.updatedAt === team.updatedAt && sync.status !== 'cloud-saved') return TEAM_STATUS_LABEL[sync.status];
    if (sync?.updatedAt === team.updatedAt && sync.status === 'cloud-saved') return 'Cloud Saved';
    return TEAM_STATUS_LABEL[cloud?.snap?.phase === 'offline' ? 'offline' : 'pending'];
  };
  /** v0.9.6: which Account list a team belongs to. Ownership comes from the Server's owned_by via the engine. */
  const teamGroup = (team: Team): TeamGroup => {
    const copy = teamCopy(team.teamId);
    if (!copy) return 'device';
    if (copy.createName) return 'owned'; // a team being put in the cloud by this account
    const sync = cloud?.snap?.teams.find(t => t.teamId === team.teamId);
    return (sync?.isOwner ?? cloud?.engine?.isOwner(team.teamId) ?? false) ? 'owned' : 'member';
  };
  /** v0.9.6: League Admin allocation from account_status. Null until known or when not a League Admin. */
  const allocationLeft = cloud?.snap?.leagueAdmin?.active
    ? Math.max(0, cloud.snap.leagueAdmin.team_quota - cloud.snap.leagueAdmin.owned_count)
    : null;
  const nudge = () => cloud?.engine?.nudge();
  const cloudGame = game ? cloud?.snap?.games.find(g => g.gameId === game.config.id) ?? null : null;
  /** WP-3b: the team's row for the open game, also when this device only follows it (the game index says the copy is the team's). */
  const teamRow = cloudGame?.row ?? (game && cloud?.snap?.index?.get(game.config.id)?.copy === 'following' ? cloud.engine?.gameRow(game.config.id) ?? null : null);
  /** One official scorer per game: on a cloud game this device does not hold, plays cannot be recorded (the server refuses them too). */
  const [gameLink, setGameLink] = useState<{ id: string; stamp: string; binding?: GameTeamBinding; readable: boolean } | null>(null);
  const pendingGameLink = useRef<{ id: string; binding: GameTeamBinding; setup: Basics | null } | null>(null);
  const pendingDeviceTeam = useRef<{ id: string; teamId: string } | null>(null);
  useEffect(() => {
    if (!game) return;
    let cancelled = false;
    const id = game.config.id;
    // An unbound legacy game stays hidden if the sync store recognizes it but has not adopted it yet.
    void gameScope().then(async scope => {
      const binding = await gameTeamBinding(id) ?? (pendingGameLink.current?.id === id ? pendingGameLink.current.binding : undefined);
      if (!cancelled && isCurrentAccess()) setGameLink({ id, stamp: accessStamp, binding, readable: canReadGame(scope, id, binding) });
    }).catch(() => { if (!cancelled && isCurrentAccess()) setGameLink({ id, stamp: accessStamp, readable: false }); });
    return () => { cancelled = true; };
  }, [game?.config.id, accessStamp, bindingStamp]);
  const checkedGame = gameLink?.id === game?.config.id && !!gameLink && sameAccess(gameLink.stamp) ? gameLink : null;
  const pendingBinding = pendingGameLink.current?.id === game?.config.id ? pendingGameLink.current?.binding : undefined;
  const currentGameBinding = checkedGame?.binding ?? pendingBinding;
  const statsGameTeamIds = useMemo(() => {
    const bindings = new Map(visibleShelf?.bindings);
    if (checkedGame?.readable && checkedGame.binding) bindings.set(checkedGame.id, checkedGame.binding.teamId);
    return bindings;
  }, [visibleShelf, checkedGame]);
  const wrongGameAccount = !!currentGameBinding && currentGameBinding.userId !== accountId;
  const checkingGameMembership = !!currentGameBinding && !wrongGameAccount && !membership;
  const restrictedGame = wrongGameAccount || (!!checkedGame && !checkingGameMembership && (!checkedGame.readable || (!!currentGameBinding && !canReadScopedGameTeam(currentGameBinding.teamId))));
  const gameVisible = !loading && !!game && !!checkedGame && !checkingGameMembership && !restrictedGame;
  const roleForGame = currentGameBinding ? membership?.roles.get(currentGameBinding.teamId)
    : cloudGame && cloud?.engine?.role(cloudGame.teamId);
  const notScorer = !gameVisible || currentGameBinding?.upload === false || roleForGame === 'viewer'
    || (!!cloudGame && ((!roleForGame && !!cloudGame.problem) || cloudGame.scorer === 'other-device' || cloudGame.scorer === 'nobody'));
  const notScorerRef = useRef(false); notScorerRef.current = notScorer;
  // D-93: a bare launch returns to Score only while this device scores an unfinished game.
  const scoringHere = !!game && game.view.status !== 'complete' && (!checkedGame ? !restrictedGame && !wrongGameAccount : !notScorer);
  const scorerRole = useScorerRole(cloud?.gateway, cloudGame?.teamId, notScorer && cloudGame?.scorer === 'other-device' ? cloudGame.row?.scorer_user_id : null);
  const [legacySlots, setLegacySlots] = useState<LegacyLoaded[]>([]); const [legacyView, setLegacyView] = useState<LegacyLoaded | null>(null);
  const { now, suspect } = useClock();
  /** D-95 (2), D-102: this device's calendar day; a scheduled game before it lists last as Not started. */
  const today = (() => { const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const route = resolveAppRoute(hash, { hasGame: !!game, hasBasics: !!visibleBasics, hasAccount: !!cloud, signedIn: !!accountId, scoringHere });
  const originHash = typeof window.history.state?.diamondLedgerFromHash === 'string' ? window.history.state.diamondLedgerFromHash as string : '';
  const nav = navFor(route, !!accountId, originHash);
  const accountOpen = route === 'account' || route === 'game/account';
  const gameRoute = route.startsWith('game/');
  const tab = gameRoute && !accountOpen ? route.slice(5) as GameView | 'stats' : null;
  const gamePage = route === 'game-page' ? gamePageFromHash(hash) : null;
  const [showGames, setShowGames] = useState(false);
  useEffect(() => { if (tab !== 'stats') setShowGames(false); }, [tab]);
  const setTab = (view: GameView) => go(`game/${view}`);
  const setupShown = route === 'setup' || route === 'lineup' || (route === 'home' && !accountId && !scoringHere);
  const setupTools = route === 'setup' || route === 'lineup' || route === 'confirm' || route === 'teams' || (route === 'home' && !accountId);
  // Home and the Team_Dashboard are local-first views: teams, plans and the game library
  // are already on this device. Roles come from the last confirmed membership or the sync
  // snapshot; Owner comes from owned_by via isOwner.
  const teamEntry = (team: Team): HomeTeamInput => {
    const copy = teamCopy(team.teamId);
    const synced = cloud?.snap?.teams.find(t => t.teamId === team.teamId);
    const role = cloud?.engine?.role(team.teamId) ?? membership?.roles.get(team.teamId) ?? synced?.role ?? null;
    const isOwner = !!copy?.createName || cloud?.engine?.isOwner(team.teamId) === true || synced?.isOwner === true;
    return { team, role, isOwner, deviceOnly: !copy };
  };
  const homeTeams: HomeTeamInput[] = route === 'home' ? teams.map(teamEntry) : [];
  // D-94 (2), Requirement 21: signed in, in-game Teams shows the game's team on the one team screen, inside the game shell. The team
  // is found by ID: this device's cloud binding, the game index, or the device team chosen at Start. A game with no saved team, and
  // a guest's game (D-94 (1)), keep the team list.
  const inGameTeamId = accountId && tab === 'teams' && game && gameVisible
    ? statsGameTeamIds.get(game.config.id) ?? cloud?.snap?.index?.get(game.config.id)?.teamId
      ?? (library ?? []).find(r => r.gameId === game.config.id)?.deviceTeamId ?? null
    : null;
  const inGameTeam = inGameTeamId ? teams.find(t => t.teamId === inGameTeamId) ?? null : null;
  // Audit M2: the in-game team section is kept in the game/teams history entry, so Back from a Game page opened there returns to the
  // same section; opening the Teams tab again starts on Overview.
  const historySection = (): TeamSection => {
    const kept = window.history.state?.teamSection;
    return (TEAM_SECTIONS as readonly string[]).includes(kept) ? kept as TeamSection : 'overview';
  };
  const [inGameSection, setInGameSectionState] = useState<TeamSection>(historySection);
  useEffect(() => { if (tab === 'teams') setInGameSectionState(historySection()); }, [tab, hash]);
  const setInGameSection = (section: TeamSection) => {
    window.history.replaceState({ ...window.history.state, teamSection: section }, '');
    setInGameSectionState(section);
  };
  const teamRoute = route === 'team' ? teamRouteFromHash(hash) : null;
  const dashboardTeam = teamRoute ? teams.find(t => t.teamId === teamRoute.id) ?? null : inGameTeam;
  const dashboardEntry = (route === 'team' || inGameTeam) && dashboardTeam ? {
    ...teamEntry(dashboardTeam),
    // A team still waiting for its first cloud upload is local-only: keep every local action
    // and no Access section until createName is cleared by completeTeamCreate (Requirement 9.6).
    deviceOnly: !teamCopy(dashboardTeam.teamId) || !!teamCopy(dashboardTeam.teamId)?.createName,
  } : null;
  // seasonView needs replayed games. Replay only on the team route; the open game is added
  // by libraryGames, so a game started here is part of the record immediately.
  // v1.2.1 (#90): team and Home summaries see the open game only when this account may read it (the same check as the
  // scorebook lock), so a same-named device team never shows another account's game after sign-out or an account change.
  const readableGame = gameVisible ? game : null;
  const dashboardGames = useMemo<LibraryGame[]>(
    () => route === 'team' || inGameTeam ? libraryGames(library, readableGame, importBackup).games : [],
    [route, !!inGameTeam, library, readableGame],
  );
  // WP-4 (D-87, D-99): which team a game belongs to, by ID, never by name: this device's cloud team binding (a game it scores or
  // downloaded), the game index (the team record, or the device team chosen at Start), or the library copy's device team.
  const timeOf = useMemo(() => scheduledTimes(teams), [teams]);
  const libraryTeams = useMemo(() => new Map((library ?? []).map(r => [r.gameId, { date: r.date, deviceTeamId: r.deviceTeamId }])), [library]);
  const gameTeamOf = (gameId: string): string | null => statsGameTeamIds.get(gameId) ?? cloud?.snap?.index?.get(gameId)?.teamId
    ?? libraryTeams.get(gameId)?.deviceTeamId ?? (pendingDeviceTeam.current?.id === gameId ? pendingDeviceTeam.current.teamId : null);
  /** D-87: the cloud team a game counts for. Signed out there is none: every game stays on this device, without a season (#121). */
  const cloudTeamOf = (gameId: string): string | null => {
    if (!accountId) return null;
    const bound = statsGameTeamIds.get(gameId), entry = cloud?.snap?.index?.get(gameId);
    return bound ?? (entry && entry.acceptedVersion !== null ? entry.teamId : null);
  };
  // One date lookup for Stats, the team dashboard and the season CSV (#68 review): this device's copy, the team's accepted copy in
  // the sync cache (D-105, also offline after a restart), then the team record's row (the last pull, or the cached record).
  const gameDate = (gameId: string): string | null => libraryTeams.get(gameId)?.date
    ?? (game?.config.id === gameId ? game.config.date : null) ?? acceptedCopies.get(gameId)?.config.date
    ?? cloud?.engine?.gameRow(gameId)?.game_date ?? cloud?.engine?.listedRow(gameId)?.game_date ?? null;
  /** #122 (D-87 (3)): offline, the season is the team record of the last sync, labelled with when this device last read it. */
  const [teamFetched, setTeamFetched] = useState<{ userId: string; times: ReadonlyMap<string, string> } | null>(null);
  const cloudTeamIds = teams.filter(t => !!teamCopy(t.teamId)).map(t => t.teamId).join(',');
  useEffect(() => {
    const engine = cloud?.engine;
    if (!accountId || !engine || !cloudTeamIds) { setTeamFetched(null); return; }
    let cancelled = false;
    const ids = cloudTeamIds.split(',');
    void Promise.all(ids.map(id => engine.teamFetchedAt(id).catch(() => null))).then(times => {
      if (!cancelled) setTeamFetched({ userId: accountId, times: new Map(ids.flatMap((id, i) => times[i] ? [[id, times[i]!] as const] : [])) });
    });
    return () => { cancelled = true; };
  }, [accountId, cloud?.engine, cloudTeamIds, cloud?.snap?.lastSyncAt, cloud?.snap?.phase]);
  const seasonAsOf = (teamId: string): string | null => {
    if (!accountId || cloud?.snap?.phase !== 'offline') return null;
    return (teamFetched?.userId === accountId ? teamFetched.times.get(teamId) : undefined) ?? cloud.snap.lastSyncAt ?? null;
  };
  /** D-105: the team's accepted copies of Final games this device does not keep as they are, read from the sync cache (offline too). */
  const [seasonCopies, setSeasonCopies] = useState<{ userId: string; copies: ReadonlyMap<string, GameState> } | null>(null);
  const seasonFetchKey = accountId ? JSON.stringify(seasonFetches(cloud?.snap?.index)) : '[]';
  useEffect(() => {
    const engine = cloud?.engine, want = JSON.parse(seasonFetchKey) as { gameId: string; version: number }[];
    if (!accountId || !engine || !want.length) { setSeasonCopies(null); return; }
    let cancelled = false;
    void engine.seasonStates(want).then(copies => { if (!cancelled && isCurrentAccount(accountId)) setSeasonCopies({ userId: accountId, copies }); }).catch(() => {});
    return () => { cancelled = true; };
  }, [accountId, cloud?.engine, seasonFetchKey, cloud?.snap?.lastSyncAt]);
  const acceptedCopies = useMemo<ReadonlyMap<string, GameState>>(() => seasonCopies?.userId === accountId ? seasonCopies.copies : new Map(), [seasonCopies, accountId]);
  // Read at call time by Roll Previous Lineup, so its source follows the latest sync without reloading Setup's preview.
  const teamRecord = useRef({ copies: acceptedCopies, index: cloud?.snap?.index }); teamRecord.current = { copies: acceptedCopies, index: cloud?.snap?.index };
  const dashboardSeasonGames = useMemo(() => withAcceptedCopies(dashboardGames, acceptedCopies, { teams, teamOf: gameTeamOf }), [dashboardGames, acceptedCopies, teams]);
  const statsSeasons: StatsSeasons = {
    signedIn: !!accountId, index: accountId ? cloud?.snap?.index : null,
    cloudTeams: accountId ? teams.filter(t => !!teamCopy(t.teamId)).map(t => ({ teamId: t.teamId, name: t.name })) : [],
    cloudTeamOf, dateOf: gameDate, timeOf, asOf: seasonAsOf, copies: acceptedCopies,
  };
  const dashboardOpenGame: DeviceGame | null = (route === 'team' || inGameTeam) && dashboardTeam && readableGame
    && gameTeamOf(readableGame.config.id) === dashboardTeam.teamId
    ? { ...summarize(readableGame), savedAt: '9999' }
    : null;
  /** v1.2.2 (#94): the team of the prepared game open in Setup, for "Edit the plan" (Co-Captain or above, src/sync/permissions.ts). */
  const setupPlanTeam = visibleBasics?.scheduledPlanId ? teams.find(t => t.teamId === visibleBasics.savedTeamId) : undefined;
  /** Requirement 20: opening a team records where it was opened from, so its Back returns there. A section change replaces the
   *  address and keeps that origin, so Back leaves the team screen in one step. */
  const openTeamSection = (teamId: string, section: TeamSection) => goHref(teamHref(teamId, section));
  const changeTeamSection = (teamId: string, section: TeamSection) => replaceHref(teamHref(teamId, section));
  /** Requirement 20.2: opened from a link with no in-app origin, the team screen's Back opens the TEAMS list. */
  const teamBack = () => {
    const target = backTarget(window.history.state?.diamondLedgerFromHash, routeHref('teams'));
    if (target === 'history') window.history.back(); else goHref(target);
  };
  /** D-104: a library game as the lists show it; a reopened team game is in progress until it is Final again. */
  const shown = <T extends LibrarySummary>(s: T): T => shownSummary(s, cloud?.snap?.index?.get(s.gameId));
  /** #82 review (Requirements 7.1, 13.3): the team's live cloud games this device holds no copy of (removed here, or not downloaded
   *  yet), from the team record's rows, so the team's Games can follow them. Final games come from the accepted copies (D-105). */
  const listedLiveGames = (teamId: string): LibrarySummary[] => {
    const out: LibrarySummary[] = [];
    for (const entry of cloud?.snap?.index?.values() ?? []) {
      if (entry.teamId !== teamId || entry.acceptedVersion === null || entry.localPlays !== null || shownLifecycle(entry, false) !== 'live') continue;
      const row = cloud?.engine?.listedRow(entry.gameId);
      if (row) out.push({ gameId: row.id, teamName: '', opponent: row.opponent ?? '', date: row.game_date ?? '', side: row.side === 'home' ? 'home' : 'away',
        status: 'active', us: row.us ?? 0, them: row.them ?? 0, result: 'live', detail: '', statLabel: 'strict' });
    }
    return out;
  };
  const homeGames: DeviceGame[] = route === 'home' ? (library ?? []).filter(row => row.gameId !== game?.config.id).map(shown) : [];
  if (route === 'home' && readableGame) homeGames.push(shown({ ...summarize(readableGame), savedAt: '9999' }));
  // Audit B4 (D-103, D-105): Home lists the same games as the team's Games. A live team game this device holds no copy of (removed
  // here, or not downloaded yet) is In progress with Follow, and a Final of the team record whose accepted plays are in the sync cache
  // is a Recent score, so removing a download never hides a game from Home.
  const homeExtraTeamIds: Record<string, string> = {};
  if (route === 'home' && accountId) {
    const held = new Set(homeGames.map(g => summaryOf(g).gameId));
    for (const t of teams) {
      if (!teamCopy(t.teamId)) continue;
      for (const listed of listedLiveGames(t.teamId)) {
        if (held.has(listed.gameId)) continue;
        held.add(listed.gameId); homeExtraTeamIds[listed.gameId] = t.teamId;
        homeGames.push({ ...listed, teamName: t.name, savedAt: '' });
      }
    }
    for (const [id, state] of acceptedCopies) {
      const teamId = cloud?.snap?.index?.get(id)?.teamId;
      if (held.has(id) || !teamId || !teams.some(t => t.teamId === teamId)) continue;
      held.add(id); homeExtraTeamIds[id] = teamId;
      homeGames.push(shown({ ...summarize(state), savedAt: '' }));
    }
  }
  const homeGameTeamIds: Record<string, string> = {};
  if (route === 'home') {
    for (const g of cloud?.snap?.games ?? []) homeGameTeamIds[g.gameId] = g.teamId;
    Object.assign(homeGameTeamIds, savedGameTeamIds, homeExtraTeamIds);
    if (readableGame && currentGameBinding) homeGameTeamIds[readableGame.config.id] = currentGameBinding.teamId;
  }
  // A team route carries its id and section in the hash, so it cannot be rebuilt from the 'team' route key.
  useEffect(() => {
    if (hash === routeHref('confirm') && checkedSetupAccount !== accountId && !visibleBasics) return;
    if (!loading && route !== 'team' && route !== 'game-page' && hash !== routeHref(route)) go(route, true);
  }, [loading, hash, route, checkedSetupAccount, accountId, visibleBasics]);
  useEffect(() => { if (!loading && setupShown) setSetupMounted(true); }, [loading, setupShown]);
  useEffect(() => { setLegacyView(null); setDialog(null); }, [route]);
  useEffect(() => { if (!accountOpen) setScorerLink(false); }, [accountOpen]);
  const halfKey = game ? `${game.config.id}|${game.view.inning}|${game.view.half}|${game.view.status}` : '';
  useEffect(() => { if (halfKey) window.scrollTo({ top: 0 }); }, [halfKey]);
  const accept = (state: GameState) => { gameRef.current = state; setGame(state); };
  const blockStale = () => { staleRef.current = true; setStale(true); setError(new StaleStorageError().message); };
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try { const result = await loadGame(); if (!cancelled) { revision.current = result.revision; gameRef.current = result.state; setGame(result.state); } }
      catch (e) { if (!cancelled) { setError(e instanceof Error ? e.message : 'Cannot open local storage.'); setSaveStatus('failed'); if (e instanceof CorruptStorageError) { staleRef.current = true; setStale(true); } } }
      try { const stored = await listProfiles(); if (!cancelled) setDeviceProfiles(sortProfiles([...SEED_PROFILES, ...stored])); } catch { /* seeds remain */ }
      try { const q = await loadQuickPrefs(); if (!cancelled) setQuickPrefs(q); } catch { /* remembered selections are optional */ }
      try { const g = await loadGlobals(GLOBAL_DEFAULTS); if (!cancelled) setGlobals(g); } catch { /* defaults */ }
      // Earlier versions' databases are opened read-only (never created, upgraded or written): v0.4 first, then v0.1–v0.3.
      for (const [name, label] of [[V04_DB, 'v0.4 database'], [LEGACY_DB, 'original v0.1–v0.3 database']] as const) {
        try {
          const slot = await readLegacySlot(globalThis.indexedDB, name);
          if (!slot || cancelled) continue;
          const loaded = importAny(slot.json);
          if (loaded.ok && loaded.loaded.kind !== 'v4') {
            const entry: LegacyLoaded = { ...loaded.loaded, json: slot.json, source: `${label} (untouched)` };
            setLegacySlots(old => [...old.filter(x => x.source !== entry.source), entry]);
            await captureArchive(slot.json, loaded.loaded.schema, `${label}, frozen capture`);
          }
        } catch { /* earlier databases are never required */ }
      }
      if (!cancelled) setLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);
  useEffect(() => watchOfflineStatus(setOffline), []);
  const loadPreviousGame = useCallback(async (team: Team, date: string) => {
    const { rows, bindings } = await readLibraryShelf(await gameScope());
    if (!isCurrentAccess()) return null;
    for (const plan of team.scheduledGames ?? []) {
      const id = plan.startedGameId ?? plan.pendingStartGameId;
      if (id && !bindings.has(id)) bindings.set(id, team.teamId);
    }
    // WP-4 (#68 review): the team record decides. Its accepted copies stand in for this device's copies (a removed Final is still a
    // source), and a game the record shows as reopened (live) or discarded is never one (D-104).
    const { copies, index } = teamRecord.current;
    const mine = new Map([...copies].filter(([id]) => index?.get(id)?.teamId === team.teamId));
    return previousFinal(rows, team, date, bindings, { copies: mine, lifecycleOf: id => {
      const entry = index?.get(id);
      return entry && entry.acceptedVersion !== null ? shownLifecycle(entry, true) : null;
    } });
  }, [accessStamp, store]);
  /** v0.8.0 game library: read when Setup or a Stats view shows it (it changes only when a game is saved or removed). */
  const refreshLibrary = async () => {
    try { const shelf = await readLibraryShelf(await gameScope()); if (isCurrentAccess()) setLibraryShelf({ userId: accountId, stamp: accessStamp, ...shelf }); }
    catch { if (isCurrentAccess()) setLibraryShelf({ userId: accountId, stamp: accessStamp, rows: [], bindings: new Map() }); }
  };
  const libraryShown = !loading && (!game || setupTools || tab === 'stats' || route === 'stats' || route === 'home' || route === 'team' || route === 'game-page');
  useEffect(() => { if (libraryShown) void refreshLibrary(); }, [libraryShown, game?.config.id, accessStamp]);
  // Home's Resume permission is local: read each saved game's existing team binding from IndexedDB.
  // The cloud snapshot fills in the same fact when available; neither path blocks rendering.
  useEffect(() => {
    if (route !== 'home') return;
    let cancelled = false;
    const ids = new Set((library ?? []).map(row => row.gameId));
    if (game) ids.add(game.config.id);
    void Promise.all([...ids].map(async id => {
      try {
        const binding = await gameTeamBinding(id);
        return binding ? [id, binding.teamId] as const : null;
      } catch { return null; }
    })).then(rows => {
      if (cancelled) return;
      const next: Record<string, string> = {};
      for (const row of rows) if (row) next[row[0]] = row[1];
      setSavedGameTeamIds(next);
    });
    return () => { cancelled = true; };
  }, [accountId, library, game?.config.id, route]);
  useEffect(() => {
    if ('BroadcastChannel' in window) {
      channel.current = new BroadcastChannel('diamond-ledger-v4-revision');
      channel.current.onmessage = e => { if (typeof e.data?.revision === 'number' && e.data.revision > revision.current) blockStale(); };
    }
    const checkRevision = () => { void loadGame().then(result => { if (result.revision > revision.current) blockStale(); }).catch(() => {}); };
    window.addEventListener('focus', checkRevision);
    return () => { channel.current?.close(); channel.current = null; window.removeEventListener('focus', checkRevision); };
  }, []);
  const persist = async (state: GameState, source?: GameTeamBinding) => {
    setSaveStatus('saving');
    try {
      // The start this save belongs to, read once: D-107 can clear the pending link while the save runs (v1.3.3 review).
      const initial = !source && pendingGameLink.current?.id === state.config.id ? pendingGameLink.current : null;
      const binding = source ?? initial?.binding;
      const existing = await gameTeamBinding(state.config.id), linked = existing ?? binding;
      const scope = source || !linked ? await gameScope() : null;
      const allow = !source && linked ? await localGameWriteGuard(accountId, store, linked, isCurrentAccount, latestMembership) : () => !!scope && isCurrentAccess() && canReadGame(scope, state.config.id, linked) && (!linked || canReadScopedGameTeam(linked.teamId));
      if (!allow()) throw new Error('This account does not have access to change this scorebook.');
      const deviceTeam = pendingDeviceTeam.current?.id === state.config.id ? pendingDeviceTeam.current : null;
      revision.current = source ? await saveCloudGame(state, revision.current, source, accountId, store, allow)
        : await saveGame(state, revision.current, binding ?? existing, allow, deviceTeam?.teamId);
      // D-107 (#144, v1.3.3 review): when the team was kept on this device while this first save ran, saveGame saved the game as the
      // team's device game (and Started its scheduled game) in its transaction. Read back what was stored; the screen follows it.
      const keptHere = !!binding && !existing && !await gameTeamBinding(state.config.id).catch(() => binding);
      if (deviceTeam) pendingDeviceTeam.current = null;
      else if (keptHere && pendingDeviceTeam.current?.id === state.config.id) pendingDeviceTeam.current = null;
      if (binding || deviceTeam) void refreshLibrary();
      if (binding) {
        // This is also the successful Retry-save path. The game and its schedule intent are
        // already durable before the UI projection, sync nudge, or any cloud request.
        if (initial?.setup && isCurrentAccount()) {
          remember(state.config, initial.setup);
          if (binding.prepared) {
            recordPlanStart(binding.teamId, binding.prepared.planId, keptHere ? null : { gameId: state.config.id, link: 'pending' });
            clearSetupSelection();
          }
        }
        pendingGameLink.current = null;
        if (keptHere) { setGameLink({ id: state.config.id, stamp: liveAccessStamp.current, readable: true }); void refreshTeams().catch(() => {}); }
        // The stamp is read live: this save started from an earlier render, and membership can change while it runs (a team just created, a role arriving).
        // A stamp from that earlier render would hide the scorebook behind "Opening scorebook…" until something else changed.
        else setGameLink({ id: state.config.id, stamp: liveAccessStamp.current, binding: existing && binding.upload !== true ? existing : binding, readable: true });
      }
      setSaveStatus('saved'); channel.current?.postMessage({ revision: revision.current }); nudge(); return true; }
    catch (e) {
      setSaveStatus('failed'); setError(e instanceof Error ? e.message : 'Game NOT saved. Export a backup now.');
      if (e instanceof StaleStorageError) blockStale();
      if (e instanceof CorruptStorageError) { staleRef.current = true; setStale(true); }
      return false;
    }
  };
  /** #98: sync found a newer accepted version of the open game on a device that does not score it. Write it in place only when the
   *  same game is still open and unchanged, nothing is saving, the new copy keeps every play of the open copy, and the copy's own
   *  team binding matches. The write goes through persist (the scoring slot's revision check) and never changes the view. */
  followOpenRef.current = async (state, source) => {
    const current = gameRef.current;
    if (!current || current.config.id !== state.config.id || staleRef.current || saves.current.pending || pendingWritesRef.current > 0
      || !isCurrentAccount() || source.userId !== accountId) return false;
    if (state.events.length <= current.events.length || !keepsHistory(current, state)) return false;
    const binding = await gameTeamBinding(state.config.id);
    if (!binding || binding.userId !== source.userId || binding.teamId !== source.teamId) return false;
    const token = busyRef.current.acquire(); if (!token) return false;
    try {
      if (gameRef.current !== current || saves.current.pending || !isCurrentAccount()) return false;
      if (!await persist(state, binding) || !isCurrentAccount()) return false;
      accept(state); return true;
    } finally { if (busyRef.current.release(token)) setBusy(false); }
  };
  /** D-77 (#47, WP-3b): sync found that the team discarded the open game. Close it only when the same game is still open, its saved
   *  copy is the one sync checked, nothing is saving and the binding matches; then empty the slot through persistence.ts (the
   *  revision check) and say why. Plays the cloud lacks were already kept as a Conflict (`kept`). Anything else: nothing changes. */
  keptOnDeviceRef.current = (userId, teamId, name, gameIds, planIds) => {
    if (!isCurrentAccount(userId)) return;
    // A start for this team that has not saved yet (its first save failed) saves as the team's device game on Retry; a save already
    // running resolves this in saveGame's transaction (v1.3.3 review).
    const link = pendingGameLink.current;
    if (link && (gameIds.includes(link.id) || (link.binding.userId === userId && link.binding.teamId === teamId))) {
      pendingGameLink.current = null;
      if (!gameIds.includes(link.id)) pendingDeviceTeam.current = { id: link.id, teamId };
    }
    // Its scheduled games are Started with their games now, as a device start records them, so their Setup receipts are done.
    for (const planId of planIds) recordPlanStart(teamId, planId, null);
    setBindingStamp(n => n + 1);
    void refreshTeams().catch(() => {}); void refreshLibrary();
    setInfo(`${name} is saved on this device only. League Admins create cloud teams.`);
  };
  closeDiscardedRef.current = async (gameId, expectedJson, source, kept) => {
    const current = gameRef.current;
    if (!current || current.config.id !== gameId || staleRef.current || saves.current.pending || pendingWritesRef.current > 0
      || !isCurrentAccount() || source.userId !== accountId || backupJson(current) !== expectedJson) return false;
    const binding = await gameTeamBinding(gameId);
    if (!binding || binding.userId !== source.userId || binding.teamId !== source.teamId) return false;
    const token = busyRef.current.acquire(); if (!token) return false;
    try {
      if (gameRef.current !== current || saves.current.pending || !isCurrentAccount()) return false;
      // One transaction checks the slot (this game, this revision, these bytes, this team) and deletes it, so a play another tab
      // saved meanwhile, or another game it opened, is never removed (WP-3b review).
      const cleared = await closeDiscardedSlot(gameId, revision.current, expectedJson, binding, () => isCurrentAccount() && gameRef.current === current);
      revision.current = cleared; gameRef.current = null; setGame(null); setPending(null); setDialog(null); setSavedPlay(null); setBasics(null);
      channel.current?.postMessage({ revision: cleared });
      await refreshLibrary();
      setError('');
      setInfo(kept
        ? 'This game was discarded for the team, so it was closed on this device. Its plays that were not in the cloud are kept under Account & sync → Conflicts.'
        : 'This game was discarded for the team, so it was closed and removed from this device. A Captain can restore it.');
      return true;
    } catch (e) {
      if (e instanceof StaleStorageError) blockStale();
      return false;
    } finally { if (busyRef.current.release(token)) setBusy(false); }
  };
  const saveContext = () => ({
    lock: busyRef.current, getCurrent: () => gameRef.current, isStale: () => staleRef.current,
    // Keep the exact accepted state for retry/backup, but project it only after the local write settles.
    accept: (state: GameState) => { gameRef.current = state; },
    persist: async (state: GameState) => {
      try { return await persist(state); }
      finally { if (gameRef.current === state) setGame(state); }
    },
    error: setError, busy: setBusy,
  });
  const run = async (action: Action, eventId = id()): Promise<boolean> => {
    if (notScorerRef.current || !isCurrentAccount()) { setError('Scoring is read-only here. Check the team role and the account that started the game.'); return false; }
    setInfo('');
    const ok = await saves.current.submit(saveContext(), action, eventId, gameRef.current?.version ?? 0, new Date().toISOString());
    // The saved bar (with Undo / Edit) follows scoring units; half changes and settings do not push the next half's buttons down.
    if (ok) setSavedPlay(['undo', 'endHalf', 'opponentMode', 'timer', 'substitute', 'availability', 'fenceReconcile', 'opponentRunsCorrection', 'statResolve', 'endGame'].includes(action.type) ? null : eventId);
    return ok;
  };
  /** Remember the selections behind a started game (v0.6 quick setup). Teams and league profiles are never written here. */
  const remember = (config: GameConfig, b: Basics) => {
    const prefs: QuickPrefs = { teamId: b.savedTeamId ?? '', lineupChoice: b.lineupChoice ?? 'default', profileKey: `${config.league.profileId}@${config.league.profileVersion}`, side: b.side, innings: 7, runCap: 5, openLastInning: false, coed: false };
    setQuickPrefs(prefs); void saveQuickPrefs(prefs).catch(() => { /* only a convenience: the game itself is saved */ });
  };
  // ---- v1.2.2 (WP-2): a prepared game starts once, as prepared (#94), with a local Setup draft (#60, D-82) ----
  const setupDrafts = useMemo(() => draftsFor(accountId), [accountId]);
  const clearSetupSelection = () => {
    if (!isCurrentAccount()) return;
    try { setupDrafts?.select(null); } catch { /* device storage unavailable */ }
  };
  const nowIso = () => new Date().toISOString();
  /** What became of a start from this plan on this device; null forgets it (linked, or started elsewhere). */
  const recordPlanStart = (teamId: string, planId: string, start: PlanStart | null) => {
    try { setupDrafts?.recordStart(teamId, planId, start, nowIso()); } catch { /* device storage unavailable */ }
    setDraftEpoch(n => n + 1);
  };
  /** A game this device holds (the open game or a library copy). Unknown while the library loads: treated as held. */
  const holdsGame = (gameId: string) => gameRef.current?.config.id === gameId || !library || library.some(row => row.gameId === gameId);
  /** A game already started from this plan on this device: the plan is not offered for a second start while it exists. */
  const planStartFor = (team: Pick<Team, 'teamId'>, plan: ScheduledPlan): PlanStart | null => {
    if (plan.status !== 'scheduled' || plan.deletedAt) return null;
    const bound = cloud?.snap?.games.find(g => g.teamId === team.teamId && g.prepared?.planId === plan.id && g.prepared.link !== 'detached');
    if (bound?.prepared) {
      const { link, reason } = bound.prepared;
      return link === 'refused' || link === 'conflict'
        ? { gameId: bound.gameId, link: 'refused', reason } : { gameId: bound.gameId, link: 'pending' };
    }
    let recorded: PlanStart | null = null;
    try { recorded = setupDrafts?.read(team.teamId, plan.id)?.start ?? null; } catch { /* no record */ }
    if (recorded && cloud?.snap?.games.some(g => g.gameId === recorded?.gameId && g.prepared?.link === 'detached')) recorded = null;
    return planStartState(plan, recorded, holdsGame);
  };
  void draftEpoch;
  /** A device plan has its own saved game even when no cloud sync engine is running. */
  const linkedGame = (gameId: string) => {
    const saved = library?.find(row => row.gameId === gameId && row.deviceTeamId);
    if (saved?.deviceTeamId) {
      const status = readableGame?.config.id === gameId ? readableGame.view.status : saved.status;
      return { teamId: saved.deviceTeamId, lifecycle: status === 'complete' ? 'final' as const : 'live' as const };
    }
    const entry = cloud?.snap?.index?.get(gameId) ?? null;
    if (!entry) return null;
    // D-104: the Started card and Final games read the same shown lifecycle.
    const local = readableGame?.config.id === gameId ? readableGame.view.status : library?.find(row => row.gameId === gameId)?.status;
    return { ...entry, lifecycle: shownLifecycle(entry, local === 'complete') };
  };
  /** Keep a prepared setup as a local draft with the saved team it began from (#60). Never after its game started. */
  const keepSetupDraft = (b: Basics) => {
    const teamId = b.savedTeamId, planId = b.scheduledPlanId;
    if (!teamId || !planId || !setupReady || !teams.some(t => t.teamId === teamId)) return;
    try {
      const existing = setupDrafts?.read(teamId, planId);
      const baseline = existing?.draft?.baseline ?? teams.find(t => t.teamId === teamId);
      if (!baseline || existing?.start) return;
      setupDrafts?.saveDraft(teamId, planId, baseline, b, nowIso());
    } catch { /* the setup stays in memory; a refresh then says it was lost */ }
  };
  /** v0.9.5 (SK-10): link the local game to its prepared plan, or remember the link for the next sync when offline. */
  const changePlan = async (teamId: string, planId: string, change: (plan: ScheduledPlan) => ScheduledPlan) => {
    const team = teams.find(t => t.teamId === teamId);
    if (!team) return false;
    const next = { ...team, scheduledGames: (team.scheduledGames ?? []).map(p => p.id === planId ? change(p) : p) };
    const saved = await saveTeamRecord(next, false, team);
    if (saved) await refreshTeams();
    return saved;
  };
  /** Only device-only plans are linked here. Cloud starts run in the normal sync round. */
  const linkDevicePlan = async (teamId: string, planId: string, gameId: string) => {
    if (await changePlan(teamId, planId, p => ({ ...p, status: 'started', startedGameId: gameId, pendingStartGameId: undefined }))) recordPlanStart(teamId, planId, null);
  };
  const retryPlanLink = async (team: Team, plan: ScheduledPlan) => {
    const begun = planStartFor(team, plan);
    if (!begun) return;
    if (!teamCopy(team.teamId)) return linkDevicePlan(team.teamId, plan.id, begun.gameId);
    try {
      const why = await cloud?.engine?.resolvePreparedStart(begun.gameId, 'retry');
      if (isCurrentAccount()) setError(why === undefined ? 'Connect to retry the link.' : why ?? '');
    } catch (e) { if (isCurrentAccount()) setError(e instanceof Error ? e.message : 'The game could not be linked.'); }
  };
  const start = async (config: GameConfig, from: Basics | null) => {
    if (staleRef.current || saves.current.pending) return;
    const token = busyRef.current.acquire(); if (!token) return;
    setBusy(true);
    let openInstead: string | null = null;
    await (async () => { try {
      const teamId = from?.savedTeamId;
      if (!isCurrentAccount() || (teamId && !teams.some(t => t.teamId === teamId))) { setError('The selected team is no longer available. Go back and select a team.'); return; }
      // v1.2.2 (#94): a prepared game starts once, and only as prepared (the server requires the plan's opponent, date and side).
      const planTeam = from?.scheduledPlanId ? teams.find(t => t.teamId === teamId) : undefined;
      const plan = from?.scheduledPlanId ? planTeam?.scheduledGames?.find(p => p.id === from.scheduledPlanId) : undefined;
      if (from?.scheduledPlanId) {
        if (!planTeam || !plan || plan.status !== 'scheduled' || plan.deletedAt) { setError('This scheduled game can no longer be started here. Choose Start as an unscheduled game, or open it from the team’s schedule.'); return; }
        if (planStartFor(planTeam, plan)) { setError('A game was already started from this scheduled game on this device. Open it from the team’s schedule.'); return; }
        const wrong = identityMismatches({ savedTeamId: teamId, opponent: config.opponent, date: config.date, side: config.side }, planTeam, plan);
        if (wrong.length) { setError(`This game no longer matches its scheduled game (${wrong.map(f => IDENTITY_LABEL[f]).join(', ')}). Start it as an unscheduled game, or edit the scheduled game.`); return; }
      }
      const copy = teamId && teamCopy(teamId);
      if (copy && accountId) {
        const engine = cloud?.engine;
        const pending = copy.createName && !(await cloud!.store.getRecords(accountId, copy.team.teamId)).size;
        if ((!pending || engine?.role(copy.team.teamId) === 'viewer') && !await engine?.verifyTeamStart(copy.team.teamId)) { setError('This team is read-only here. Connect to confirm your scoring access, or select a device-only team.'); return; }
        if (!isCurrentAccount()) return;
        // v0.9.4 (B-101, D-26): the team already has an active game on this date against this opponent: warn and offer it (never block).
        const twin = engine?.duplicates(copy.team.teamId, config.date, config.opponent, config.id)[0];
        if (twin) {
          const checked = engine?.lastChecked ? ` (cloud list checked ${new Date(engine.lastChecked).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })})` : '';
          if (window.confirm(`${copy.team.name} already has a game in progress against ${twin.opponent || config.opponent} on ${config.date}${checked}.\n\nOK: open that game.\nCancel: choose next whether to start a second game.`)) { openInstead = twin.id; return; }
          if (!window.confirm('Start a second game against the same opponent on the same day?')) return;
        }
      }
      const result = createGame(config); if (!result.ok) { setError(result.error.message); return; }
      const binding: GameTeamBinding | undefined = copy && accountId
        ? { userId: accountId, teamId: copy.team.teamId, ...(plan ? { prepared: { planId: plan.id, link: 'pending' } } : {}) }
        : undefined;
      pendingGameLink.current = binding ? { id: config.id, binding, setup: from } : null;
      pendingDeviceTeam.current = teamId && !copy ? { id: config.id, teamId } : null;
      setError(''); accept(result.state); setBasics(null); setSetupMounted(false); setPending(null); setDialog(null); setSavedPlay(null); setTab('score');
      if (await persist(result.state) && from && !binding) {
        remember(config, from);
        if (plan && teamId) {
          recordPlanStart(teamId, plan.id, { gameId: config.id, link: 'pending' });
          clearSetupSelection();
          await linkDevicePlan(teamId, plan.id, config.id);
        }
      }
    }
    finally { if (busyRef.current.release(token)) setBusy(false); } })();   // v0.9.4: a return inside ends only this block, so "open that game" below still runs
    if (openInstead) {
      const id: string = openInstead;
      // The game this device is already scoring is simply shown; a teammate's game opens from the cloud (read-only until claimed).
      if (gameRef.current?.config.id === id) { setError(''); setTab('score'); return; }
      try { await openLatest(id, 'That game was not opened. You can find it under More → Account & sync.'); }
      catch (e) { setError(e instanceof Error ? e.message : 'That game could not be opened.'); }
    }
  };
  const pickPlay = (outcome: Outcome, options: { umpireOverride?: boolean; elected?: boolean } = {}) => {
    if (!gameRef.current || busyRef.current.locked || staleRef.current || saves.current.pending || saveStatus === 'failed') return;
    try {
      const eventId = id(); const proposal = proposePlay(gameRef.current, outcome, eventId, options);
      if (shouldReviewPlay(proposal)) setPending({ proposal, eventId, version: gameRef.current.version, before: gameRef.current });
      else void run(confirmationAction(proposal), eventId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Cannot propose this play.'); }
  };
  /** v0.8.1: HR(F) over the fence limit. The league rule "over-limit fence HR = out" records the out in one tap (Undo is there for a mis-tap);
   *  otherwise Review opens on the umpire's ruling, as More → Over-limit fence ball did before. */
  const overLimit = () => {
    const current = gameRef.current;
    if (!current || busyRef.current.locked || staleRef.current || saves.current.pending || saveStatus === 'failed') return;
    const tap = fenceTap(current);
    if (tap.kind === 'umpire') { pickPlay('XFR'); return; }
    if (tap.kind !== 'out') return;
    try { const eventId = id(); void run(overLimitOut(current, eventId), eventId); }
    catch (e) { setError(e instanceof Error ? e.message : 'Cannot record the over-limit out.'); }
  };
  const retry = async (): Promise<boolean> => {
    if (!gameRef.current || staleRef.current || !isCurrentAccount()) return false;
    if (saves.current.pending) { const saved = saves.current.pending; const ok = await saves.current.retry(saveContext()); if (ok) { const last = saved.state.events.at(-1)?.action.type; if (last === 'play' || last === 'group') setSavedPlay(saved.eventId); setPending(null); } return ok; }
    const token = busyRef.current.acquire(); if (!token) return false;
    setBusy(true); setError('');
    try { return await persist(gameRef.current); } finally { if (busyRef.current.release(token)) setBusy(false); }
  };
  /** Edit the latest saved play: Review opens on the state before it, pre-filled with everything recorded; Save writes undo + replacement as ONE save; Cancel changes nothing. */
  const editSaved = (unitId: string) => {
    const current = gameRef.current; if (!current || busyRef.current.locked || staleRef.current || saves.current.pending) return;
    const event = current.events.find(e => e.id === unitId);
    if (!event || event.action.type !== 'play' || latestActiveEvent(current)?.id !== unitId) return;
    const before = transition(current, { type: 'undo', targetId: unitId, eventId: id(), expectedVersion: current.version, at: new Date().toISOString() });
    if (!before.ok) { setError(before.error.message); return; }
    try {
      const saved = event.action, eventId = id();
      const proposal = proposePlay(before.state, saved.outcome, eventId, { ...(saved.caughtKind ? { caught: saved.caughtKind } : {}), ...(saved.elected ? { elected: saved.elected } : {}), ...(saved.umpireOverride !== undefined ? { umpireOverride: true } : {}) });
      setPending({ proposal, eventId, version: before.state.version, before: before.state, editOf: { id: unitId, action: saved } });
    } catch (e) { setError(e instanceof Error ? e.message : 'Cannot edit this play.'); }
  };
  const replacePlay = async (unitId: string, action: Action, eventId: string): Promise<boolean> => {
    if (notScorerRef.current || !isCurrentAccount()) return false;
    setInfo('');
    const ok = await saves.current.submitMany(saveContext(), [{ action: { type: 'undo', targetId: unitId }, eventId: id() }, { action, eventId }], gameRef.current?.version ?? 0, new Date().toISOString());
    if (ok) setSavedPlay(eventId);
    return ok;
  };
  const openLegacy = async (loaded: ReadOnlyLoaded, json: string) => { setLegacyView({ ...loaded, json, source: 'restored file' }); try { await captureArchive(json, loaded.schema, 'restored backup file'); } catch { /* view still works */ } };
  /** v0.8.0: a backup of a game already in the library that does not continue the saved copy (an older or different version) would
   *  replace plays this device has. Ask first. The game being replaced in the active slot is covered by the replace prompt instead. */
  const confirmLibraryCopy = async (incoming: GameState): Promise<boolean> => {
    if (!await mayReadGame(accountId, store, incoming.config.id, isCurrentAccount)) { setError('This game belongs to another account. Nothing was replaced.'); return false; }
    if (incoming.config.id === gameRef.current?.config.id) return true;
    let saved: LibraryRecord | undefined;
    try { saved = (await listLibrary(await gameScope())).find(r => r.gameId === incoming.config.id); } catch { return false; }
    if (!isCurrentAccess()) return false;
    if (!saved) return true;
    let events: { id: string }[] = [];
    try { events = JSON.parse(saved.json).events ?? []; } catch { return true; }
    if (isContinuation(events, incoming.events)) return true;
    return window.confirm(`This file is not the latest copy of ${matchup(saved)} (${saved.date}). The copy in Stats → Games has ${events.length} recorded events${saved.status === 'complete' ? ' and is final' : ''}; the file has ${incoming.events.length}. Restoring replaces that copy. Cancel, then download it from Stats → Games first if you may need it. Restore this file anyway?`);
  };
  /** D-77 (WP-3b): the team discarded this game (the game index, from the team list this device last read). */
  const teamDiscarded = (gameId: string) => (cloud?.engine?.snapshot() ?? cloud?.snap)?.index?.get(gameId)?.lifecycle === 'discarded';
  const restore = (file: File | undefined) => {
    let resumeCurrent: GameState | null = null;
    const sameRouteAndAccess = () => isCurrentAccess() && window.location.hash === routeHref(route);
    return restoreFile(file, {
      lock: busyRef.current, isStale: () => staleRef.current || !!saves.current.pending, getCurrent: () => gameRef.current,
      confirmReplace: incoming => {
        if (teamDiscarded(incoming.config.id)) { setError(DISCARDED_FILE); return false; }
        const current = gameRef.current;
        if (!gameRoute && gameVisible && saveStatus === 'saved' && sameRouteAndAccess() && current?.config.id === incoming.config.id && backupJson(current) === backupJson(incoming)) {
          resumeCurrent = current;
          return true;
        }
        return window.confirm(incoming.config.id === current?.config.id
          ? 'Replace the game in progress? This file is a copy of the same game: the game, and its copy in Stats → Games, become the file’s version. Save a game file first (Game ⋯) if you need the current one.'
          : 'Replace the game in progress? It stays in Stats → Games.');
      },
      confirmLibrary: async incoming => {
        if (teamDiscarded(incoming.config.id)) { setError(DISCARDED_FILE); return false; }
        if (!resumeCurrent) return confirmLibraryCopy(incoming);
        const saved = await loadGame();
        if (saved.revision !== revision.current || !saved.state || backupJson(saved.state) !== backupJson(incoming)) throw new StaleStorageError();
        return await confirmLibraryCopy(incoming) && sameRouteAndAccess() && gameRef.current === resumeCurrent;
      },
      accept: state => { if (!resumeCurrent) accept(state); setPending(null); setDialog(null); setSavedPlay(null); setBasics(null); setSetupMounted(false); setTab('score'); },
      persist: async state => { if (!resumeCurrent) await persist(state); },
      openLegacy, error: setError, busy: setBusy,
    });
  };
  const storageFailure = (e: unknown, fallback: string) => { setTeamsMessage(''); setError(e instanceof Error ? e.message : fallback); return false; };
  const saveTeamRecord = async (team: Team, isNew: boolean, expected: Team | null) => trackWrite(async () => {
    if (updateLockRef.current) return false;
    try {
      const copy = teamCopy(team.teamId);
      if (!isCurrentAccount() || (!isNew && (!expected || !canEditTeam(team)))) throw new Error('This roster is read-only or the account changed. Nothing was saved.');
      const known = await historicalTeamIds();
      if (!isNew && copy) {
        const engine = cloud?.engine;
        const unpublished = copy.createName && !known.has(team.teamId) && !engine?.role(team.teamId);
        if (!unpublished && !await engine?.verifyRosterEdit(team.teamId)) throw new Error('This roster is read-only until your editing access can be verified. Nothing was saved.');
      }
      const allow = () => isCurrentAccount() && (isNew || canEditTeam(team));
      // #131 (audit B1): the Server's answer decides, asked now when it has not loaded yet. A Standard User creates a Device_Team: no
      // account copy, so no cloud intent and no request the Server would refuse. With no answer (offline) the team keeps its cloud
      // intent, as before, so a League Admin's team uploads on reconnect; the Server still decides (D-45).
      const canCreate = isNew && accountId ? (cloud?.engine ? await cloud.engine.canCreateTeamsNow() : cloud?.snap?.canCreateTeams ?? null) : null;
      const creator = isNew && accountId && !newTeamInCloud(canCreate) ? null : accountId;
      const ok = await writeScopedTeam(team, isNew ? { kind: 'create', userId: creator, allow } : { kind: 'edit', userId: accountId, expected: expected!, allow }, known);
      if (!ok) throw new Error('The team changed while you were editing, or access could not be verified. Nothing was overwritten.');
      await refreshTeams().catch(() => {});
      if (isCurrentAccount()) {
        setError(''); setTeamsMessage(CLOUD ? `Saved ${team.name} on this device.` : `Saved ${team.name}.`); nudge();
      }
      return true;
    } catch (e) {
      if (isCurrentAccount()) await refreshTeams().catch(() => {});
      return isCurrentAccount() ? storageFailure(e, 'Team not saved.') : false;
    }
  });
  const deleteTeamRecord = async (team: Team) => {
    try {
      if (!canDeleteTeam(team) || !await deleteDeviceTeam(team, await historicalTeamIds(), isCurrentAccount)) throw new Error('Only an unchanged device-only team can be deleted here.');
      await refreshTeams(); setError(''); setTeamsMessage(`Deleted ${team.name}.`); return true;
    } catch (e) { return storageFailure(e, 'Team not deleted.'); }
  };
  const exportTeams = async () => {
    try { const { teams, copies } = await readTeams(accountId); if (isCurrentAccount()) download('diamond-ledger-teams.json', teamsExportJson(teams.filter(t => !copies.some(c => c.team.teamId === t.teamId) || canReadScopedTeam(t.teamId)), new Date().toISOString()), 'application/json'); }
    catch (e) { storageFailure(e, 'Teams not exported.'); }
  };
  /** Resolves to the outcome sentence, shown on TEAMS (guests) or Account (signed in, D-94 (5)); null when nothing was imported. */
  const importTeamsFile = async (file: File | undefined): Promise<string | null> => {
    if (!file) return null;
    try {
      const parsed = parseTeamsImport(await file.text());
      if (!parsed.ok) throw new Error(parsed.error);
      const plan = CLOUD ? await importDeviceTeams(parsed.teams, await historicalTeamIds(), isCurrentAccount) : await importTeams(parsed.teams);
      await refreshTeams(); setError('');
      const outcome = `Imported ${plan.added} new, updated ${plan.updated}, left ${plan.unchanged} unchanged.`;
      setTeamsMessage(outcome); return outcome;
    } catch (e) { storageFailure(e, 'Teams not imported.'); return null; }
  };
  /** #84 (WP-3b): what Discard offers for one game copy on this device, from the Server's facts through the mirror
   *  (src/sync/permissions.ts). Stats → Games, the post-game box score and Game ⋯ all read this one answer. A followed (downloaded)
   *  copy reads its team row from the game index, so its Captain, Co-Captain or scorer is offered the team-wide discard too (#46). */
  const discardFor = (gameId: string): GameDiscard & { row: CloudGameRow | null; teamWhenOnline: boolean } => {
    const snap = cloud?.engine?.snapshot() ?? cloud?.snap;
    const synced = snap?.games.find(g => g.gameId === gameId), entry = snap?.index?.get(gameId);
    const row = synced?.row ?? (entry?.teamId && entry.copy !== 'device-only' ? cloud?.engine?.gameRow(gameId) ?? null : null);
    const teamId = synced?.teamId ?? row?.team_id ?? null;
    const conflict = !!synced?.conflict || !!snap?.conflicts.some(c => c.gameId === gameId || conflictLocalGameId(c) === gameId);
    const input = { role: teamId ? cloud?.engine?.role(teamId) : null, row, userId: cloud?.session?.userId,
      unsent: Math.max(synced?.unsynced ?? 0, entry?.unsent ?? 0), awaitingLink: awaitingLink(synced?.prepared), conflict };
    return { ...gameDiscard({ ...input, online: !!snap && snap.phase !== 'offline' && navigator.onLine !== false }), row,
      teamWhenOnline: gameDiscard({ ...input, online: true }).team };
  };
  /** v0.8.1 Discard: deletes a game from this device after one confirmation — a past game, the game in progress or a finished one.
   *  It never counts in season stats again. Another tab that still shows it becomes read-only (it would otherwise save it back).
   *  v1.2.5 (D-77): a team-wide discard also reaches every other device at its next sync, and a restore brings it back everywhere. */
  const discard = async (gameId: string, label: string, reach: 'choose' | 'device' = 'choose'): Promise<boolean> => {
    const activeId = gameRef.current?.config.id, active = activeId === gameId;
    const stats = route === 'stats' || tab === 'stats';
    const viewingGamePage = route === 'game-page' && gamePageId === gameId;
    // #84: the box score shown after the game ends offers the same Discard as Stats → Games and Game ⋯.
    const finalBox = active && tab === 'box-score' && gameRef.current?.view.status !== 'active';
    const stillCurrent = () => isCurrentAccess() && !staleRef.current && !saves.current.pending && (viewingGamePage || window.location.hash === routeHref(route)) && gameRef.current?.config.id === activeId;
    if (busyRef.current.locked || !stillCurrent() || (!viewingGamePage && (active ? !gameVisible || (!stats && !finalBox && (tab === null || dialog !== 'controls')) : !stats || !library?.some(row => row.gameId === gameId)))) return false;
    const blocked = () => {
      const why = discardFor(gameId).reason;
      if (why) setError(why);
      return !!why;
    };
    if (blocked()) return false;
    const token = busyRef.current.acquire(); if (!token) return false;
    let cloudDone = false;
    try {
      // v0.9.4 (B-101, D-25): a Captain, Co-Captain or the game's scorer may also discard it for the whole team (soft; the Captain can restore it).
      const offer = discardFor(gameId), row = offer.row;
      // #82 review: "Remove from this device" (reach 'device') asks only about this device; the team-wide choice is "Discard for the team".
      const forTeam = reach === 'choose' && !!row && !row.discarded_at && offer.team;
      const needsConnection = reach === 'choose' && !!row && !row.discarded_at && !offer.team && offer.teamWhenOnline;
      const noDownload = viewingGamePage && gamePageCopy === 'not-here';
      let teamWide = false;
      if (forTeam) {
        const fallback = noDownload ? '' : '\nCancel: choose next whether to remove it from this device only.';
        teamWide = window.confirm(`Discard ${label} for the whole team?\n\nOK: it is marked discarded in the cloud and leaves every teammate's device at their next sync. A copy with plays not in the cloud is kept there as a Conflict first. The Captain can restore it.${fallback}`);
      }
      if (noDownload && !teamWide) return false;
      // D-105: removing a team game's copy frees storage only; the game stays in the team's games and, once Final, in its season.
      const deviceOnly = row
        ? row.discarded_at
          ? `Remove ${label} from this device only? It is deleted from this device. It is already discarded for the team.`
          : `Remove ${label} from this device only? This device's copy is deleted. The game stays in the cloud for the team, in the team's Games and, once it is Final, in the team's season.${needsConnection ? ' (Discarding it for the whole team needs a connection.)' : ''}`
        : `Discard ${label}? It is deleted from this device and is not counted in your stats. This cannot be undone.`;
      if (!teamWide && !window.confirm(deviceOnly)) return false;
      setBusy(true);
      const binding = await gameTeamBinding(gameId), scope = await gameScope();
      const target = await discardTarget(scope, gameId, binding, teamWide ? row!.team_id : null);
      if (!stillCurrent()) return false;
      const sameBinding = !active || (binding?.userId === currentGameBinding?.userId && binding?.teamId === currentGameBinding?.teamId);
      if (!sameBinding || !target || (active && target === 'cloud-only')) { setError('The game or your access changed. Check it and try again.'); return false; }
      if (blocked()) return false;
      if (teamWide) {
        if (!discardFor(gameId).team) { setError('Check your connection and team access, then try again.'); return false; }
        const why = await cloud!.engine!.discardForTeam(gameId); if (why) { setError(why); return false; }
        cloudDone = true;
        if (!stillCurrent()) { setError(`Discarded ${label} for the team. It leaves this device at the next sync.`); return false; }
      }
      const remove = () => {
        if (!stillCurrent() || blocked()) throw new Error('The game or your access changed. Check it and try again.');
        return discardGame(gameId, revision.current, stillCurrent);
      };
      const engine = cloud?.engine;
      // A downloaded Final may have a binding even when it has no row in the sync snapshot.
      const shared = !!binding || !!row;
      if (shared && !engine) { setError('Account & sync is still opening. Try removing this game again.'); return false; }
      // D-77: after a team discard the copy goes without a device-removal mark, so a restore brings it back here too. Removing a copy
      // from this device only keeps its mark, so sync does not download it again.
      const cleared = target === 'cloud-only' ? null
        : shared && engine ? await (teamWide ? engine.removeDiscarded(gameId, remove) : engine.removeHere(gameId, remove)) : await remove();
      if (cleared !== null) {
        revision.current = cleared; gameRef.current = null; setGame(null); setPending(null); setDialog(null); setSavedPlay(null); setBasics(null); go('setup');
        channel.current?.postMessage({ revision: cleared });
      }
      await refreshLibrary(); setError(''); setInfo(teamWide ? `Discarded ${label} for the team.` : `Discarded ${label}.`); engine?.nudge();
      return true;
    } catch (e) {
      if (e instanceof StaleStorageError) blockStale();
      const why = e instanceof Error ? e.message : 'Game not discarded.';
      setError(cloudDone ? `Discarded ${label} for the team, but not removed from this device: ${why} It leaves this device at the next sync.` : why); return false;
    } finally { if (busyRef.current.release(token)) setBusy(false); }
  };
  const removeGame = (gameId: string, label: string) => discard(gameId, label);
  const gameLabel = (state: GameState) => `this game (${state.config.teamName} ${state.config.side === 'home' ? 'vs' : '@'} ${state.config.opponent}, ${state.config.date})`;
  /** v0.8.1: every saved game in one backup file, and importing one (the game in progress is never replaced by an import). */
  const exportAll = async () => {
    try { const records = await listLibrary(await gameScope()); if (!isCurrentAccess()) return; download(`diamond-ledger-games-${new Date().toISOString().slice(0, 10)}.json`, libraryExportJson(records, new Date().toISOString()), 'application/json'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Games not backed up.'); }
  };
  /** D-67: cloud teams this account may add games to (Scorer or higher, from the Server's roles through the mirror). */
  const importTargets = () => accountId ? teams.filter(t => !!teamCopy(t.teamId) && hasTeamScoringRole(t)) : [];
  /** Import a games file. Signed in, the games join a cloud team and upload: `target` is the team in focus (Team dashboard), or the
   *  user is asked which team (Stats). 'device' keeps them on this device only, as does any import while signed out (D-67). */
  const importAll = async (file: File | undefined, target?: { teamId: string } | 'device') => {
    if (!file) return;
    if (target === undefined) {
      const choices = importTargets();
      if (choices.length) {
        const focus = cloudGame?.teamId;
        setImportChoice({ file, teams: [...choices].sort((a, b) => Number(b.teamId === focus) - Number(a.teamId === focus)).map(t => ({ teamId: t.teamId, name: t.name })) });
        return;
      }
    }
    const teamId = target && target !== 'device' ? target.teamId : null;
    const team = teamId ? importTargets().find(t => t.teamId === teamId) : undefined;
    if (teamId && (!team || !accountId)) { setError('This account cannot add games to that team. Ask a Captain for the Scorer role.'); return; }
    try {
      const parsed = parseLibraryImport(await file.text(), importBackup, new Date().toISOString());
      if (!isCurrentAccount()) return;
      if (!parsed.ok) { setError(parsed.error); return; }
      const discardedInCloud = team ? await cloud?.engine?.discardedImportIds(team.teamId, parsed.games.map(g => g.state.config.id)) : undefined;
      if (!isCurrentAccount()) return;
      // D-77: the original ID stays discarded. Check the last known state too, including while offline.
      const games = parsed.games.filter(({ state }) => !discardedInCloud?.has(state.config.id) && !teamDiscarded(state.config.id));
      const discarded = parsed.games.length - games.length;
      const binding = team && accountId ? { userId: accountId, teamId: team.teamId } : undefined;
      const r = await importLibrary(binding ? games.map(g => ({ ...g, binding })) : games, await gameScope(), isCurrentAccount, { linkReadable: !!binding });
      await refreshLibrary(); setError('');
      if (binding && (r.linked || discardedInCloud?.size)) nudge();
      const missed = games.length - (r.linked ?? 0) - r.skippedActive;
      setInfo([`Imported ${r.added} new game${r.added === 1 ? '' : 's'}, updated ${r.updated}, ${r.unchanged} already here.`,
        discarded ? `Skipped ${discarded} ${discarded === 1 ? 'game because the team discarded its ID' : 'games because the team discarded their IDs'}. A corrected scorebook needs a new game ID. A Captain can restore the ${discarded === 1 ? 'original' : 'originals'} under the team’s Games → Discarded games.` : '',
        team ? `${r.linked ?? 0} added to ${team.name}; they upload to the cloud when it can be reached.` : '',
        team && missed > 0 ? `${missed} already belong to another team or account and were left as they are.` : '',
        r.kept ? `${r.kept} kept as they are: this device has plays the file does not.` : '', r.skippedActive ? 'The game in progress was left as it is (use Restore to replace it).' : ''].filter(Boolean).join(' '));
    } catch (e) { if (isCurrentAccount()) setError(e instanceof Error ? e.message : 'Games not imported.'); }
  };
  /** D-100 (#69): the cloud team a device-only game can join: this account's cloud team with the game's team name, where the account
   *  is Scorer or above (the mirror shows the action; the Server checks the upload). Null signed out or when no cloud team matches. */
  const addTargetFor = (state: GameState | null) => {
    if (!accountId || !state || cloudTeamOf(state.config.id)) return null;
    // #69 review: the mirror checks the role before it picks a team, so a Viewer match never hides a Scorer match.
    return addToTeamTarget(state.config.teamName, teams.filter(t => !!teamCopy(t.teamId))
      .map(team => ({ team, role: cloud?.engine?.role(team.teamId) ?? membership?.roles.get(team.teamId) ?? null })));
  };
  /** D-100: "Add this game to <team>" asks first, naming who will see the game. The D-77 discarded-ID check runs before anything is
   *  linked; the plays are not rewritten, and the game uploads at the next sync. It counts for the team once Final and accepted. */
  const addGameToTeam = async (state: GameState) => {
    const target = addTargetFor(state), id = state.config.id;
    if (target?.several) { setError(GAME_ACTION_REASON.addToTeamSeveral); return; }
    if (!target || !accountId || !hasTeamScoringRole(target.team)) { setError('This account cannot add games to that team. Ask a Captain for the Scorer role.'); return; }
    const name = target.team.name;
    if (!window.confirm(`Add this game to ${name}? Every member of ${name} will see it, and it uploads to the team when the cloud can be reached. It counts in the team's season once it is Final and the team has accepted it.`)) return;
    try {
      const discardedInCloud = await cloud?.engine?.discardedImportIds(target.team.teamId, [id]);
      if (!isCurrentAccount()) return;
      if (discardedInCloud?.has(id) || teamDiscarded(id)) { setError(`${name} discarded this game's ID, so it was not added. A Captain can restore the original under the team’s Games → Discarded games.`); return; }
      // #69 review: the link is written only while this account may still score for the team (the same guard as a game save), so a
      // role removed during the confirmation never hides the device game behind a team it can no longer read.
      const binding = { userId: accountId, teamId: target.team.teamId };
      const allow = await localGameWriteGuard(accountId, store, binding, isCurrentAccount, latestMembership);
      if (!allow()) { setError('This account cannot add games to that team. Ask a Captain for the Scorer role.'); return; }
      const linked = await linkGameToTeam(id, binding, await gameScope(), allow);
      await refreshLibrary(); setGameAccessEpoch(n => n + 1); nudge(); setError('');
      setInfo(linked ? `Added to ${name}. It uploads to the team when the cloud can be reached.` : `This game is already in ${name}.`);
    } catch (e) { if (isCurrentAccount()) setError(e instanceof Error ? e.message : 'Game not added to the team.'); }
  };
  const downloadGame = async (state: GameState) => {
    const id = state.config.id;
    if (!await mayReadGame(accountId, store, id, isCurrentAccess)) return;
    download(gameFileName(state), backupJson(state), 'application/json');
  };
  const downloadCsv = (name: string, csv: string) => download(name, csv, 'text/csv;charset=utf-8');
  const withGameRead = async (state: GameState, use: () => void) => {
    try {
      const draft = pendingGameLink.current;
      if (draft?.id === state.config.id && (draft.binding.userId !== accountId || !canReadScopedGameTeam(draft.binding.teamId))) return;
      if (await mayReadGame(accountId, store, state.config.id, isCurrentAccess) && (!currentGameBinding || canReadScopedGameTeam(currentGameBinding.teamId))) use();
    } catch (e) {
      if (isCurrentAccess() && checkedGame?.id === state.config.id && checkedGame.readable && !checkedGame.binding && pendingGameLink.current?.id !== state.config.id) use();
      else setError(e instanceof Error ? e.message : 'Game not exported.');
    }
  };
  const downloadStatsCsv = async (name: string, csv: string) => {
    try {
      const permitted = new Set((await listLibrary(await gameScope())).map(row => row.gameId));
      if (!isCurrentAccess() || library?.some(row => !permitted.has(row.gameId))) return;
      if (tab === 'stats' && game) await withGameRead(game, () => downloadCsv(name, csv));
      else downloadCsv(name, csv);
    } catch (e) { setError(e instanceof Error ? e.message : 'Season stats not exported.'); }
  };
  /** v0.8.1 Export → Season stats: this game's cloud team and year (D-87: the team's counted games; none for a device or guest game). */
  const exportSeasonTeam = game ? cloudTeamOf(game.config.id) : null;
  const exportSeason = async () => {
    if (!game || !exportSeasonTeam) return;
    try {
      const scope = await gameScope();
      const binding = await gameTeamBinding(game.config.id);
      if (!canReadGame(scope, game.config.id, binding) || !isCurrentAccess()) return;
      const { rows, bindings } = await readLibraryShelf(scope);
      if (binding) bindings.set(game.config.id, binding.teamId);
      const games = withAcceptedCopies(libraryGames(rows, game, importBackup, { teams, gameTeamIds: bindings }).games, acceptedCopies, { teams, teamOf: gameTeamOf });
      const year = game.config.date.slice(0, 4), team = teams.find(t => t.teamId === exportSeasonTeam);
      const counted = seasonGameIds(teamSeasonGames(cloud?.snap?.index, exportSeasonTeam, year, gameDate), acceptedCopies);
      const view = seasonView(games, { teamId: exportSeasonTeam, teamName: team?.name ?? game.config.teamName, year, gameIds: counted, timeOf });
      if (!view) { setInfo('No Final game of this team is on this device yet, so there is no season to export.'); return; }
      if (isCurrentAccess()) downloadCsv(`season-stats-${view.season.teamName.replace(/[^A-Za-z0-9]+/gu, '-').replace(/^-|-$/gu, '') || 'team'}-${year}.csv`, seasonCsv(view));
    } catch (e) { setError(e instanceof Error ? e.message : 'Season stats not exported.'); }
  };
  /** v0.8.1: one batting-stats export. Strict when every credit is known; otherwise the provisional file, which says it is incomplete. */
  const exportBatting = () => { if (!game) return; const strict = statsCsv(game, 'strict'); if (strict.ok) download('batting-stats.csv', strict.csv, 'text/csv;charset=utf-8'); else exportStats('provisional'); };
  const legacyDownload = (l: LegacyLoaded) => (kind: 'json' | 'stats' | 'innings') => {
    if (kind === 'json') { download(`diamond-ledger-schema${l.schema}-previous-version.json`, l.json, 'application/json'); return; }
    if (l.kind === 'v3') { const state = l.state as V3State; if (kind === 'stats') { const r = v3Exports.statsCsv(state, 'provisional'); if (r.ok) download('v0.4-game-stats.csv', r.csv, 'text/csv;charset=utf-8'); } else download('v0.4-game-innings.csv', v3Exports.inningsCsv(state), 'text/csv;charset=utf-8'); return; }
    const state = l.state as FrozenState;
    if (kind === 'stats') download('previous-version-stats.csv', legacyExports.statsCsv(state), 'text/csv;charset=utf-8'); else download('previous-version-innings.csv', legacyExports.inningsCsv(state), 'text/csv;charset=utf-8');
  };
  const exportStats = (mode: 'strict' | 'provisional') => { if (!game) return; const r = statsCsv(game, mode); if (r.ok) download(mode === 'strict' ? 'batting-stats.csv' : 'batting-stats-PROVISIONAL-INCOMPLETE.csv', r.csv, 'text/csv;charset=utf-8'); else setError(r.reason); };
  const ours = game ? isOurHalf(game.config, game.view) : false;
  const stopped = !!game?.view.stopReason, disabled = busy || stale;
  const scoringDisabled = disabled || saveStatus === 'failed' || !!saves.current.pending || notScorer || updateAction === 'working';
  const activeGame = game?.view.status === 'active';
  const latest = game ? latestActiveEvent(game) : undefined;
  const dueUnavailable = !!game && ours && activeGame && !stopped && !isAvailable(game.view, dueSlot(game.config, game.view).slotId);
  const mercy = game && activeGame && !stopped ? mercyOffer(game.config, game.view) : null;
  const time = game ? timeOffer(game, now) : null;
  const legacyBanner = legacySlots.length > 0 && <div className="info" role="status">{legacySlots.map(slot => <div key={slot.source}><strong>Previous-version game found in this browser ({slot.kind === 'v3' ? 'v0.4' : 'v0.1–v0.3'}, schema {slot.schema}).</strong> It is kept as it was and opens read-only. <div className="button-row"><button className="secondary small" onClick={() => setLegacyView(slot)}>View read-only</button><button className="secondary small" onClick={() => legacyDownload(slot)('json')}>Download its JSON</button></div></div>)}</div>;
  const viewedGameId = route === 'game-page' ? gamePageFromHash(hash)?.gameId ?? null : null;
  const viewedGamePill = viewedGameId ? cloudPill(cloud, viewedGameId, cloud?.snap?.index?.get(viewedGameId)?.localPlays ?? undefined) : null;
  const pill = viewedGameId ? viewedGamePill ?? accountPill(cloud)
    : gameVisible ? cloudPill(cloud, game?.config.id ?? null, game?.events.length) : accountPill(cloud);
  const gamePageGameNav = route === 'game-page' && nav === 'game';
  const gameNavShown = (!loading && !legacyView && gameVisible && tab !== null) || (!loading && !legacyView && gamePageGameNav);
  const appNavShown = !loading && !legacyView && nav === 'app';
  const gamePageTab: GameView = (() => {
    const origin = originHash.startsWith('#/game/') ? originHash.slice('#/game/'.length) : '';
    return origin === 'score' || origin === 'box-score' || origin === 'book' || origin === 'teams' ? origin : 'more';
  })();
  const appNavRoute: AppRoute = route !== 'game-page' ? route
    : originHash.startsWith('#/stats') || originHash.startsWith('#/game/stats') ? 'stats'
    : originHash.startsWith('#/teams') ? 'teams'
    : originHash.startsWith('#/account') ? 'account'
    : 'home';
  const showNav = gameNavShown || appNavShown;
  // D-95 (1), Requirement 26: while this device scores an unfinished game, every screen without Game_Nav shows one Return to scoring
  // bar. scoringHere is false for a followed copy, a Final and after a handoff (notScorer); with Game_Nav, the Score tab returns.
  // Audit M3: a previous-version preview (legacyView) hides Game_Nav, so the bar shows there too; a tap closes the preview.
  const returnShown = !loading && !!game && gameVisible && scoringHere && !gameNavShown;
  // v0.9.2 (SK-06): who is signed in, and the team and role in play, without opening Account & sync. The team and role are shown only
  // when a game of a cloud team is open, so an account is never mistaken for a team permission.
  const session = cloud?.session ?? null;
  const contextTeam = cloudGame ? cloud?.snap?.teams.find(t => t.teamId === cloudGame.teamId) : undefined;
  const contextRole = cloudGame ? cloud?.engine?.role(cloudGame.teamId) ?? null : null;
  /** The storage sentence follows the real state: never "this browser only" for a Cloud Saved game, never cloud recovery for a local-only one (observations 9 and 11). */
  const libraryNote = !CLOUD ? 'Games are saved on this device only. Back them up to one file now and then, and keep it somewhere safe.'
    : !session ? 'You are not signed in, so these games are saved on this device only. Back them up to one file now and then, and keep it somewhere safe.'
    : 'A game of a cloud team is also in the cloud once it is Cloud Saved; a game that is not in a cloud team exists only on this device. A backup file is still worth keeping.';
  const storageLine = gameVisible && (stale || saveStatus === 'failed' || saveStatus === 'saving')
    ? 'Check the save status at the top of the screen before you close the app.'
    : !CLOUD ? 'Games and teams are saved on this device only.'
    : !session ? 'Games stay on this device while you’re signed out. Sign in to share games with a cloud team.'
    : gameVisible && pill?.cloudSaved ? 'This game is Cloud Saved. Your teammates can open it on their devices.'
    : gameVisible && cloudGame ? 'Check the status at the top. Wait for Cloud Saved before switching devices.'
    : gameVisible ? 'This game is saved only on this device. It isn’t linked to a cloud team.'
    : 'For cloud teams, wait for Cloud Saved before switching devices. Local games stay on this device.';
  /** Opens a game for scoring or viewing in the active slot (the game open now stays in Stats → Games).
   *  A cloud game passes its team binding; a device-only game has none. Both use this same resume/score path. */
  const openGame = async (state: GameState, binding: GameTeamBinding | null, { replaceOwnPlays = false, switchConfirmed = false }: { replaceOwnPlays?: boolean; switchConfirmed?: boolean } = {}): Promise<boolean> => {
    if (staleRef.current || saves.current.pending || !isCurrentAccount()) return false;
    // v1.2.1 (#89): opening from a list never replaces this device's own plays. Only an explicit choice that has already kept
    // them (Use the cloud game after its download, Keep my game, claim or take over, which saves a Conflict first) may.
    if (!replaceOwnPlays) {
      const stored = await storedCopy(state.config.id);
      if (stored && !keepsHistory(stored, state)) { setError(OWN_PLAYS_KEPT); return false; }
    }
    if (binding) {
      if (binding.userId !== accountId) return false;
      if (!(await store.rosterRoles(binding.userId)).roles.has(binding.teamId)) return false;
      if (!(await canInstallCloudGame(state.config.id, binding)) || !isCurrentAccess() || !canReadScopedGameTeam(binding.teamId)) { setError('This browser has an unrelated or unattributed copy. Nothing was replaced.'); return false; }
    } else if (!await mayReadGame(accountId, store, state.config.id, isCurrentAccess)) {
      setError('This game is not available to this account.'); return false;
    }
    const current = gameRef.current;
    if (current && current.config.id !== state.config.id && !switchConfirmed && !window.confirm(switchPrompt(state.config))) return false;
    const token = busyRef.current.acquire(); if (!token) return false;
    setBusy(true);
    try {
      if (!await persist(state, binding ?? undefined) || !isCurrentAccount()) return false;
      accept(state); setPending(null); setDialog(null); setSavedPlay(null); setBasics(null); setTab('score'); return true;
    }
    finally { if (busyRef.current.release(token)) setBusy(false); }
  };
  /** This device's own copy of a game (the open game, or its library copy), to compare with a copy about to replace it. */
  const storedCopy = async (gameId: string): Promise<GameState | null> => {
    if (gameRef.current?.config.id === gameId) return gameRef.current;
    const fromEngine = await cloud?.engine?.localGame(gameId);
    if (fromEngine) return fromEngine;
    const saved = library?.find(row => row.gameId === gameId);
    const parsed = saved ? importBackup(saved.json) : null;
    return parsed?.ok ? parsed.state : null;
  };
  /** v1.2.1 (#48, #89): open the team's latest copy from a list (the Started card, the duplicate-game warning). A game discarded
   *  for the team is not brought back, a game removed from this device is downloaded again only on request, and this device's
   *  own plays are never replaced. */
  const openLatest = async (gameId: string, notOpened: string, unavailable = notOpened) => {
    const engine = cloud?.engine;
    if (!engine) { setError(notOpened); return; }
    setError('');
    const install = (state: GameState, source: GameTeamBinding) => openGame(state, source);
    let got = await engine.latest(gameId, { install });
    const removedHere = !got.ok && got.reason === 'hidden';
    if (removedHere) {
      if (!window.confirm('You removed this game from this device. Download it again and open it?')) return;
      got = await engine.latest(gameId, { includeHidden: true, install });
    }
    if (!got.ok) {
      switch (got.reason) {
        case 'discarded': setError('This game was discarded for the team, so it was not opened. A Captain can restore it under the team’s Games → Discarded games.'); break;
        case 'offline': setError('Connect to check whether this game is still available to download. You can open any copy already on this device from Stats → Games.'); break;
        case 'changed': setError('This game changed while downloading. Try opening it again.'); break;
        case 'hidden': setError('This game was removed from this device while it was opening. Open it again to download it.'); break;
        case 'not-installed': setError(current => current || notOpened); break;
        default: setError(unavailable);
      }
    }
  };
  /** Home Resume: find the local copy and hand it to openGame, which keeps the existing access and scoring path. */
  const resumeHomeGame = async (deviceGame: DeviceGame) => {
    const gameId = summaryOf(deviceGame).gameId;
    if (gameRef.current?.config.id === gameId) { setError(''); setTab('score'); return; }
    await resumeGameId(gameId);
  };
  /** Open this device's copy of a game by id through openGame (the same access and scoring checks). */
  const resumeGameId = async (gameId: string) => {
    if (gameRef.current?.config.id === gameId) { setTab('score'); return; }
    try {
      let state = await cloud?.engine?.localGame(gameId) ?? null;
      if (!state) {
        const saved = library?.find(row => row.gameId === gameId);
        if (!saved) { setError('That saved game is not available on this device yet.'); return; }
        const parsed = importBackup(saved.json);
        if (!parsed.ok) { setError('That saved game could not be opened.'); return; }
        state = parsed.state;
      }
      const binding = await gameTeamBinding(gameId) ?? null;
      if (binding && binding.userId !== accountId) { setError('That game belongs to another account.'); return; }
      await openGame(state, binding);
    } catch (e) { setError(e instanceof Error ? e.message : 'That game could not be opened.'); }
  };
  /** v0.9.5 (SK-10): open a prepared game in Setup with its own lineup, or open the game it already started. */
  const openScheduledPlan = (team: Team, plan: ScheduledPlan) => {
    if (!isCurrentAccount() || !teams.some(t => t.teamId === team.teamId)) return;
    if (plan.status === 'started') {
      const gameId = plan.startedGameId;
      if (!gameId) return;
      // D-77: a discarded game is not opened; the Started card explains why and stays put. The Server is asked, because the
      // cached index can be older than a discard made on another device.
      const openPage = () => openGamePage(gameId);
      if (!cloud?.engine) { openPage(); return; }
      void cloud.engine.peekGame(gameId).then(r => {
        if (!r.ok && r.reason === 'discarded') setError('This game was discarded for the team, so it was not opened. A Captain can restore it under the team’s Games → Discarded games.');
        else openPage();
      }).catch(openPage);
      return;
    }
    // v1.2.2 (#94): a plan whose game is on this device opens that game, never a second start. A refused link says why.
    const begun = planStartFor(team, plan);
    if (begun) {
      if (begun.link === 'refused') setError(`${linkRefusalText(begun.reason)} The game is saved on this device.`); else setError('');
      void resumeGameId(begun.gameId);
      return;
    }
    const startProblem = teamStartProblem(team);
    if (startProblem) { setError(startProblem); return; }
    const next = prepareSetup(team, plan);
    if (!next) return;
    try { setupDrafts?.select({ teamId: team.teamId, planId: plan.id }); } catch { /* the setup stays in memory */ }
    setBasics(next); setSetupLost(false);
    setSetupMounted(true); setError(''); go('setup');
  };
  /** The prepared game's setup: its fixed identity and rules, and today's lineup from the local draft when there is one (#60). */
  const prepareSetup = (team: Team, plan: ScheduledPlan): Basics | null => {
    const key = `${plan.profileId}@${plan.profileVersion}`;
    const profile = publishedTemplates.find(p => profileKey(p) === key)
      ?? (teamProfiles?.userId === accountId ? teamProfiles.entries : [])
      .find(e => e.teamId === team.teamId && profileKey(e.profile) === key)?.profile
      ?? profiles.find(p => profileKey(p) === key);
    if (!profile) { setError('The league profile version for this scheduled game is not on this device. Sync first, then try again.'); return null; }
    const active = new Map(team.players.filter(p => p.active).map(p => [p.id, p] as const));
    const pick = (ids: string[]) => ids.flatMap(id => { const p = active.get(id); return p ? [{ id: p.id, name: p.name, number: p.number, ...(p.category ? { category: p.category } : {}) }] : []; });
    const fresh: Basics = {
      teamName: team.name, opponent: plan.opponent, date: plan.date, side: plan.side,
      innings: profile.gameplay.innings ?? 7, runCap: profile.gameplay.runCap ?? 5,
      openLastInning: profile.gameplay.openLastInning ?? false, coed: profile.gameplay.coed.enabled,
      lineup: pick(plan.lineup), bench: pick(plan.bench),
      savedTeamId: team.teamId, lineupChoice: 'default', profileKey: `${profile.profileId}@${profile.version}`,
      scheduledPlanId: plan.id,
    };
    let saved: { baseline: Team; basics: Basics } | null = null;
    try { saved = setupDrafts?.read(team.teamId, plan.id)?.draft ?? null; } catch { /* no draft */ }
    if (saved && !sameSavedTeam(saved.baseline, team)) setInfo('The team’s roster changed since this setup began. Check today’s lineup before you start.');
    const next = saved ? pinToPlan(saved.basics, team, plan) : fresh;
    if (!saved) keepSetupDraftFor(team, plan, next);
    return next;
  };
  const keepSetupDraftFor = (team: Team, plan: ScheduledPlan, b: Basics) => {
    try { setupDrafts?.saveDraft(team.teamId, plan.id, team, b, nowIso()); } catch { /* the setup stays in memory */ }
  };
  // Restore only the selected plan, after this account's roster shelf and membership are ready.
  // Check the current schedule before reading a draft, which can contain private opponent and roster details.
  useEffect(() => {
    if (!setupReady) return;
    if (setupTeamUnavailable) {
      if (basics?.scheduledPlanId) setSetupLost(true);
      clearSetupSelection();
      setBasics(null);
      return;
    }
    if (checkedSetupAccount === accountId || (!setupShown && route !== 'confirm')) return;
    setCheckedSetupAccount(accountId);
    if (basics) return;
    const selected = setupDrafts?.selection();
    if (!selected) return;
    const team = teams.find(t => t.teamId === selected.teamId);
    const plan = team?.scheduledGames?.find(p => p.id === selected.planId);
    let draft;
    if (team && plan?.status === 'scheduled' && !plan.deletedAt && !planStartFor(team, plan)) {
      try { draft = setupDrafts?.read(team.teamId, plan.id)?.draft; } catch { /* device storage unavailable */ }
    }
    if (!draft || !team || !plan) {
      clearSetupSelection();
      setSetupLost(true);
      return;
    }
    // Rule profiles may still be loading here; Confirm Game shows the pinned version once it is on the device.
    if (!sameSavedTeam(draft.baseline, team)) setInfo('The team’s roster changed since this setup began. Check today’s lineup before you start.');
    setBasics(pinToPlan(draft.basics, team, plan)); setSetupMounted(true);
  }, [setupReady, setupTeamUnavailable, setupShown, route, accountId, checkedSetupAccount, basics]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Claim or take over scoring, then open the game in Score: from Score's read-only notice, or for `gameId` from the Game page. */
  const become = async (mode: 'claim' | 'take-over', gameId = game?.config.id, target?: GameState) => {
    if (!gameId || !cloud?.engine) return;
    // #82 review: everything that could stop the game opening here is asked or checked before the Server moves scoring authority, so
    // Cancel leaves the scorer, this device's open game and the slot as they were.
    if (staleRef.current || saves.current.pending || !isCurrentAccount()) return;
    const current = gameRef.current, switching = !!current && current.config.id !== gameId;
    if (switching && !window.confirm(switchPrompt(target?.config))) return;
    const r = await cloud.engine.becomeScorer(gameId, mode);
    if ('reason' in r) { setError(r.reason); return; }
    setError(''); if (await openGame(r.state, r.source, { replaceOwnPlays: true, switchConfirmed: switching })) setInfo(r.c10 ? 'This device is the scorer. The cloud is missing plays this device had uploaded: see More → Account & sync.' : 'This device is now the scorer.');
  };
  const accountEntry = CLOUD && <button className="secondary full" onClick={() => go(gameRoute ? 'game/account' : 'account')}>Account &amp; sync{cloud?.session ? '' : ' · sign in'}</button>;
  /** Restore / open a backup file: on Setup below the form, during a game in the More view (v0.7.2). */
  const restorePicker = <><label className="secondary file-picker">Restore / open JSON backup<input type="file" accept="application/json,.json" disabled={disabled || !!saves.current.pending} onChange={e => { void restore(e.target.files?.[0]); e.target.value = ''; }} /></label><p className="muted">Opens a game file saved from this app. Files from versions before v0.5 open read-only.</p></>;
  const openQuickSetup = () => {
    clearSetupSelection();
    setBasics(null); setSetupLost(false); setSetupSeq(n => n + 1); go('setup');
  };
  const setupNew = () => {
    if (busyRef.current.locked || staleRef.current || saves.current.pending || saveStatus === 'failed') return;
    if (window.confirm('Set up a new game? This game stays in Stats → Games.')) openQuickSetup();
  };
  const canApplyUpdate = offline.updateWaiting && saveStatus === 'saved' && !saves.current.pending && !stale && !busy && pendingWrites === 0;
  const applyUpdate = () => {
    if (!canApplyUpdate || updateAction === 'working' || updateLockRef.current || pendingWritesRef.current > 0) return;
    const token = busyRef.current.acquire(); if (!token) return;
    updateLockRef.current = true;
    setBusy(true); setUpdateAction('working');
    let reloading = false;
    void activateWaitingUpdate().then(result => {
      // A rejected activation or a new save must leave the close-tabs fallback, never reload over work.
      if (result !== 'activated' || saves.current.pending || saveStatusRef.current !== 'saved' || staleRef.current || pendingWritesRef.current > 0) {
        setUpdateAction('timeout'); return;
      }
      reloading = true;
      window.location.reload();
    }).catch(() => setUpdateAction('timeout')).finally(() => {
      updateLockRef.current = false;
      if (!reloading && busyRef.current.release(token)) setBusy(false);
    });
  };
  // v0.9.5 (B-113): one fixed-size status pill; transient sync states replace it only after they persist.
  const rawStatusPill = pill && !stale && saveStatus === 'saved'
    ? pill
    : { text: stale ? '◼ Read-only · storage conflict' : saveStatus === 'saving' ? '◌ Saving locally…' : saveStatus === 'failed' ? '● NOT SAVED' : gameVisible ? '● Saved on this device' : '● Local-only scorebook',
        className: saveStatus === 'failed' || stale ? 'status-bad' : gameVisible && saveStatus === 'saved' ? 'is-ok' : '' };
  const stableStatusPill = useMemo(() => rawStatusPill, [rawStatusPill.text, rawStatusPill.className, rawStatusPill.cloudSaved]);
  // B-113 calms cloud-sync transitions only. Local save progress and failures stay immediate so the status always tells the truth about this device.
  const syncStatusNeedsCalm = !!pill && !stale && saveStatus === 'saved';
  const statusUrgent = !syncStatusNeedsCalm || rawStatusPill.className.includes('status-bad');
  const shownStatusPill = useCalmValue(stableStatusPill, statusUrgent);
  const uploadPending = gameVisible && (cloudGame?.status === 'local-saved' || (!cloudGame && currentGameBinding && currentGameBinding.upload !== false));
  const lineupOpen = gameRoute && !accountOpen && dialog === 'lineup' && gameVisible;
  const controlsOpen = gameRoute && !accountOpen && dialog === 'controls' && gameVisible;
  const opponentLive = activeGame && !ours && !stopped && game?.view.opponentMode === 'live';
  const openEarly = activeGame && !stopped && (ours || game?.view.opponentMode === 'live')
    ? () => { setEarlyNote(''); setDialog('early'); } : undefined;
  // D-91: the read-only Game page. It selects a source, reads it, and never writes the scoring slot.
  // Resume (#141) is the one exception the page offers: like Home's Resume, it opens a game this device controls through openGame.
  const gamePageId = gamePage?.gameId ?? null;
  const gamePageIndex = gamePageId ? cloud?.snap?.index?.get(gamePageId) ?? null : null;
  const gamePageSlot = !!gamePageId && gameVisible && game?.config.id === gamePageId;
  const gamePageLibraryRow = gamePageId ? (library ?? []).find(row => row.gameId === gamePageId) ?? null : null;
  // The game's cloud team: the sync index's row, or this device's cloud binding for the copy (slot or library, or Home's bindings).
  // A device team's game is no cloud team's: it keeps Discard from this device and Add to team (#82 review). Back still opens its
  // device team's Games.
  const gamePageTeamId = gamePageId ? gamePageCloudTeam(gamePageIndex, statsGameTeamIds.get(gamePageId) ?? savedGameTeamIds[gamePageId]) : null;
  const gamePageTeamGame = !!gamePageTeamId;
  const gamePageBackTeamId = gamePageTeamId ?? gamePageIndex?.teamId ?? (gamePageId ? libraryTeams.get(gamePageId)?.deviceTeamId ?? null : null);
  let gamePageReadable = gamePageSlot || !!gamePageLibraryRow;
  if (!gamePageReadable && gamePageTeamId) {
    try { gamePageReadable = canReadScopedGameTeam(gamePageTeamId); } catch { gamePageReadable = false; }
  }
  const gamePageOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
  const gamePageSourceKind = gamePageId ? gamePageSource({
    gameId: gamePageId,
    readable: gamePageReadable,
    slotGameId: gamePageSlot ? gamePageId : null,
    libraryGameIds: gamePageLibraryRow ? [gamePageId] : [],
    index: gamePageTeamId ? { teamId: gamePageTeamId, copy: gamePageIndex?.copy ?? 'unknown', lifecycle: gamePageIndex?.lifecycle ?? 'live' } : null,
    online: gamePageOnline,
  }) : 'unavailable';
  const [gamePageLoaded, setGamePageLoaded] = useState<{ id: string; state: GameState } | null>(null);
  const [gamePageProblem, setGamePageProblem] = useState<'loading' | 'listed' | 'unavailable' | null>(null);
  useEffect(() => {
    if (!gamePageId) { setGamePageLoaded(null); setGamePageProblem(null); return; }
    let live = true;
    const show = (state: GameState) => { if (live) { setGamePageLoaded({ id: gamePageId, state }); setGamePageProblem(null); } };
    const fail = (problem: 'listed' | 'unavailable') => { if (live) { setGamePageLoaded(null); setGamePageProblem(problem); } };
    if (gamePageSourceKind === 'slot' && game) show(game);
    else if (gamePageSourceKind === 'library' && gamePageLibraryRow) {
      try {
        const parsed = importBackup(gamePageLibraryRow.json);
        if (parsed.ok) show(parsed.state); else fail('unavailable');
      } catch { fail('unavailable'); }
    } else if (gamePageSourceKind === 'cloud' && cloud?.engine) {
      setGamePageProblem('loading');
      const role = cloud.engine.role(gamePageTeamId!);
      const allowDiscarded = gamePageIndex?.lifecycle === 'discarded' && role === 'owner';
      cloud.engine.peekGame(gamePageId, { allowDiscarded }).then(r => {
        if (r.ok) show(r.state);
        else if (r.reason === 'offline' && gamePageLibraryRow) {
          // A network path can fail while navigator.onLine is true: a downloaded game still opens.
          try {
            const parsed = importBackup(gamePageLibraryRow.json);
            if (parsed.ok) show(parsed.state); else fail('listed');
          } catch { fail('listed'); }
        } else if (r.reason === 'offline' && acceptedCopies.has(gamePageId)) show(acceptedCopies.get(gamePageId)!);
        else if (r.reason === 'offline') fail('listed');
        else fail('unavailable');
      }).catch(() => {
        if (gamePageLibraryRow) {
          try {
            const parsed = importBackup(gamePageLibraryRow.json);
            if (parsed.ok) show(parsed.state); else fail('listed');
          } catch { fail('listed'); }
        } else fail('unavailable');
      });
    } else if (gamePageSourceKind === 'listed' && acceptedCopies.has(gamePageId)) show(acceptedCopies.get(gamePageId)!); // D-105, offline
    else fail(gamePageSourceKind === 'listed' ? 'listed' : 'unavailable');
    return () => { live = false; };
  }, [gamePageId, gamePageSourceKind, gamePageReadable, accountId, membership, gamePageLibraryRow?.json, gamePageTeamId, gamePageIndex?.lifecycle, gamePageIndex?.acceptedVersion, cloud?.engine, game, gamePageOnline, acceptedCopies]);
  const gamePageState = gamePageLoaded?.id === gamePageId ? gamePageLoaded.state : null;
  const gamePageListedRow = gamePageId && gamePageTeamGame ? cloud?.engine?.listedRow(gamePageId) ?? null : null;
  const gamePageRole = gamePageTeamGame ? cloud?.engine?.role(gamePageTeamId!) ?? membership?.roles.get(gamePageTeamId!) ?? null : null;
  const gamePageRow = gamePageId ? cloud?.engine?.gameRow(gamePageId) ?? cloud?.snap?.games.find(g => g.gameId === gamePageId)?.row ?? null : null;
  const gamePageLifecycle: GameLifecycle = gamePageIndex?.lifecycle ?? (gamePageState?.view.status === 'complete' ? 'final' : 'live');
  const gamePageCopy: GameCopyState = gamePageIndex?.copy ?? (gamePageSlot ? 'scoring-here' : 'device-only');
  const gamePageHolder: GameHolder = gamePageIndex?.holder ?? (gamePageSlot ? 'this-device' : 'unknown');
  const gamePageActions = gamePageId ? gameActions({
    role: gamePageRole,
    row: gamePageRow,
    userId: accountId,
    unsent: gamePageIndex?.unsent ?? 0,
    conflict: !!cloud?.snap?.conflicts.some(c => c.gameId === gamePageId || conflictLocalGameId(c) === gamePageId),
    online: gamePageOnline && cloud?.snap?.phase !== 'offline',
    lifecycle: gamePageLifecycle,
    copy: gamePageCopy,
    holder: gamePageHolder,
    teamGame: gamePageTeamGame,
    addTarget: gamePageState ? addTargetFor(gamePageState) : null,
  }) : null;
  const gamePageBack = () => {
    if (typeof window.history.state?.diamondLedgerFromHash === 'string' && window.history.state.diamondLedgerFromHash) { window.history.back(); return; }
    goHref(gamePageBackTeamId ? teamHref(gamePageBackTeamId, 'games') : routeHref('stats'));
  };
  const gamePageView = (view: GamePageView) => { if (gamePageId) replaceHref(gamePageHref(gamePageId, view)); };
  /** The Season/Games choice kept in history; unset, Stats opens Season for a cloud team and Games otherwise (D-87). */
  const statsTabFromHistory = (): 'season' | 'games' | undefined => window.history.state?.statsTab === 'games' ? 'games' : window.history.state?.statsTab === 'season' ? 'season' : undefined;
  const onStatsTab = (tab: 'season' | 'games') => window.history.replaceState({ ...window.history.state, statsTab: tab }, '');
  const openGamePage = (gameId: string) => {
    const entry = cloud?.snap?.index?.get(gameId);
    const conflict = !!cloud?.snap?.conflicts.some(c => c.gameId === gameId || conflictLocalGameId(c) === gameId);
    if (game?.config.id === gameId && ((entry?.unsent ?? 0) > 0 || entry?.copy === 'needs-review' || conflict)) setError(OWN_PLAYS_KEPT);
    goHref(gamePageHref(gameId));
  };
  const openGameFile = (state: GameState) => {
    void withGameRead(state, () => download(gameFileName(state), backupJson(state), 'application/json'));
  };
  /** D-103: Resume only for a game this device controls: the one it scores, a team game it still holds, or a game that exists only
   *  on this device. A teammate's game, or one nobody holds, opens its Game page. */
  const homeCanResume = (gameId: string): boolean => {
    if (game?.config.id === gameId) return scoringHere;
    const entry = cloud?.snap?.index?.get(gameId);
    if (entry) return entry.copy === 'scoring-here' || entry.copy === 'device-only';
    return !homeGameTeamIds[gameId];
  };
  const header = <AppHeader
      onHome={() => { setLegacyView(null); go('home'); }}
      onControls={gameVisible && gameRoute && !accountOpen && tab !== 'stats' ? () => { setEndPreset(undefined); setDialog(controlsOpen ? null : 'controls'); } : undefined}
      onAccount={CLOUD && cloud && !accountOpen ? () => go(gameRoute ? 'game/account' : 'account') : undefined}
      account={CLOUD && cloud ? {
        email: session?.email,
        teamRole: contextTeam && contextRole ? `${contextTeam.name} · ${ROLE_LABEL[contextRole]}` : undefined,
      } : null}
      status={shownStatusPill}
      pending={uploadPending ? `${cloud?.snap?.phase === 'offline' ? 'Cloud unavailable · ' : ''}Upload pending${cloudGame?.row ? '' : ' · Waiting for the team to confirm this game'}` : undefined}
    />;
  /** D-95 (3), D-102 (Requirement 28): the team's games by team ID, as its main action reads them. The open game is this device's when
   *  it scores it here; every other game takes its copy, holder and lifecycle from the game index (D-104 applied); a Device_Team's
   *  games on this device are device-only. A same-name game of no team or another team is never one of them. */
  const teamGameFacts = (teamId: string): TeamGameFact[] => {
    const index = cloud?.snap?.index;
    const rows = new Map((library ?? []).map(r => [r.gameId, r]));
    const facts: TeamGameFact[] = [];
    const openId = readableGame && gameTeamOf(readableGame.config.id) === teamId ? readableGame.config.id : null;
    if (readableGame && openId) {
      const entry = index?.get(openId), final = readableGame.view.status === 'complete';
      facts.push(scoringHere ? { gameId: openId, copy: 'scoring-here', holder: 'this-device', lifecycle: 'live' }
        : { gameId: openId, copy: entry?.copy ?? 'unknown', holder: entry?.holder ?? 'unknown', lifecycle: entry ? shownLifecycle(entry, final) : final ? 'final' : 'live' });
    }
    for (const entry of index?.values() ?? []) {
      if (entry.teamId !== teamId || entry.gameId === openId) continue;
      facts.push({ gameId: entry.gameId, copy: entry.copy, holder: entry.holder, lifecycle: shownLifecycle(entry, rows.get(entry.gameId)?.status === 'complete') });
    }
    for (const row of rows.values()) {
      if (row.deviceTeamId !== teamId || row.gameId === openId || index?.has(row.gameId)) continue;
      facts.push({ gameId: row.gameId, copy: 'device-only', holder: 'this-device', lifecycle: row.status === 'complete' ? 'final' : 'live' });
    }
    return facts;
  };
  /** The one team screen (D-94): the team route, and in-game Teams inside the game shell, render the same dashboard for a team. */
  const teamDashboard = (section: TeamSection, onSection: (section: TeamSection) => void, onBack: () => void) => dashboardTeam && dashboardEntry
    ? <TeamDashboard
          key={`${dashboardTeam.teamId}:${accountId ?? 'device'}`}
          team={dashboardTeam}
          section={section}
          role={dashboardEntry.role}
          isOwner={dashboardEntry.isOwner}
          deviceOnly={dashboardEntry.deviceOnly}
          startProblem={teamStartProblem(dashboardTeam)}
          games={dashboardSeasonGames}
          teamOf={gameTeamOf}
          // The dashboard's season reads the same games as Stats: a copy that is not the accepted log never stands in (#68 review).
          seasonFor={dashboardEntry.deviceOnly ? () => null : year => { const s = teamSeasonGames(cloud?.snap?.index, dashboardTeam.teamId, year, gameDate); return { ...s, counted: seasonGameIds(s, acceptedCopies) }; }}
          timeOf={timeOf}
          today={today}
          asOf={(() => { const at = seasonAsOf(dashboardTeam.teamId); return at ? asOfText(at) : null; })()}
          openGame={dashboardOpenGame}
          facts={teamGameFacts(dashboardTeam.teamId)}
          busy={disabled || !!saves.current.pending || saveStatus === 'failed'}
          onSectionChange={onSection}
          onBack={onBack}
          onResume={deviceGame => void resumeHomeGame(deviceGame)}
          onStartPlan={openScheduledPlan}
          planStart={planStartFor}
          linkedGame={linkedGame} shownGame={shown}
          listedLive={listedLiveGames(dashboardTeam.teamId)} canResumeGame={homeCanResume}
          onRetryLink={(team, plan) => void retryPlanLink(team, plan)}
          onPrepareLineup={() => onSection('games')}
          onScheduleGame={() => onSection('games')}
          onViewSummary={deviceGame => openGamePage(summaryOf(deviceGame).gameId)}
          onOpenGame={openGamePage}
          onSaveTeam={saveTeamRecord}
          draftContext={accountId}
          profiles={profiles}
          templates={currentTemplates}
          onOpenStats={() => go('stats')}
          onImportGames={file => void importAll(file, teamCopy(dashboardTeam.teamId) ? { teamId: dashboardTeam.teamId } : 'device')}
          gateway={cloud?.gateway ?? null}
          myId={accountId ?? ''}
          onRestoreGame={cloud?.engine ? id => cloud.engine!.restoreGame(id) : undefined}
          online={(typeof navigator === 'undefined' || navigator.onLine !== false) && cloud?.snap?.phase !== 'offline'}
          onManageStarted={cloud?.engine ? async (plan, operation: StartedScheduleOperation, newGameId) => {
            const engine = cloud.engine!;
            try {
              // One ID per logical action, reused until the Server confirms it. The account is part of the key; a different
              // operation or target gets a different ID. Keeping it on failure makes a retry after a lost response replay-safe.
              const actionKey = JSON.stringify([accountId ?? 'device', dashboardTeam.teamId, plan.id, operation, newGameId ?? null]);
              let actionMutation = startedMutations.current.get(actionKey);
              if (!actionMutation) {
                actionMutation = id();
                startedMutations.current.set(actionKey, actionMutation);
              }
              const result = await engine.manageStartedSchedule(dashboardTeam.teamId, plan.id, operation, newGameId, actionMutation);
              if (result.ok) startedMutations.current.delete(actionKey);
              return result.ok ? null : result.reason;
            } catch (e) {
              return e instanceof Error ? e.message : String(e);
            }
          } : undefined} />
    : null;
  /** #116: after joining (Account or Home), open the team only for the sign-in that joined, and only once its team record is here. */
  const onJoined = async (teamId: string, message: (teamOnDevice: boolean) => string): Promise<boolean> => {
    const shelf = await refreshTeams().catch(() => null);
    if (!shelf || !isCurrentAccount() || !shelf.copies.some(c => c.team.teamId === teamId)) return false;
    setInfo(message(true)); openTeamSection(teamId, 'overview'); return true;
  };
  /** Requirement 27.4: Home starts a scheduled game as the team's Games does (Scorer or above, through the capability mirror). */
  const homePlanTeam = (teamId: string) => teams.find(t => t.teamId === teamId);
  const homeCanStartPlan = (teamId: string) => { const team = homePlanTeam(teamId); return !!team && hasTeamScoringRole(team) && !teamStartProblem(team); };
  const compactBoard = (lineupOpen || controlsOpen) && game && <ScoreHeader compact state={game} now={now} clockSuspect={suspect} disabled={scoringDisabled} onWhyFence={() => { setInfo(fenceGate(game.config, game.view, ours ? 'us' : 'opponent').reason); setDialog(null); }} />;
  const dialogNav = gameNavShown && tab && <BottomNav tab={tab === 'stats' ? 'more' : tab} onChange={view => { setDialog(null); setTab(view); }} />;
  return <PreviousGame.Provider value={loadPreviousGame}><div className={`app${showNav ? ' has-nav' : ''}${returnShown ? ' has-return' : ''}`}>
    {header}
    {offline.updateWaiting && <p className="notice" role="status"><strong>Update ready.</strong> A newer version of Diamond Ledger is downloaded but not in use yet, and your games are safe. {offline.updateWaiting && (canApplyUpdate || updateAction === 'working') && <button type="button" className="secondary small" disabled={updateAction === 'working'} onClick={applyUpdate}>{updateAction === 'working' ? 'Updating…' : 'Use the new version now'}</button>} {updateAction === 'timeout' ? 'The update did not take over. Close every Diamond Ledger tab or window and open it again.' : 'When you are between games, back up (More → Export), then close every Diamond Ledger tab or window and open it again. Never clear site data.'}</p>}
    {error && !lineupOpen && !controlsOpen && <div className="error banner" role="alert">{error}</div>}
    {info && <div className="info" role="status">{info} <button className="quiet small" onClick={() => setInfo('')}>Dismiss</button></div>}
    {gameVisible && (saveStatus === 'failed' || stale) && <div className="notice"><strong>{stale ? 'Scoring blocked to protect local data.' : saves.current.pending ? 'Accepted once but not saved. Scoring is locked; retry this exact state.' : 'Latest state may be unsaved.'}</strong> Export a JSON backup before closing. {game && <button className="small secondary" onClick={() => void withGameRead(game, () => download(gameFileName(game), backupJson(game), 'application/json'))}>Backup now</button>}{!stale && game && <button className="small secondary" disabled={busy} onClick={() => void retry()}>Retry save</button>}{stale && <button className="small secondary" onClick={() => window.location.reload()}>Reload latest</button>}</div>}
    <main>{loading ? <section className="panel"><h1>Opening your scorebook…</h1></section>
      : accountOpen && cloud ? <AccountSync appVersion={BUILD_LABEL} focusGame={scorerLink} key={accountId ?? 'device'} cloud={cloud} teams={teams} activeId={gameVisible ? game?.config.id ?? null : null} busy={disabled} onBack={() => route === 'game/account' ? back('game/more', 'game/score', 'game/box-score', 'game/book', 'game/teams', 'game/stats', 'game-page') : back('home', 'setup', 'lineup', 'confirm', 'teams', 'game-page')} onDownload={(name, json) => download(name, json, 'application/json')} onOpenGame={(state, source) => openGame(state, source, { replaceOwnPlays: true })} canReadTeam={canReadScopedGameTeam} canShareTeam={canShareTeam} onOpenTeam={(teamId, section) => openTeamSection(teamId, section ?? 'overview')}
      onExportTeams={teams.length ? () => void exportTeams() : undefined} onImportTeams={importTeamsFile} onRuleProfiles={() => go('rules')}
      onJoined={onJoined} />
      : legacyView ? <LegacyView schema={legacyView.schema} state={legacyView.state} onClose={() => setLegacyView(null)} onDownload={legacyDownload(legacyView)} />
      : route === 'game-page' ? (gamePageState && gamePageActions
          ? <GamePage state={gamePageState} view={gamePage?.view ?? 'summary'} actions={gamePageActions}
              role={gamePageRole} lifecycle={gamePageLifecycle} holder={gamePageHolder} teamGame={gamePageTeamGame}
              reopened={reopenedCopy(gamePageIndex, gamePageState.view.status === 'complete')}
              busy={disabled} onBack={gamePageBack} onView={gamePageView} onSaveFile={() => openGameFile(gamePageState)}
              onDownloadCsv={downloadCsv} onResume={() => { if (gamePageSlot) setTab('score'); else if (gamePageId) void resumeGameId(gamePageId); }}
              onClaim={() => { if (gamePageId && gamePageTeamGame) void become('claim', gamePageId, gamePageState).catch(e => setError(e instanceof Error ? e.message : 'Not claimed.')); }}
              onTakeOver={() => { if (gamePageId && gamePageTeamGame) void become('take-over', gamePageId, gamePageState).catch(e => setError(e instanceof Error ? e.message : 'Not taken over.')); }}
              confirmTakeOver={() => confirmTakeOver(cloud?.gateway ?? null, gamePageId)}
              onReopen={() => { if (gamePageId) void cloud?.engine?.reopen(gamePageId).then(why => why ? setError(why) : setInfo('Reopened. A scorer can now claim it.')).catch(e => setError(e instanceof Error ? e.message : 'Not reopened.')); }}
              onDiscardTeam={() => { if (gamePageState) void discard(gamePageState.config.id, matchup(gamePageState.config)).then(ok => { if (ok && route === 'game-page') gamePageBack(); }); }}
              onDiscardDevice={() => { if (gamePageState) void discard(gamePageState.config.id, matchup(gamePageState.config), 'device').then(ok => { if (ok && route === 'game-page') gamePageBack(); }); }}
              addTeamName={addTargetFor(gamePageState)?.team.name ?? null} onAddToTeam={() => void addGameToTeam(gamePageState)}
              onRestore={() => { if (gamePageId) void cloud?.engine?.restoreGame(gamePageId).then(why => why ? setError(why) : setInfo('Restored. It comes back with the next sync.')).catch(e => setError(e instanceof Error ? e.message : 'Not restored.')); }} />
          : <section className="panel" aria-label="Game page">
              <div className="section-heading"><button type="button" className="quiet small" onClick={gamePageBack}>← Back</button></div>
              {gamePageProblem === 'listed' ? <>
                  {/* Requirement 13.2: a listed game with no copy here keeps its identity from the team record's row (#82 review). */}
                  <h1>{gamePageListedRow?.opponent ? matchup({ side: gamePageListedRow.side === 'home' ? 'home' : 'away', opponent: gamePageListedRow.opponent }) : 'Game not on this device'}</h1>
                  {gamePageListedRow?.game_date && <p className="muted">{dateText(gamePageListedRow.game_date)}</p>}
                  <p>Play-by-play loads when you're online.</p></>
                : gamePageProblem === 'unavailable' ? <><h1>Game not available</h1><p>This game isn't available to this account.</p></>
                : <h1>Opening game…</h1>}
            </section>)
      : route === 'rules' ? <RuleProfiles key={accountId ?? 'guest'} profiles={currentTemplates} legacyProfiles={legacyProfiles}
          gateway={cloud?.gateway ?? null} onPublished={templatePublished} onBack={() => back(accountId ? 'account' : 'home', 'account', 'game/account', 'setup', 'lineup', 'confirm')} />
      : route === 'stats' ? <StatsScreen seasons={statsSeasons} initialTab={statsTabFromHistory()} onTabChange={onStatsTab} onOpenGame={openGamePage} libraryNote={libraryNote} game={null} records={library} teams={teams} gameTeamIds={statsGameTeamIds} busy={disabled} onRemove={removeGame} discardFor={discardFor} onDownload={downloadGame} onExportAll={() => void exportAll()} onImportAll={f => void importAll(f)} onOpenFile={accountId ? f => void restore(f) : undefined} onDownloadCsv={downloadStatsCsv} />
      : route === 'team' ? (dashboardTeam && dashboardEntry && teamRoute
          ? teamDashboard(teamRoute.section, section => changeTeamSection(dashboardTeam.teamId, section), teamBack)
          : <section className="panel"><h1>Team not available</h1><p className="muted">This team is not on this device, or this account cannot open it.</p><button type="button" className="secondary" onClick={() => go('teams')}>Back to Teams</button></section>)
      : game && !gameVisible && (gameRoute || route === 'home') ? <section className="panel" aria-label="Account scorebook">
        <h2>{wrongGameAccount ? 'Scorebook belongs to another account' : restrictedGame ? 'Scorebook access is not available' : 'Opening scorebook…'}</h2>
        {restrictedGame && <><p>Sign in with an account that can verify access. The plays remain saved on this device.</p>{gameRoute && accountEntry}
          <button className="secondary full" onClick={openQuickSetup}>Set up a new game</button></>}
      </section>
      : route === 'home' && accountId ? <Home profiles={profiles} planStart={planStartFor} onOpenSchedule={teamId => openTeamSection(teamId, 'games')} teams={homeTeams} games={homeGames} gameTeamIds={homeGameTeamIds} busy={disabled || !!saves.current.pending || saveStatus === 'failed'} onQuickGame={openQuickSetup} onResume={deviceGame => void resumeHomeGame(deviceGame)} onOpenTeam={teamId => openTeamSection(teamId, 'overview')} onOpenGame={openGamePage} canResumeGame={homeCanResume}
          today={today} canStartPlan={homeCanStartPlan} onStartPlan={(teamId, plan) => { const team = homePlanTeam(teamId); if (team) openScheduledPlan(team, plan); }}
          joinTeam={cloud ? <JoinTeam cloud={cloud} onJoined={onJoined} /> : undefined} />
      : route === 'confirm' && visibleBasics?.scheduledPlanId && !scheduledProfile
        ? <section className="panel"><h2>Scheduled rules are unavailable</h2><p>Sync this device to load the version selected for this game.</p><button className="secondary" onClick={() => go('teams')}>Back to Teams</button></section>
      : route === 'confirm' && visibleBasics ? <ConfirmGame basics={visibleBasics} profiles={currentTemplates} globals={globals} busy={disabled}
          pinnedProfile={scheduledProfile} teamRoe={teams.find(t => t.teamId === visibleBasics.savedTeamId)?.roeDefault}
          startProblem={teamStartProblem(teams.find(t => t.teamId === visibleBasics.savedTeamId))}
          onBack={() => back('lineup')} onStart={config => void start(config, visibleBasics)} preferredProfile={visibleBasics.profileKey ?? quickPrefs?.profileKey} />
      : route === 'teams' ? <Teams signedIn={!!accountId} deviceTeamsOnly={!!accountId && cloud?.snap?.canCreateTeams === false} onCreated={teamId => openTeamSection(teamId, 'roster')} allocationLeft={allocationLeft} teamGroup={teamGroup} openTeamId={teamFocus} onOpenTeamConsumed={() => setTeamFocus(null)} onOpenTeam={teamId => openTeamSection(teamId, 'overview')} games={(library ?? []).map(shown)} teamOf={gameTeamOf} timeOf={timeOf} onOpenStats={() => go('stats')} profiles={profiles} templates={currentTemplates} canStart={hasTeamScoringRole} startProblem={teamStartProblem} onStartPlan={openScheduledPlan} planStart={planStartFor} onRetryLink={(team, plan) => void retryPlanLink(team, plan)} linkedGame={linkedGame} draftContext={accountId} teams={teams} canEdit={canEditTeam} canDelete={canDeleteTeam} cloudStatus={CLOUD ? teamCloudText : undefined} busy={disabled} message={currentSetup ? teamsMessage : ''} onSave={saveTeamRecord} onDelete={deleteTeamRecord} onExport={exportTeams} onImport={f => void importTeamsFile(f)} onBack={() => { back('setup', 'home', 'lineup'); setTeamsMessage(''); }} />
      : route === 'home' && game && gameVisible && scoringHere ? <section className="panel" aria-label="Home"><h1>Home</h1><p>{matchup(game.config)} · {game.config.date}</p><div className="button-row">
        <button className="primary" onClick={() => setTab('score')}>Resume game</button>
        <button className="secondary" disabled={disabled || !!saves.current.pending || saveStatus === 'failed'} onClick={setupNew}>Set up a new game</button>
        <button className="secondary" onClick={() => { setTeamsMessage(''); go('teams'); }}>Manage teams &amp; rosters</button>
        <button className="secondary" onClick={() => go('rules')}>Rule profiles</button>
      </div>{legacyBanner}</section>
      : game && gameVisible && tab ? <>
        {tab === 'score' && (cloudGame?.scoringAccessLost || cloudGame?.prepared?.link === 'refused' || cloudGame?.prepared?.link === 'conflict') &&
          <p className="notice" role="status">{cloudGame.scoringAccessLost ? 'Your Viewer role can read and download the plays saved on this device.' : cloudGame.problem} <button className="secondary small" onClick={() => { setScorerLink(true); go('game/account'); }}>Review in Account &amp; sync</button></p>}
        {/* v0.8.1: the scoreboard belongs to the Score view only; the other views use the whole screen. */}
        {tab === 'score' && activeGame && !ours && !stopped && <OpponentHeading state={game} disabled={scoringDisabled} run={run} />}
        {tab === 'score' && <ScoreHeader state={game} now={now} clockSuspect={suspect} disabled={scoringDisabled} onLastInning={activeGame && ours ? () => setDialog('last') : undefined} onWhyFence={() => setInfo(fenceGate(game.config, game.view, ours ? 'us' : 'opponent').reason)} />}
        {tab === 'score' && !activeGame && <FinalPanel state={game} disabled={scoringDisabled || !latest}
          onUndo={() => latest && void run({ type: 'undo', targetId: latest.id })}
          onBox={() => setTab('box-score')} onBook={() => setTab('book')} onMore={() => setTab('more')}
          onGames={() => { setShowGames(true); go('game/stats'); window.history.replaceState({ ...window.history.state, statsTab: 'games' }, ''); }} />}
        {tab === 'score' && !opponentLive && savedPlay && latest?.id === savedPlay && game.units[savedPlay] && <div className="saved-play-bar" role="status"><span>{game.units[savedPlay].text}</span><span className="saved-actions">{latest.action.type === 'play' && !['K', 'BB', 'HR'].includes(latest.action.outcome) && <button className="secondary small" disabled={scoringDisabled} onClick={() => editSaved(savedPlay)}>Edit</button>}{!stopped && <button className="secondary small" disabled={scoringDisabled} onClick={() => void run({ type: 'undo', targetId: savedPlay })}>↶ Undo</button>}</span></div>}
        {tab === 'score' && notScorer && !wrongGameAccount && cloudGame && <ScoringElsewhere game={cloudGame} role={cloud?.engine?.role(cloudGame.teamId) ?? null} isMe={cloudGame.row?.scorer_user_id === cloud?.session?.userId} scorerRole={scorerRole} busy={disabled} gateway={cloud?.gateway ?? null} onBecome={mode => void become(mode)} onLoadNewer={cloudGame.row && cloudGame.row.version > game.events.length && cloudGame.unsynced === 0 && !cloudGame.conflict ? () => void openLatest(game.config.id, 'The newer cloud copy was not loaded.').catch(e => setError(e instanceof Error ? e.message : 'The newer cloud copy was not loaded.')) : null} />}
        {tab === 'score' && activeGame && stopped && <CompletionPanel state={game} disabled={scoringDisabled}
          onConfirm={() => void run({ type: 'endHalf', reason: suggestedEndReason(game) })}
          onUndo={() => latest && void run({ type: 'undo', targetId: latest.id })}
          onBook={() => setTab('book')} onEndGame={reason => { setEndPreset(reason); setDialog('controls'); }} />}
        {tab === 'score' && activeGame && <section className={ours ? "panel scoring" : "scoring opponent-panel"} aria-label="Scoring">
          {(mercy || time?.reached) && !stopped && <div className="offer-card" role="status"><strong>{mercy ?? time?.text}</strong>{(mercy || time?.offer) && <button className="primary full" disabled={scoringDisabled} onClick={() => { setEndPreset(mercy ? 'mercy' : 'time'); setDialog('controls'); }}>End Game — {mercy ? 'mercy' : 'time'}</button>}{!mercy && time && !time.offer && <p className="muted">No automatic end: the umpire decides.</p>}</div>}
          {ours ? <>
            <FieldAndLineup state={game} onManage={() => setDialog('lineup')} onCourtesy={scoringDisabled ? undefined : () => setDialog('courtesy')} />
            <CoedPrompt state={game} disabled={scoringDisabled} run={run} onWalk={() => pickPlay('BB', { elected: true })} />
            {dueUnavailable ? <DueTurnCard state={game} disabled={scoringDisabled} run={run} /> : !stopped && <div className="grid-stack">
              <PlayGrid state={game} disabled={scoringDisabled || stopped} onPick={pickPlay} onOverLimit={overLimit} extra={<div className="button-row">{Object.values(game.view.bases).map(r => r && <button key={r.id} className="danger small" disabled={scoringDisabled || stopped} onClick={() => void run({ type: 'runnerOut', runnerId: r.id })}>{game.config.roster.find(p => p.id === r.playerId)?.name} · tagged OUT between plays</button>)}</div>} />
            </div>}
          </> : <>{!stopped && <div className="grid-stack"><OpponentHalf state={game} disabled={scoringDisabled} run={run}
              undoId={latest?.id} onEarly={openEarly} onWhyFence={() => setInfo(fenceGate(game.config, game.view, 'opponent').reason)} saved={savedPlay && latest?.id === savedPlay ? game.units[savedPlay]?.text : undefined} /></div>}
            <DueUp state={game} onManage={() => setDialog('lineup')} /></>}
          {!ours && game.view.inning < game.view.control.finalInning && <button className="quiet full" disabled={scoringDisabled} onClick={() => setDialog('last')}>{game.view.control.declared ? `Last: inning ${game.view.control.finalInning} · change` : 'Call last inning'}</button>}
          {ours && openEarly && <button className="quiet full" disabled={scoringDisabled} onClick={openEarly}>End half early · reason required</button>}
        </section>}
        {tab === 'box-score' && <BoxScore state={game} />}
        {/* #84 (WP-3b): after the game ends, its box score offers the same Discard as Stats → Games and Game ⋯. */}
        {tab === 'box-score' && !activeGame && <DiscardGame offer={discardFor(game.config.id)} busy={disabled} onDiscard={() => void discard(game.config.id, gameLabel(game))} />}
        {tab === 'stats' && <StatsScreen seasons={statsSeasons} initialTab={statsTabFromHistory()} onTabChange={onStatsTab} onOpenGame={openGamePage} libraryNote={libraryNote} game={game} records={library} teams={teams} gameTeamIds={statsGameTeamIds} busy={disabled} onRemove={removeGame} discardFor={discardFor} onDownload={downloadGame} onExportAll={() => void exportAll()} onImportAll={f => void importAll(f)} onOpenFile={accountId ? f => void restore(f) : undefined} onDownloadCsv={downloadStatsCsv} />}
        {tab === 'book' && <Scorebook state={game} disabled={scoringDisabled} run={run} />}
        {tab === 'score' && <ScoreDetails state={game} />}
        {/* v0.9.2: the scattered game labels (date, side, rules, statistics, ROE) are one quiet "Game info" line; the full rules are in Game ⋯ → Rules. */}
        {tab === 'score' && <details className="game-info"><summary>Game info</summary>
          <dl className="info-list">
            <div><dt>Date</dt><dd>{game.config.date}</dd></div>
            <div><dt>Home or away</dt><dd>We are {game.config.side}</dd></div>
            <div><dt>Rules</dt><dd>{game.config.league.profileName} v{game.config.league.profileVersion}{game.config.league.gameplay.coed.enabled ? ' · co-ed' : ''}</dd></div>
            <div><dt>Statistics</dt><dd>{statPolicyLabel(game.config.stat.label, true)}</dd></div>
            <div><dt>Reached on error (ROE)</dt><dd>{game.config.league.gameplay.roeEnabled ? 'On' : 'Off'}</dd></div>
            <div><dt>Courtesy runners</dt><dd>{courtesyText(game.config.league.gameplay.courtesy)}</dd></div>
            {/* v0.9.4 (B-106, D-27): a Final game is locked in the cloud; a reopening is shown with its date. */}
            {teamRow && <div><dt>In the cloud</dt><dd>{teamRow.status === 'complete' ? 'Final (locked)' : 'In progress'}{teamRow.reopened_at ? ` · reopened ${teamRow.reopened_at.slice(0, 10)}` : ''}</dd></div>}</dl>
          {teamRow && mayReopen(roleForGame, teamRow) && <button type="button" className="secondary small" disabled={disabled} onClick={() => { if (window.confirm(REOPEN_CONFIRM)) void cloud!.engine!.reopen(teamRow.id).then(why => why ? setError(why) : setInfo('Reopened. A scorer can now claim it.')).catch(e => setError(e instanceof Error ? e.message : 'Not reopened.')); }}>Reopen this game</button>}
          <p className="muted">Every rule in force is under Game ⋯ → Rules.</p></details>}
        {tab === 'teams' && inGameTeam && teamDashboard(inGameSection, setInGameSection, () => back('game/score'))}
        {tab === 'teams' && !inGameTeam && <Teams signedIn={!!accountId} deviceTeamsOnly={!!accountId && cloud?.snap?.canCreateTeams === false} onCreated={teamId => openTeamSection(teamId, 'roster')} onOpenTeam={teamId => openTeamSection(teamId, 'overview')} allocationLeft={allocationLeft} teamGroup={teamGroup} games={(library ?? []).map(shown)} teamOf={gameTeamOf} timeOf={timeOf} onOpenStats={() => go('stats')} profiles={profiles} templates={currentTemplates} canStart={hasTeamScoringRole} startProblem={teamStartProblem} onStartPlan={openScheduledPlan} planStart={planStartFor} onRetryLink={(team, plan) => void retryPlanLink(team, plan)} linkedGame={linkedGame} draftContext={accountId} teams={teams} canEdit={canEditTeam} canDelete={canDeleteTeam} cloudStatus={CLOUD ? teamCloudText : undefined} busy={disabled} message={currentSetup ? teamsMessage : ''} onSave={saveTeamRecord} onDelete={deleteTeamRecord} onExport={exportTeams} onImport={f => void importTeamsFile(f)} onBack={() => { back('game/score'); setTeamsMessage(''); }} backLabel="← Back to score" inGame />}
        {tab === 'more' && <>
        <button className="secondary full" onClick={() => go('game/stats')}>Season stats &amp; past games</button>
        {/* v0.8.1: Export holds what a scorer takes away: this game, the season, every game. Saving a game file is in the Game menu. */}
        <section className="panel exports" aria-label="Export"><h2>Export</h2>
          <h3 className="export-heading">This game</h3>
          <div className="button-row"><button className="secondary" onClick={() => void withGameRead(game, exportBatting)}>Batting stats CSV</button><button className="secondary" onClick={() => void withGameRead(game, () => downloadCsv('play-by-play.csv', playByPlayCsv(game)))}>Play-by-play CSV</button><button className="secondary" onClick={() => void withGameRead(game, () => downloadCsv('innings.csv', inningsCsv(game)))}>Innings CSV</button></div>
          <h3 className="export-heading">Season</h3>
          <div className="button-row">{exportSeasonTeam && <button className="secondary" onClick={() => void exportSeason()}>Season stats CSV</button>}<button className="secondary" onClick={() => void exportAll()}>Back up all games</button></div>
          <details><summary>More formats</summary><div className="button-row"><button className="secondary" onClick={() => void withGameRead(game, () => exportStats('provisional'))}>Provisional stats CSV</button><button className="secondary" onClick={() => void withGameRead(game, () => downloadCsv('activity.csv', activityCsv(game)))}>Activity CSV</button></div>
            <p className="muted">Provisional stats include plays whose credit is still pending. Activity lists coed walks, absences and other non-batting entries.</p></details>
          {legacySlots.map(slot => <button key={slot.source} className="quiet" onClick={() => setLegacyView(slot)}>View {slot.kind === 'v3' ? 'v0.4' : 'previous-version'} game (read-only)</button>)}
        </section>
        {CLOUD && <section className="panel" aria-label="Account and sync entry">{accountEntry}</section>}
        <section className="panel" aria-labelledby="game-file-heading"><h2 id="game-file-heading">New game or game file</h2>
          <button className="secondary full" disabled={disabled || !!saves.current.pending || saveStatus === 'failed'} onClick={setupNew}>Set up a new game</button>
          {restorePicker}
        </section></>}
      </> : null}
      {/* The game setup form remains mounted while visiting another screen, including on browser Back/Forward. */}
      {setupReady && checkedSetupAccount === accountId && !setupTeamUnavailable && (setupMounted || setupShown) && <div hidden={!setupShown || !!legacyView}>
        {setupShown && setupLost && <p className="notice" role="status">The saved setup is no longer available. Select a game from a team’s schedule or start a new setup. <button type="button" className="quiet small" onClick={() => setSetupLost(false)}>Dismiss</button></p>}
        <Setup key={JSON.stringify([accountId, removedTeamStamp, visibleBasics?.scheduledPlanId && visibleBasics.savedTeamId, visibleBasics?.scheduledPlanId, setupSeq])} initial={visibleBasics} busy={disabled} step={route === 'lineup' ? 'lineup' : 'game'} onStep={(step, goingBack) => { if (goingBack) back('setup', ...(!game ? ['home'] as const : [])); else go(step === 'lineup' ? 'lineup' : 'setup'); }} onNext={b => { setBasics(b); go('confirm'); }} legacyBanner={legacyBanner} teams={teams} onManageRules={() => go('rules')} onManageTeams={() => { setTeamsMessage(''); go('teams'); }} onSaveTeam={saveTeamRecord} canEditTeam={canEditTeam} deviceOnlyTeam={t => !!accountId && !teamCopy(t.teamId)} quick={quickPrefs} profiles={currentTemplates} scheduledProfile={scheduledProfile} globals={globals} onQuickStart={(config, b) => void start(config, b)}
        onEditPlan={setupPlanTeam && teamCapabilities(teamEntry(setupPlanTeam)).schedule ? () => openTeamSection(setupPlanTeam.teamId, 'games') : undefined}
        onUnschedule={b => {
          clearSetupSelection();
          if (visibleBasics?.savedTeamId && visibleBasics.scheduledPlanId) {
            try { setupDrafts?.discard(visibleBasics.savedTeamId, visibleBasics.scheduledPlanId); } catch { /* device storage unavailable */ }
          }
          setBasics(b);
        }}
        startProblem={teamStartProblem} onDraftChange={keepSetupDraft} /></div>}
      {!loading && !legacyView && setupTools && !(route === 'teams' && accountId) && <section className="restore-section">{accountEntry}{library && library.length > 0 && <button className="secondary full library-link" onClick={() => go('stats')}>Season stats and past games ({library.length})</button>}{restorePicker}</section>}
    </main>
    {returnShown && game && <ReturnToScoring state={game} teamName={game.config.teamName} onReturn={() => { setLegacyView(null); setTab('score'); }} />}
    {gameNavShown && (gamePageGameNav || tab) && <BottomNav tab={gamePageGameNav ? gamePageTab : (tab === 'stats' ? 'more' : tab!)} onChange={setTab} />}
    {appNavShown && <AppNav route={appNavRoute} onNavigate={go} />}
    <footer className="app-footer">
      <details className="about">
        <summary>About Diamond Ledger</summary>
        <div className="about-body">
          <header>
            <h2>Slowpitch scorebook</h2>
            <p>Set your lineup, score each play and follow your team’s batting stats through the season.</p>
          </header>
          <section>
            <h3>Before you go offline</h3>
            <p className={offline.ready ? 'about-ready' : 'about-pending'}>Works offline: {offline.ready ? 'ready' : 'not ready yet'}</p>
            <p>{offline.ready ? 'You can open the app and score without a connection.' : 'Stay online and reload before heading to the field. Check here again before going offline.'}</p>
          </section>
          <section>
            <h3>Saving and backups</h3>
            <p>{storageLine}</p>
            <p>{gameVisible && gameRoute && !accountOpen && tab !== 'stats'
              ? <>For a copy of this game, open the <strong>⋯</strong> menu and choose <strong>Save game file</strong>.</>
              : <>For a copy of your games, go to <strong>Stats → Games</strong> and choose <strong>Back up all games</strong>.</>}</p>
          </section>
          <section>
            <h3>Game day</h3>
            <p>Check the rule profile against your league’s rules before starting. For coed games, set M or F for every player.</p>
            <p>When your rules allow it, <strong>Courtesy runner</strong> appears next to Manage lineup with a runner on base.</p>
            <p>Use <strong>Left early</strong> for a tag-up appeal. For interference, obstruction or other unsupported appeals, add the umpire’s ruling to the play notes.</p>
          </section>
          <p className="about-version">Version: {BUILD_LABEL}</p>
        </div>
      </details>
    </footer>
    {tab === 'score' && pending && game && gameVisible && <ReviewPlay pending={pending} busy={busy} acceptedId={saves.current.pending?.eventId ?? null} stale={stale} failure={error} onConfirm={pending.editOf ? (action, eventId) => replacePlay(pending.editOf!.id, action, eventId) : run} onRetry={retry} onBackup={() => { const current = gameRef.current; if (current) void withGameRead(current, () => download(gameFileName(current), backupJson(current), 'application/json')); }} onCancel={() => setPending(null)} />}
    {lineupOpen && game && <LineupManager
      state={game} disabled={scoringDisabled} readOnly={notScorer || stale} run={run} error={error} onClose={() => setDialog(null)} onCourtesy={() => setDialog('courtesy')}
      header={header}
      board={compactBoard}
      navigation={dialogNav}
    />}
    {gameRoute && !accountOpen && dialog === 'courtesy' && game && gameVisible && <CourtesyDialog state={game} disabled={scoringDisabled} run={run} onClose={() => setDialog(null)} />}
    {controlsOpen && game && <GameControls
      state={game} disabled={scoringDisabled} readOnly={notScorer || stale} run={run} now={now} initialEnd={endPreset}
      header={header} board={compactBoard} navigation={dialogNav} error={error}
      onClose={() => setDialog(null)} onEarly={openEarly}
      onScorer={cloudGame && session ? () => { setScorerLink(true); go('game/account'); } : undefined}
      onSave={() => void withGameRead(game, () => download(gameFileName(game), backupJson(game), 'application/json'))} onDiscard={() => void discard(game.config.id, gameLabel(game))}
      addToTeam={(() => {
        const target = !currentGameBinding ? addTargetFor(game) : null;
        const offer = target && gameActions({ role: null, row: null, userId: accountId, unsent: 0, online: true, teamGame: false, copy: 'device-only',
          holder: 'this-device', lifecycle: game.view.status === 'complete' ? 'final' : 'live', addTarget: target }).addToTeam;
        return target && offer?.allowed ? { teamName: target.team.name, onAdd: () => { setDialog(null); void addGameToTeam(game); } } : null;
      })()}
      discard={(() => { const offer = discardFor(game.config.id); return { disabled: disabled || saveStatus === 'failed' || !!saves.current.pending || updateAction === 'working' || (!offer.team && !offer.device), reason: !offer.team && !offer.device ? offer.reason : null }; })()} />}
    {gameRoute && !accountOpen && dialog === 'last' && game && gameVisible && <LastInningDialog state={game} disabled={scoringDisabled} run={run} onClose={() => setDialog(null)} />}
    {gameRoute && !accountOpen && dialog === 'early' && game && gameVisible && <EarlyEndSheet state={game} note={earlyNote} onNote={setEarlyNote}
      disabled={scoringDisabled} onClose={() => setDialog(null)}
      onConfirm={() => void run({ type: 'endHalf', reason: 'early', note: earlyNote.trim() }).then(ok => { if (ok) setDialog(null); })} />}
    {importChoice && <Dialog title="Add imported games to a team" onClose={() => setImportChoice(null)}>
      <p>Choose the team these games belong to. Games added to a team upload to the cloud, where every member of the team can see them.</p>
      <div className="button-row import-teams">{importChoice.teams.map(t => <button key={t.teamId} type="button" className="secondary"
        onClick={() => { const { file } = importChoice; setImportChoice(null); void importAll(file, { teamId: t.teamId }); }}>Add to {t.name}</button>)}
        <button type="button" className="quiet" onClick={() => { const { file } = importChoice; setImportChoice(null); void importAll(file, 'device'); }}>Keep on this device only</button></div>
    </Dialog>}
  </div></PreviousGame.Provider>;
}
