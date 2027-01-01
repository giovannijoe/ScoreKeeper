# Design Document: v1.3.x Team and game navigation

**Status: approved by Giovanni 2026-12-30 (D-101).** It implements `requirements.md` in this folder and was written without Kiro's spec workflow (D-101). Line numbers refer to `feature/v1.3.x` at `83090a8`.

## Overview

The release adds no Server rule, migration, RLS policy or persisted format, with one item still to verify: whether a Captain may read a team-discarded game's events (Requirement 14). Task D4 checks that against the real stack before building on it. If the Server refuses the read, that work stops and comes back to Giovanni.

Every change stays in its layer:
- New pure functions go in `src/domain/` and `src/sync/`.
- New reads go in `src/sync/engine.ts`.
- Capabilities go in `src/sync/permissions.ts`.
- Screens only present.

Statistics stay derived from plays. Library writes stay in `src/storage/persistence.ts`.

### Delivery plan

| Branch | Content | Requirements | Red-first tests | Depends on |
|---|---|---|---|---|
| `feature/v1.3.x` (direct) | The approved spec; #133 wording | 33 | W1 (`v13x-wording.spec.ts`) | none |
| `v1.3.1` (WP-6) | Game page, its entry points, launch landing, one game file | 6 to 13, 15 to 17 | G1 to G8, G10 to G12 (`v13x-game-page.spec.ts`) | none |
| `v1.3.2` (WP-4) | The team's season from its cloud record, Last 5 order, labels and Add to team | 1 to 5 | written first on the branch (task C1) | `v1.3.1` merged (shared files `StatsViews.tsx`, `TeamDashboard.tsx`) |
| `v1.3.3` (WP-7) | One team screen, Discarded games in Games, Return to scoring, Home sections, main action, Account links | 14, 18 to 29 | S1 to S8, G9 (`v13x-team-screen.spec.ts`), R1 to R6 (`v13x-return-to-scoring.spec.ts`) | `v1.3.1` merged (the Game page) |

WP-6 owns every entry point that opens the Game page, so its tests can pass on `v1.3.1` without WP-7. Those entry points are:
- Home "In progress" (Follow) and "Recent scores" (View game) (D-103)
- the team's Games "In progress" (D-106) and "Final games"
- the Started card
- Stats → Games
- "View Game Summary"

WP-6 also merges the in-progress lists into one "In progress" card and names "Scheduled games" and "Recent scores" (D-103). WP-7 then completes Home: the section order, past-dated scheduled games, "Join a team" and "Quick game".

## Architecture

| Layer | File | Change |
|---|---|---|
| Routes | `src/appRoute.ts` | New route key `game-page` for `#/games/<id>/<view>`, with `gamePageHref` and `gamePageFromHash`. `navFor` takes the origin. `resolveAppRoute` takes `scoringHere` (D-93) |
| Routes | `src/useAppRoute.ts` | History entries carry the full origin hash. Adds `goHref(href)` and `replaceHref(href)` |
| Domain | `src/domain/export.ts` | `gameFileName(state)` (D-92) |
| Domain | `src/domain/library.ts` | `orderGames` (D-99) replaces `sortGames`; `seasonView` takes an explicit scope; `seasonCsv` states its scope (WP-4) |
| Domain | `src/domain/teamActions.ts` | `primaryTeamAction` reads copy facts and gains `follow` (D-95 (3), D-102). `homeSections` returns the D-95 (2) sections (WP-7) |
| Domain | `src/domain/teams.ts` | `upcomingPlans(team, today)` lists past-dated scheduled games last and marks them (WP-7) |
| Domain | `src/domain/rollingLineup.ts` | Source by team ID with the D-99 order, never a name match or event time (WP-4) |
| Sync | `src/sync/permissions.ts` | `gameActions(input)` and the `restoreGames` capability. Takes over `mayReopen` (`gameIntegrity.ts:9`) and the take-over rule now inline in `Cloud.tsx:172-175` |
| Sync | `src/sync/gamePage.ts` (new, pure) | `gamePageSource` chooses where a Game page reads its game from |
| Sync | `src/sync/teamSeason.ts` (new, pure) | `teamSeasonGames`: the game IDs a cloud team's season counts, and those this device must fetch (WP-4, D-105) |
| Sync | `src/sync/engine.ts` | `peekGame(gameId, options)`: a read-only fetch with no cache or library write. `teamFetchedAt(teamId)` for the offline label |
| Sync | `src/sync/gameParity.ts` | Removed (WP-4, #124) |
| Components | `GamePage.tsx` (new) | The Game page (WP-6) |
| Components | `ReturnToScoring.tsx` (new) | The Return_Bar (WP-7) |
| Components | `JoinTeam.tsx` (new) | Join a team, extracted from `Cloud.tsx:737-747`, used by Account and Home (WP-7) |
| Components | `Panels.tsx` | `Scorebook` gains `readOnly`. The default output is unchanged, so the `scorebook` baseline stays |
| Components | `Home.tsx`, `TeamDashboard.tsx`, `Teams.tsx`, `StatsViews.tsx`, `Cloud.tsx`, `Setup.tsx`, `GameControls.tsx`, `App.tsx` | See the sections below |
| Styles | `src/styles.css` | `.game-page` and `.return-bar` rules appended in new sections at the end (cascade rule); existing rules are not moved |

## Routes and Back (Requirements 6, 9, 17, 20)

**Address.**
- `gamePageFromHash` parses `#/games/<encoded id>/<view>` the way `teamRouteFromHash` (`appRoute.ts:17-28`) parses team addresses. A missing or unknown view gives `summary`, and malformed encoding gives `null`.
- The route key `game-page` deliberately does not start with `game/`. That keeps the no-game redirects (`appRoute.ts:48-52`) and `gameRoute` (`App.tsx:427`) from treating it as a scoring screen.
- The hash normaliser at `App.tsx:481-484` skips it, as it already skips `team`.

**Origin.**
- `go()` already pushes `{ diamondLedgerFrom: <route key> }`. It will also push `diamondLedgerFromHash: <full hash>`, so that a team ID, a team section or the Stats Games view survives Back.
- Opening a team (`openTeamSection`, `App.tsx:466-471`) and Account's Team access (`Cloud.tsx:720`) currently set `location.hash` directly. They switch to `goHref`, so both record their origin.
- Changing a Game page view or a team section calls `replaceHref`, which keeps the entry's origin. Back therefore leaves the screen in one step (Requirement 6.1).

**Back.**
- On the Game page and the team screen, "← Back" calls `history.back()` when the entry has an in-app origin. Otherwise it goes to the fallback:
  - a team game falls back to its team's Games;
  - other games fall back to Stats → Games;
  - the team screen falls back to `#/teams`.
- Browser Back keeps following history.
- Stats remembers its Games view in the address (`#/stats` with the view in history state), so Back lands on Games, not Season (G1).

**Shell.**
- `navFor` gets the origin. A Game page opened from a `game/*` route keeps Game_Nav, with the origin tab as the current one. Anything else gets App_Nav when signed in, and no bar for guests.
- `gameNavShown` (`App.tsx:1112`) derives `tab` from the origin in that case.

**Launch landing (D-93).**
- `resolveAppRoute`'s bare-launch line (`appRoute.ts:43`) becomes `return scoringHere ? 'game/score' : 'home'`.
- `App.tsx` computes `scoringHere = !!game && game.view.status !== 'complete' && !notScorer`, using the `notScorer` facts at `App.tsx:418-419`.
- A guest's own unfinished game is Scoring_Here; a Final or a followed copy is not.

## Game page (Requirements 6 to 8, 10 to 13, 15, 16)

**Where it reads the game.** `gamePageSource(gameId, facts)` returns the first of these that applies:
1. `slot`: the Scoring_Slot holds this game ID. The page renders that state and never writes it.
2. `cloud`: the Game_Index lists the game and the network is available. The page uses `engine.peekGame(gameId, { allowDiscarded })`, which calls `gateway.gameConfig` and `gameEvents` and verifies the hash chain the way `downloadGame` (`operations.ts:126-154`) does.
   - It returns the state in memory and never calls `putGameCache` or any library write. A device's removal choice therefore stands (Requirement 13.1).
   - Reading the cloud first keeps a followed copy current after sync. If the network path fails, the page falls back to the library copy.
   - `allowDiscarded` is set only for a Captain (Requirement 14).
3. `library`: a copy is in this device's library and the game is not listed, or the device is offline. The page reads it with `readGameCopy` (`persistence.ts:104`) and replays it with `importBackup`.
4. `listed`: the game is listed, the device is offline, and there is no copy. The page shows the date from the Game_Index row and the opponent from the team's scheduled game when it was started from one. **Review point:** a listed game that was not started from a scheduled game has no stored opponent on the device, so it shows the date only. Requirement 13.2 asks for the opponent too.
5. `unavailable`: the account cannot read the game. The page shows "This game isn’t available to this account." and no field of the game, using the same read check as `mayReadGame` and `canReadScopedGameTeam` (Requirement 16).

**What it shows.** `GamePage.tsx` is a `region` named "Game page" containing:
- the matchup heading (`matchup()` in `library.ts:223`, as Stats uses);
- the date, the result and the copy-state pill;
- the group "Game page views".

The three views:
- **Summary** reuses `BoxScore` without `onBack`.
- **Play-by-play** wraps `Scorebook` with `readOnly`. That drops the undo note, `PendingResolver` and the per-entry Undo buttons (`Panels.tsx:33`, `:35`, `:40`) inside a region named "Play-by-play".
- **Game file** offers "Save game file" (Requirement 15) and the game's CSVs (`statsCsv`, `playByPlayCsv`, `inningsCsv`, `activityCsv`, `export.ts:29-79`). These are passed the page's state instead of the slot's (`App.tsx:1095-1102` gain a `state` parameter).

**Actions.**
- `gameActions(input)` in `permissions.ts` returns each action with `{ allowed, reason }`:
  - Resume
  - Score this game (claim, when nobody scores a live team game)
  - Take over scoring
  - Reopen this game
  - Discard for the team
  - Discard from this device
  - Remove from this device
  - Restore
  - Save game file
  - Add this game to <team> (WP-4)
- Its input is the Team_Role, Owner, Device_Team, the Game_Index copy state and holder, the lifecycle, and whether the account scored the game.
- It absorbs the rules that live outside the mirror today: `mayReopen` (`gameIntegrity.ts:9`, re-exported so existing callers keep working), the take-over rule (`Cloud.tsx:172-175`, `:685`) and the D-25 discard rule already in `gameDiscard` (`permissions.ts:103`).
- The page renders only what it returns. A disabled action gets `aria-describedby` with its reason, as `DiscardGame` does today (`StatsViews.tsx:50-55`).

**Entry points, all repointed to `gamePageHref(id)`.**
- Stats → Games rows (`StatsViews.tsx:42`, `:61-80`). The inline box score, "← All games" and "Download JSON backup" leave Stats; Discard moves to the page.
- "View Game Summary" (`TeamDashboard.tsx:249-251`, `App.tsx:1418`).
- The Started card's "Open game" (`Teams.tsx:401-404`) for a game this device does not score. A game this device scores keeps Resume.
- Home "Recent scores" ("View game") and "In progress" ("Follow" for a game this device does not control, D-103). Both are built from the Game_Index in `homeSections`; "Live in my teams" means the holder is another device.
- The team's Games:
  - "In progress" ("Follow", D-106) and "Final games" ("View game") replace the plain "Saved games" list (`Teams.tsx:405-407`).
  - "On this device only" lists device games; its labels arrive in WP-4.

**Followed games.**
- The page re-reads its source after each sync that changes the game's version, using the `snap.index` emission (`engine.ts:801`). It shows new accepted plays and the Final within one sync (Requirement 11).
- Home "Unfinished games" with Resume for a teammate's game ends. That is the IA-06 fix, completed in WP-7.

## One game file (Requirement 15)

- `gameFileName(state)` in `export.ts` returns `diamond-ledger-<date>-<opponent>.json`, replacing every non-alphanumeric run in the opponent with `-`. This is the rule `downloadGame` uses today (`App.tsx:1056-1060`).
- Every download of a game's JSON uses it, replacing `BACKUP_NAME` (`App.tsx:101`, `:1385`, `:1563`, `:1576`).
- The label is "Save game file" in Game ⋯ (`GameControls.tsx:113`), on the Game page, and in the About help (`App.tsx:1550`).
- The file content stays `backupJson(state)`, so the stored format is unchanged.

## Team record and season (WP-4, Requirements 1 to 5)

**Counted games (D-87, D-79, amended by D-105).** `teamSeasonGames(index, teamId, year, dateOf)` returns `{ counted, fetch }`.
- Every listed game of the team counts when `lifecycle === 'final'` and `acceptedVersion !== null` (from `GameIndexEntry`, `gameIndex.ts`), whatever this device holds. A reopened game is live again (D-104) and leaves the season until Final.
- `fetch` lists the counted games whose accepted log is not this device's copy (no copy, a removed copy, a behind or unproven copy, or unsent plays). During each sync the engine downloads and verifies those games into its sync cache (`downloadGame`, the game cache, never the library), and `engine.seasonStates` replays them from the cache, also offline. A device's removal choice keeps the library copy away; it never changes the season (D-105 (3)).
- No coverage line is shown (D-105 (2)). Stats → Games and the team's lists include these cached games, so a Captain can open each one's Game page and discard it for the team (D-105 (4)).
- Superseded: the first version counted only games whose local plays equalled `acceptedVersion` with `unsent === 0`, and showed "N of M games are on this device".

**Season view.**
- `seasonView(all, scope, filter)` takes `scope = { teamId, teamName, year, gameIds, timeOf }` in place of the name key (`library.ts:113-117`).
- `seasons()` and the Stats picker (`StatsViews.tsx:65-82`) list cloud teams by team ID and year.
- Callers in `TeamDashboard.tsx:109-121`, `App.tsx:1081-1093` and `clutch.ts:70` pass the scope. The name rules `sameTeam` (`TeamDashboard.tsx:70-71`), `dashboardOpenGame` (`App.tsx:461-464`) and the team Games `mine` filter (`Teams.tsx:357-361`) move to the team ID: the binding, `deviceTeamId` or the Game_Index team.

**Order (D-98, D-99).**
- `orderGames(games, timeOf)` sorts by date descending, then by `timeOf(gameId)` descending, with an empty time sorting after a timed game, then by game ID ascending.
- `timeOf` maps `startedGameId` and `pendingStartGameId` to `ScheduledPlan.time` (`teams.ts:31-34`) from the teams already passed to these screens.
- It replaces:
  - `sortGames` (`library.ts:63-65`, which uses `savedAt`);
  - `recentFirst` (`teamActions.ts:85-89`);
  - the date-only sort in `Teams.tsx:361`;
  - `previousFinal`'s event-time tie-break (`rollingLineup.ts:19`, `:28`).
- No recorded timestamp is read. Last 5 is `orderGames(...).slice(0, 5)` over the counted games.

**No season signed out or for a device team (#121).**
- Stats keeps Games and drops Season for guests and Device_Teams, with the sentence: "Season statistics are for cloud teams. Sign in and add this team to the cloud to see them."
- The team screen drops its KPIs for a Device_Team, with the same sentence.
- "Season stats CSV" is offered only with a cloud season (`App.tsx:1505`).

**Offline (#122).**
- `engine.teamFetchedAt(teamId)` reads `CachedTeam.fetchedAt` (`syncStore.ts:27`).
- While the engine reports offline, or the last pull failed, the season header reads "As of <time>, last sync". After the next good pull the label clears.

**Season CSV (#132).** `seasonCsv(view, scope)` writes one header row: the team, the year, the filter ("All games" or "Last 5 games") and the number of games covered.

**Labels and Add to team (#69, D-100).**
- "On this device only" replaces "On this device" in TEAMS (`Teams.tsx:206`), and is added to "Playing for" (`Setup.tsx:181`), Home My teams and Stats → Games for device games whose name matches a cloud team.
- A downloaded teammate's copy keeps its copy-state label (#46).
- "Add this game to <team>" appears on the Game page and in Game ⋯ when `gameActions` allows it: the account is Scorer or above on that team, and the game is unlinked.
- The confirmation names the team and who will see the game.
- A library game is linked through `importLibrary`'s relink path (`persistence.ts:380-419`, `linkReadable: true`).
- The open game is linked through `saveGame` with the binding (`persistence.ts:257`), then `engine.assign` (`engine.ts:956`). The D-77 discarded-ID check (`App.tsx:1040-1043`) runs first.

**Removed.** `src/sync/gameParity.ts`, `tests/v09/gameParityFixtures.ts`, `tests/v09/game-parity-report.ts`, the parity cases in `tests/v09/game-index.test.ts:88-130`, and `docs/cloud/sync.md:172-176`.

**Gates (#123, #124).**
- Live pilot check 12 joins `tests/pilot/scenarios/season.ts` in a `season` group (`tests/pilot/plan.ts`). Its deterministic CI version goes in `tests/browser/pilot-helpers.spec.ts`, following check 11.
- `scripts/ops/team-final-games.sh` lists each development team's counted Final games by year, with short IDs, opponent and date, and flags same-date, same-opponent pairs. It follows `lib.sh` and the `dev-pooler.mjs` connection, runs inside `BEGIN READ ONLY`, writes `${SK_LOG_DIR:-/tmp/sk-ops}/team-final-games.log`, and prints no emails or keys. Giovanni runs it, since it needs the database password.

## Team screen (Requirements 18 to 25, 14)

**One screen.**
- Signed in, TEAMS rows show the team name as a button named "Open <team>". It opens `TeamDashboard` through `openTeamSection`; Home already uses the same name (`Home.tsx:108`).
- "Edit <team>" and the older editor (`Teams.tsx:159-180`) stay for guests only.
- Signed-in "Create team" saves the team and opens its dashboard. It no longer opens the "New team" editor (`Teams.tsx:181-185`).

**In-game Teams (D-94 (2)).**
- The game tab `teams` (`App.tsx:1497`) renders `TeamDashboard` for the game's team inside the game shell, with Game_Nav.
- The game's team comes from `currentGameBinding.teamId`, else the library row's `deviceTeamId`, else the Game_Index team.
- A game with no saved team keeps today's `Teams` list, so `setup-layout.spec.ts:145-156` stays.

**Hidden Access.**
- When `caps.access` is false and the team is not a Device_Team, the sections group is followed by "Captains manage members and invitations."
- A link to `access` replaces its address with `overview` and shows the same line, instead of the silent fallback at `TeamDashboard.tsx:222`.

**Back.** The dashboard gains "← Back", wired as described under Routes and Back.

**Discarded games (#85, D-94 (4)).**
- `DiscardedGames` moves from `TeamAccess` (`Cloud.tsx:285`) to the Games section. It becomes a `section` region named "Discarded games" with the retention line, and each item gets "View game" and "Restore".
- It is gated by the new `restoreGames` capability (Captain, D-25), added to `TeamCapabilities` (`permissions.ts:17-36`, `NOTHING` at `:40`, the device branch at `:50`).
- "View game" opens the Game page with `allowDiscarded`.

**Quick links (#71).** The panel at `TeamDashboard.tsx:360-366` is removed. Schedule Game stays the main action for Co-Captains and above, and Roster stays a section.

**Signed-in TEAMS (D-94 (5)).**
- The `Teams` back button and the `restore-section` (`App.tsx:1323`, `:1529`) are not rendered on signed-in TEAMS.
- The same restore picker appears in Stats → Games, labelled "Open a game file".
- The `team-files` row (`Teams.tsx:224-228`) moves to Account for signed-in users.
- Guests are unchanged.

**A Standard User's device team (#131).**
- Signed in, `canCreate` becomes true. When the account cannot create cloud teams (`canCreateTeams` false), the form saves through `writeScopedTeam` with no cloud intent (`persistence.ts:537-559`), which makes a Device_Team.
- The note "League Admins create cloud teams…" moves below the form.
- No Server call is made.

## Return to scoring and Home (Requirements 26 to 29)

**Return_Bar.**
- `ReturnToScoring.tsx` renders one `button.return-bar` just before `BottomNav` and `AppNav` (`App.tsx:1531-1532`).
- It shows when Scoring_Here and Game_Nav is hidden. That covers app screens, guest screens and `#/game/account`.
- Its name is "Return to scoring · <teamName> vs <opponent> · <Top|Bottom> <inning>". It uses `halfName`, moved from `GameEnding.tsx:9-10` to a shared export.
- A tap calls `setTab('score')`, as the guest "Resume game" button does (`App.tsx:1443`).
- **Styles, using tokens (D-96):**
  - `min-height: var(--tap)`, full width up to `--nav-width`, `--space-*` padding, `--shadow-nav`;
  - `position: fixed` above App_Nav, offset by the nav height and the safe area, or at the bottom on guest screens;
  - `z-index` below dialogs (`.modal-backdrop` uses 20);
  - `.app.has-return` adds the bar's height to the bottom padding (next to `.app.has-nav`, `styles.css:949-951`), so the bar never covers content.

**Home.**
- `homeSections` (`teamActions.ts:121-151`) takes the Game_Index and `today`, and returns `scoringHere`, `live`, `nextUp`, `recentFinals` and `myTeams`.
- `Home.tsx` renders, in order:
  - In progress (Resume only for a game this device controls, otherwise Follow; D-103)
  - Scheduled games (`ScheduledGame`, with "Not started · <date>" for a past date)
  - Recent scores (View game)
  - My teams
  - Join a team (`JoinTeam`)
  - Quick game (the existing Start Quick Game button)
- `upcomingPlans(team, today)` (`teams.ts:182-184`) lists today's and future scheduled games first, then past-dated ones.

**Main action (D-95 (3), D-102).**
- `primaryTeamAction` takes per-game `{ copy, holder, lifecycle }` for the team's games, by team ID, in place of `hasNonFinal`'s name-matched games (`teamActions.ts:193-196`). The first match wins:
  - `resume` for a `scoring-here` game, or an unfinished Device_Team game;
  - `start` or `prepare` for the next upcoming scheduled game;
  - `follow` for a live game whose holder is another device;
  - `schedule`;
  - `summary`.
- `TeamDashboard.tsx:228-262` adds "Follow Live Game", which opens the Game page.

**Account and Home links.**
- Account gains "Rule profiles", which calls `go('rules')`. `RuleProfiles`' Back allows `account` (`App.tsx:1396`).
- `JoinTeam` keeps Account's form and is reused on Home.

## Wording (Requirement 33)

- `Setup.tsx:176` changes to "Edit the scheduled game".
- `App.tsx:758` ends "…or edit the scheduled game."
- No other user-visible "plan" was found. The remaining hits are class names (`plan-list`) and fake-gateway error text, which users never see.

## Authorization and the capability mirror

- No Server rule changes. `gameActions` and `restoreGames` mirror rules the Server already enforces (D-25, D-27, the take-over rule).
- `tests/v09/properties-permissions.test.ts` and `tests/v09/v096-properties.test.ts` gain the new fields, so the mirror keeps matching the fake cloud.
- Moving `mayReopen` and the take-over rule into `permissions.ts` removes the duplicates IA-13 found.
- Captain means role `owner` and Owner means `owned_by` throughout. Neither new capability depends on the Owner.

## UI, roles, states and visual changes

| Screen | Change | Roles and states | Baselines expected to change (360x800 and 390x844, normal text) |
|---|---|---|---|
| Game page (new) | New screen | Viewer to Owner; slot, library, cloud, listed, unavailable; live, Final, discarded (Captain) | none (no baseline yet) |
| Stats → Games | Rows open the Game page; Open a game file; no season for guests (WP-4) | Guest, signed in | `stats-season` (guest season removed, `v1.3.2`) |
| Home (signed in) | Cards (D-103), Return_Bar | Scoring here, following, none | `home-dashboard` (`cloud-visual.spec.ts:90`) |
| Team screen | Back, hidden-Access line, no Quick links, Live/Final/Discarded in Games, KPIs from the team season | Owner, Captain, Co-Captain, Scorer, Viewer, Device_Team | `team-overview` (`cloud-visual.spec.ts:94`) |
| Account | Rule profiles, team files, Return_Bar | Signed in, in a game | `cloud-account-unsynced` (`:107`), `cloud-conflict` (`:128`) |
| Game ⋯, Setup | "Save game file", "Edit the scheduled game" | Scorer and above | none captured |

- Unchanged by design: `setup`, the `score-*` screens, `scorebook` (default `Scorebook` render), `more`, the guest `teams` screen and `cloud-scoring-elsewhere`.
- At 200% text, only the existing suites run (D-58).
- The touch-target suite already probes every control on Home and Team Overview (`touch-targets.spec.ts`), so it covers the Return_Bar there. No new accessibility suite is added (D-58).

**`docs/ux/design-system.md` sections to update:** Navigation contexts (`:66`), Screens (`:75`: shell, Home, Team Dashboard, Account & sync, Game navigation, Stats), Copy states and Discard (`:148`), Large text (`:175`), Visual changes (`:190`), plus a new Game page entry.

## Testing strategy

**Red-first browser tests**, already written and confirmed red on `36e238e`, move to their branch in the first task of each sub-branch. Each sub-branch merges only when its tests are green.

**Unit and property tests written with the code** (task numbers in `tasks.md`):
- `tests/v09/v13x-game-route.test.ts`: address parsing, unknown views, encoded IDs, the shell chosen from the origin, and D-93 launch landing (B2, B6).
- `tests/v09/v13x-game-actions.test.ts`: the `gameActions` table by role, copy state and lifecycle, with reasons (B3).
- `tests/v09/v13x-game-file.test.ts`: `gameFileName` for spaces, punctuation and accents in the opponent (B8).
- `tests/v09/v13x-game-page.test.ts`: `gamePageSource`. `tests/v09/sync-engine.test.ts` adds `peekGame` cases: no cache or library write, a refused read, offline (B4).
- `tests/v09/v13x-game-page-properties.test.ts` (G4): fast-check sequences of open, view and Back across entry points leave the slot's events and stored state unchanged (B4).
- `tests/v09/v13x-team-season.test.ts`: counted, listed, missing, unproven and discarded games, offline. `tests/v08/library.test.ts` adds the D-99 order: a doubleheader with and without times, and an imported game whose event times fall on a later date (C1).
- `tests/v09/team-actions.test.ts`: the main action and `homeSections`. `tests/v09/navigation.test.ts`: team origins and Back (D2, D8, D9).

**Existing tests that change with their decision**, in the same commit as the code and never weakened (Requirement 31):
- **`v1.3.1`:**
  - `tests/v09/navigation.test.ts:10`, `:33` and `v096-properties.test.ts:417-426` (D-93);
  - `stats-library.spec.ts:171-188`, `touch-targets.spec.ts:231`, `cloud.spec.ts:280` (D-91);
  - "Save game file (JSON)" in `v092-teams-games.spec.ts:151,153`, `export-restore.spec.ts`, `quick-setup.spec.ts:178`, `discard-backup.spec.ts:77` and `tests/browser/README.md` (D-92);
  - `v096-team-dashboard.spec.ts:201-202`, `:432` and `v125-discard-everywhere.spec.ts:37`: following moves from a read-only Score view to the Game page (D-91 (2)), and the Final-within-one-sync assertions move with it.
- **`v1.3.2`:**
  - `tests/v08/library.test.ts:55`, `63`, `186`, `201`, `217`, `229`; `team-actions.test.ts:110-121`; `v096-properties.test.ts:222`; `rolling-lineup.test.ts:74-91` (D-87, D-99);
  - the `seasonView` callers in `box-score.test.ts:52`, `clutch-view.test.ts:33,193`, `v093-courtesy.test.ts:145-168`, `stats-clutch.spec.ts:22`;
  - the guest season tests in `stats-library.spec.ts` (`:43`, `:69-150`, `:213`, `:329`) move to a signed-in cloud team or to unit tests on `seasonView`, keeping every expected figure. `:213` (a live game in the season) changes with D-79.
- **`v1.3.3`:**
  - `v096-team-dashboard.spec.ts:106`, `:134` (main action and Quick links at `:166`, `:182`, `:191`), `:247`, `:268` (Quick links at `:278`; hidden-Access line absent), `:400`, `:445`, `:465`;
  - `cloud.spec.ts:69`, `:226`, `:254`, `:286`; `scheduled-commit.spec.ts:28`, `:88`; `v092-cloud.spec.ts:39`, `:42`, `:57`; `v096-account.spec.ts:45`;
  - `v095-scheduling.spec.ts:34`, `:105`, `:118`; `v122-prepared-games.spec.ts:32`, `:34`; `team-mobile.spec.ts:46`; `v096-navigation.spec.ts:227`, `:239`;
  - the helpers `cloud-support.ts` `makeTeam` and `openTeams` change with the control they pass through, keeping every assertion.
- **`feature/v1.3.x`:** `v122-prepared-games.spec.ts:118` (D-97).

**Server and live checks.**
- The database gates run only for D4's discarded-game read, as a real-stack contract case (`scripts/ops/local-db-test.sh --reset --contract`).
- Device acceptance for each sub-branch runs its pilot scenarios:
  - `v1.3.1`: reconciliation checks 7 and 13.
  - `v1.3.2`: check 12 (#123).
  - `v1.3.3`: IA audit pilot steps 5 and 6, and reconciliation check 2.

## Risks

| Risk | Mitigation |
|---|---|
| The Server refuses a Captain's read of a discarded game's events | D4 verifies first; if refused, the preview stops and comes back to Giovanni with options |
| Removing the guest season changes many Stats tests | Assertions move to a signed-in team or to unit tests with the same figures; none is deleted |
| A followed game no longer opens in the Scoring_Slot, so follower tests change | The Final-within-one-sync and copy-state assertions move to the Game page |
| The Return_Bar covers content or crowds App_Nav | `.app.has-return` padding; the touch-target suite on Home and Team Overview; review at 360x800 first |
| An origin stored in history state is lost by opening a new tab | Back falls back to the team's Games, Stats → Games or `#/teams` (Requirements 9.2, 20.2) |
| `makeTeam` is used across many specs | Change the helper once, keep every assertion (`tests/browser/README.md`) |

## D-84 compliance (design)

| Principle | Design |
|---|---|
| Cloud-first, offline resilient | The cloud record decides the season (Team record and season); `peekGame` reads without writing; the Game page and the Return_Bar work offline from local copies; guests and Device_Teams stay local |
| One entity, one consistent experience | One Game page address per game ID and one team screen per team ID from every entry point (Routes and Back, Team screen); actions come from one `gameActions` mirror |
| Minimum user intervention | No prompt when viewing or returning; hidden sections explain themselves; Add to team is the one confirmed decision; coverage and the offline time are stated, not asked |
