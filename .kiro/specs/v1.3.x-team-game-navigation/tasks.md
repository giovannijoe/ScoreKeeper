# Implementation Plan: v1.3.x Team and game navigation

**Status: approved by Giovanni 2026-12-30 (D-101).** Implements `requirements.md` and `design.md` in this folder (D-101).

**Wave 5 amendment: recorded 2026-12-31 (D-109 to D-114); Giovanni approves this amendment by merging the docs-only PR.** Tasks 2 to 12 are planned, not started.

## Conventions

- Each task names the tests it adds or changes and the acceptance criteria it satisfies (`_Requirements: 6.1, 9.2_`). Tests come before or with the code, never after the PR.
- A finished task gets one short "Done:" line. Review history goes in `.agents/` or the commit message.
- A sub-branch starts from the current `origin/feature/v1.3.x` in its own worktree and raises the About label to its version (D-90).
- Local checks for every task (`cost-discipline.md`):
  - `npm test` for the touched modules;
  - `npm run typecheck`;
  - `npm run build`;
  - the branch's red-first spec files.

  The full browser and visual suites run in CI.
- Every UI task follows D-96 (Requirement 30): existing components and `src/tokens.css` tokens, 360x800 and 390x844 first, 48px targets (44px minimum), accessible names and focus order, and appended CSS only.
- Existing tests change only with the decision or issue named in Requirement 31.2, in the same commit, and keep every assertion.
- The red-first browser tests already exist on the local branch `spec/v1.3-navigation` and fail on `36e238e` at their first new step:
  - `tests/browser/v13x-support.ts`
  - `v13x-wording.spec.ts`
  - `v13x-game-page.spec.ts`
  - `v13x-team-screen.spec.ts`
  - `v13x-return-to-scoring.spec.ts`

## A. `feature/v1.3.x`, direct commits

- [x] A1. Commit the approved spec and the shared test helpers to `feature/v1.3.x`
  - Done. Approved spec and helpers committed on `feature/v1.3.x` (`d601d85`).
  - Commit `requirements.md`, `design.md` and `tasks.md`, and `tests/browser/v13x-support.ts` (no spec file uses it yet, so nothing turns red).
  - _Requirements: 32.1_

- [x] A2. Say "scheduled game" on screen, never "plan" (#133, D-97)
  - Done. W1 and the six prepared-game tests passed; committed on `feature/v1.3.x` (`8343ed0`).
  - [x] A2.1 Add `tests/browser/v13x-wording.spec.ts` (W1) and confirm it fails at "Edit the scheduled game".
    - _Requirements: 33.1_
  - [x] A2.2 Reword `Setup.tsx:176` to "Edit the scheduled game", and make the message at `App.tsx:758` end "…or edit the scheduled game.". In the same commit, change `v122-prepared-games.spec.ts:118` to the new label. W1 turns green.
    - _Requirements: 33.1, 33.2, 31.2_

## B. `v1.3.1` WP-6 Game page (#82, #55)

- [x] B1. Create the `v1.3.1` sub-branch with its red-first tests
  - Done. Branch and red-first tests; About reports `v1.3.1` (`d28836b`).
  - Create `v1.3.1` from `origin/feature/v1.3.x` and raise About to `v1.3.1`.
  - Add `v13x-game-page.spec.ts` (G1 to G8, G10 to G12). Run it and confirm each test is red at its first new step.
  - _Requirements: 32.1_

- [x] B2. Game page address, origin and launch rule in the route model
  - Done. Route tests 13/13 pass (`c74fb73`).
  - [x] B2.1 Write `tests/v09/v13x-game-route.test.ts` first:
    - `gamePageFromHash` handles views `summary`, `plays` and `file`, a missing or unknown view (gives `summary`), an encoded ID and malformed encoding;
    - `navFor` chooses Game_Nav for a `game/*` origin and App_Nav otherwise;
    - `resolveAppRoute` sends a bare launch to Score only when `scoringHere` is set.
    - _Requirements: 6.1, 9.1, 17.1, 17.2_
  - [x] B2.2 Implement it:
    - in `src/appRoute.ts`: the `game-page` route key, `gamePageHref`, `gamePageFromHash`, an origin-aware `navFor`, and `scoringHere` in `resolveAppRoute`;
    - in `src/useAppRoute.ts`: `diamondLedgerFromHash`, `goHref` and `replaceHref`;
    - in `App.tsx`: the hash normaliser at `:481-484` skips `game-page`.

    In the same commit, update `tests/v09/navigation.test.ts:10`, `:33` and `tests/v09/v096-properties.test.ts:417-426` for D-93.
    - _Requirements: 6.1, 9.1, 9.2, 17.1, 31.2_

- [x] B3. One game-action mirror in `src/sync/permissions.ts`
  - Done. Action-mirror tests pass, including the permission property tests (`386a768`).
  - [x] B3.1 Write `tests/v09/v13x-game-actions.test.ts`: a table of every role (Viewer to Owner, plus Device_Team), copy state and lifecycle, listing each action and its reason. Extend `tests/v09/properties-permissions.test.ts` so the mirror is checked against the fake cloud.
    - _Requirements: 10.1 to 10.7_
  - [x] B3.2 Implement `gameActions(input)`. Move `mayReopen` there from `src/sync/gameIntegrity.ts`, re-exporting it from the old file. Make the take-over checks in `Cloud.tsx:172-175` and `:685` read the mirror. `tests/v09/permissions.test.ts` stays green.
    - _Requirements: 10.1 to 10.7_

- [x] B4. Read a game for viewing without writing anything
  - Done. `peekGame` and the G4 property test pass (`8ddf05f`).
  - [x] B4.1 Write `tests/v09/v13x-game-page.test.ts` for `gamePageSource`: the order slot, library, cloud, listed, unavailable. Add `peekGame` cases to `tests/v09/sync-engine.test.ts`:
    - no game-cache, library or slot write;
    - a removed download stays removed;
    - a refused read;
    - offline.
    - _Requirements: 8.1, 13.1, 13.2, 13.3, 16.2_
  - [x] B4.2 Write the G4 property test in `tests/v09/v13x-game-page-properties.test.ts`: any fast-check sequence of open, view change and Back across entry points leaves the slot's events, revision and stored state unchanged.
    - _Requirements: 8.1, 8.3_
  - [x] B4.3 Implement `src/sync/gamePage.ts` (`gamePageSource`) and `engine.peekGame(gameId, options)`. `peekGame` verifies the hash chain the way `downloadGame` does and returns the state in memory only.
    - _Requirements: 8.1, 13.1, 13.2, 13.4, 16.2_

- [x] B5. Build the Game page screen
  - Done. G1, G7 and G11 pass (`9274382`).
  - Add `src/components/GamePage.tsx`:
    - the "Game page" region, the matchup heading, and the "Game page views" group;
    - Summary uses `BoxScore`;
    - Play-by-play uses a new `readOnly` prop on `Scorebook` (`Panels.tsx`), whose default output stays the same;
    - Game file uses CSV exports that take the page's state.
  - Render the `game-page` route in `App.tsx` with "← Back" and the shell taken from the origin.
  - Append `.game-page` styles.
  - G1, G7 and G11 turn green.
  - _Requirements: 6.2, 6.3, 6.4, 9.1, 9.2, 9.3, 12.1, 13.2, 16.1, 16.2, 30.1 to 30.7_

- [x] B6. Point every entry at the Game page, and follow live games there
  - Done. G2, G3/G5, G6 and G8 pass; 146 affected browser tests pass (`fb65a46`).
  - Repoint each entry to `gamePageHref(id)`:
    - Stats → Games rows (removing the inline box score);
    - "View Game Summary";
    - the Started card, for a game this device does not score;
    - the team's Games "In progress" (Follow, D-106) and "Final games" (View game), which replace "Saved games";
    - Home "In progress" (Resume or Follow, D-103) and "Recent scores" (View game), built from the Game_Index.
  - Resume appears only for a game this device scores.
  - The page reads its game again after each sync that changes the game's version.
  - Update `discardForTeam` in `v13x-support.ts` to use the Game page, keeping its assertions.
  - With D-91, update `stats-library.spec.ts:171-188`, `touch-targets.spec.ts:231`, `cloud.spec.ts:280`, `v096-team-dashboard.spec.ts:201-202`, `:432`, `:465` and `v125-discard-everywhere.spec.ts:37`.
  - G2, G3/G5, G6 and G8 turn green.
  - _Requirements: 7.1, 7.2, 8.2, 11.1, 11.2, 11.3, 31.2, 31.3_

- [x] B7. Bare launch goes to Score only while this device is scoring
  - Done. Both G12 tests pass (`fb65a46`).
  - Compute `scoringHere` in `App.tsx` from the `notScorer` facts and the game status, and pass it to `resolveAppRoute`.
  - With D-93, update `v096-navigation.spec.ts:81`.
  - Both G12 tests turn green.
  - _Requirements: 17.1, 17.2, 12.2, 31.2_

- [x] B8. One game file label and name
  - Done. Unit and G10 pass (`fb65a46`).
  - [x] B8.1 Write `tests/v09/v13x-game-file.test.ts` for `gameFileName`, with spaces, punctuation and accents in the opponent.
    - _Requirements: 15.2_
  - [x] B8.2 Implement `gameFileName` in `src/domain/export.ts` and use it wherever a game's JSON is downloaded (it replaces `BACKUP_NAME`). Label the action "Save game file" in Game ⋯, on the Game page and in the About help.
    - With D-92, update `v092-teams-games.spec.ts:151,153`, `export-restore.spec.ts`, `quick-setup.spec.ts:178`, `discard-backup.spec.ts:77` and `tests/browser/README.md`.
    - G10 turns green.
    - _Requirements: 15.1, 15.2, 15.3, 31.2_

- [x] B9. Update `docs/ux/design-system.md` for the Game page: a new Game page entry, Navigation contexts, the Stats paragraph, and the game file under Game navigation.
  - Done. Design system updated with the Game page, navigation, Home and game file.
  - _Requirements: 30.8_
- [x] B10. Device-acceptance fixes on the Game page (#82)
  - Take over scoring confirms as Score does, then opens the game in Score; "Score this game" claims a live game nobody scores (`gameActions.claim`). Test G14 failed on the old wiring at the step where Score opens.
  - The Summary, Play-by-play and Game file views use the Stats tab pill (`.seg.side-pill.stats-tabs`) so they fit on one row at 360px and 390px. Test G13.
  - D-104: a reopened team game follows the cloud until it is Final again (`shownLifecycle`, `shownSummary`, `reopenedCopy` in `src/sync/gameIndex.ts`) on Home, the team's Games and Recent results and the Game page badge; Reopen on the Game page confirms. Tests `v13x-reopened-game.test.ts` and G14.
  - _Requirements: 10.8, 10.9, 30.8_

## C. `v1.3.2` WP-4 team season (#68, #69, #121, #122, #123, #124, #132)

- [x] C1. Create the `v1.3.2` sub-branch with its red-first tests
  - Done. `v1.3.2` from `1d1daff`, About `v1.3.2`. `v13x-team-season.test.ts` and the six `v13x-team-season.spec.ts` tests fail on `1d1daff` at their first WP-4 step; the new cases in `library.test.ts`, `rolling-lineup.test.ts`, `v13x-game-actions.test.ts` and `library-v081.test.ts` fail there too and land with their code.
  - Create `v1.3.2` after `v1.3.1` merges, and raise About to `v1.3.2`.
  - Write these tests and confirm each fails at its first new step:
    - `tests/v09/v13x-team-season.test.ts`;
    - D-99 order cases in `tests/v08/library.test.ts`: a doubleheader with and without times, and an import whose event times fall on a later date;
    - season CSV scope cases;
    - `rolling-lineup.test.ts` cases by team ID;
    - `tests/browser/v13x-team-season.spec.ts`:
      - two devices show equal totals while a same-name local game exists;
      - a guest and a Device_Team show no season, with the sentence;
      - offline shows "As of <time>, last sync";
      - the "On this device only" labels;
      - "Add this game to <team>" is confirmed.
  - _Requirements: 1.1 to 1.8, 2.1 to 2.3, 3.1, 3.2, 4.1 to 4.4, 32.1_

- [x] C2. Count the team's games from its cloud record, in D-99 order
  - Done. `teamSeason.ts` (`teamSeasonGames`, `statsChoices`; counting amended by C10, D-105), `orderGames` and `scheduledTimes`; `seasonView` takes a scope; the name-key figure tests use `tests/v09/seasonScope.ts`.
  - Add `src/sync/teamSeason.ts` (`teamSeasonGames`, returning counted, listed and missing).
  - In `src/domain/library.ts`: `orderGames` (date, then the optional scheduled-game time, then game ID, never a timestamp), and the `seasonView` and `seasonCsv` scopes.
  - Replace `recentFirst` (`teamActions.ts:85-89`) and the date-only sort in `Teams.tsx:361`.
  - With D-87 and D-99, update `tests/v08/library.test.ts:55`, `63`, `186`, `201`, `217`, `229`, `team-actions.test.ts:110-121`, `v096-properties.test.ts:222`, and the `seasonView` callers in `box-score.test.ts:52`, `clutch-view.test.ts:33,193` and `v093-courtesy.test.ts:145-168`.
  - _Requirements: 1.1, 1.2, 1.4, 1.6, 1.7, 1.8, 1.10, 31.2_

- [x] C3. Show the team season on screen, with no season for guests and offline as of the last sync
  - Done. Stats, the team dashboard and More → Export read the team season by team ID; `engine.teamFetchedAt`; guest season assertions moved to a signed-in team or `v13x-season-figures.test.ts`.
  - `StatsViews.tsx`, `TeamDashboard.tsx` and `exportSeason` in `App.tsx` read the team season by team ID. The name rules (`sameTeam`, `dashboardOpenGame`, the team Games filter) move to team ID.
  - Add the coverage note and `engine.teamFetchedAt` for the offline label.
  - Guests and Device_Teams get no season, with the sentence.
  - Move the guest season assertions in `stats-library.spec.ts:43`, `:69-150`, `:329` and `stats-clutch.spec.ts:22` to a signed-in team or to `seasonView` unit tests, keeping every figure. Change `:213` with D-79.
  - _Requirements: 1.3, 2.1, 2.2, 2.3, 3.1, 3.2, 30.1 to 30.7, 31.2_

- [x] C4. Pick the rolling lineup's source game by team ID, in D-99 order
  - Done. `previousFinal` by binding or device team, in `orderGames` order; `rolling-lineup.spec.ts` now scores the previous final for the team.
  - Change `previousFinal` (`rollingLineup.ts`) to use the team ID and `orderGames`, with no name match and no event-time tie-break.
  - Update `rolling-lineup.test.ts:74-91`.
  - _Requirements: 1.5, 1.7, 31.2_

- [x] C5. Label device-only teams and games, and add a game to its team (D-100)
  - Done. Labels in TEAMS, Playing for, Home and Stats; `gameActions.addToTeam` with `addTarget`; `linkGameToTeam` in `persistence.ts` links a library or open game after the confirmation. Needs the independent review (release-process Risky changes) before merge.
  - Show "On this device only" in TEAMS, Playing for, Home My teams and the Stats rows.
  - Add the "Add this game to <team>" case to `gameActions`, with cases in `v13x-game-actions.test.ts`.
  - The confirmation names the team and who will see the game. Link the game through `importLibrary`'s relink path for a library game, or `saveGame` plus `engine.assign` for the open game. The D-77 discarded check runs first.
  - Extend `import-to-team.spec.ts` where it asserts D-67.
  - _Requirements: 4.1, 4.2, 4.3, 4.4_

- [x] C6. Remove the parity report: `src/sync/gameParity.ts`, `tests/v09/gameParityFixtures.ts`, `tests/v09/game-parity-report.ts`, the parity cases in `game-index.test.ts:88-130`, and `docs/cloud/sync.md:172-176`. The index cases stay green.
  - _Requirements: 1.9_
  - Done. The index cases use `tests/v09/gameIndexFixtures.ts`.

- [x] C7. Add the read-only listing script `scripts/ops/team-final-games.sh` (#124)
  - Done. 17 new `test-lib.sh` checks; the query ran on the local stack. Giovanni runs it against development.
  - It lists each team's counted Final games by year, with short ID, opponent and date, and flags same-date, same-opponent pairs.
  - It runs inside `BEGIN READ ONLY`, logs to `${SK_LOG_DIR:-/tmp/sk-ops}/team-final-games.log`, and prints no emails or keys.
  - Add its argument and output checks to `scripts/ops/test-lib.sh`.
  - _Requirements: 5.2_

- [x] C8. Add live pilot check 12 (#123)
  - Done. `season` group, `plan.test.ts` cases, CI version in `pilot-helpers.spec.ts`; the live run is part of R-v1.3.2.
  - Add `tests/pilot/scenarios/season.ts` and the `season` group in `tests/pilot/plan.ts`, with cases in `tests/pilot/plan.test.ts`.
  - Add the deterministic CI version to `tests/browser/pilot-helpers.spec.ts`, following check 11, and a line in the pilot README.
  - _Requirements: 5.1_

- [x] C9. Update the documentation
  - Done.
  - In `docs/project/domain-rules.md`, remove "Until WP-4 ships" from the Season and Last 5 rows.
  - In `docs/ux/design-system.md`, update the Stats and Team Dashboard paragraphs.
  - _Requirements: 1.6, 30.8_

- [x] C10. The season and lists follow the team's cloud record on every device (D-105)
  - Done. The three new tests failed on `b78766f` and pass; `seasonFetches`, the sync-cache fetch, `engine.seasonStates` and `withAcceptedCopies`; the coverage line is gone.
  - Write first: `v13x-team-season.test.ts` cases for counted games this device does not hold and the `fetch` list; a `sync-engine.test.ts` case where a removed Final is fetched into the sync cache, stays out of the library and replays offline through `seasonStates`; a `v13x-team-season.spec.ts` case where a Final removed from this device still counts and lists, shows no "N of M" line, and a Captain discards it for the team from Stats.
  - `teamSeasonGames` counts every Final cloud game of the team; the engine fetches the `fetch` games each sync; Stats, the team dashboard and the season CSV use those copies; the coverage line is removed.
  - _Requirements: 1.1, 1.3, 3.1, D-105_

## D. `v1.3.3` WP-7 team screen, Home and return to scoring (#70, #72, #85, #71, #131)

- [x] D1. Create the `v1.3.3` sub-branch with its red-first tests
  - Done. `v1.3.3` from `7baa1fd`, About `v1.3.3`. The 16 tests were copied from `6cdfe2b`, renamed for D-103 and D-97, and failed at their first new step (`1bc715e`).
  - Create `v1.3.3` after `v1.3.1` merges (and after `v1.3.2`, if it has landed), and raise About to `v1.3.3`.
  - Add `v13x-team-screen.spec.ts` (S1 to S8, G9) and `v13x-return-to-scoring.spec.ts` (R1 to R6). Copy them from `origin/spec/v1.3-navigation` (tip `6cdfe2b`; do not merge that branch's draft spec docs), check them against the approved requirements (including D-103 and D-104), and confirm each is red. Keep that branch until the copy is committed on `v1.3.3`.
  - _Requirements: 32.1_

- [x] D2. Back from the team screen returns to where it was opened
  - Done. `backTarget` in `appRoute.ts`, `goHref` and `replaceHref` for the team screen and Account's Team access, "← Back"; S3 and the `navigation.test.ts` cases pass.
  - Make `openTeamSection` and Account's Team access use `goHref`, and section changes use `replaceHref`. Add "← Back" to `TeamDashboard.tsx`.
  - Add team-origin cases to `tests/v09/navigation.test.ts`.
  - S3 turns green.
  - _Requirements: 20.1, 20.2, 20.3_

- [x] D3. Every signed-in path opens one team screen
  - Done. S1, S7 and S8 pass. A Standard User's new team is written with no account copy (no cloud intent). `visual-fullpage.css`, `touch-targets.spec.ts`, `cloud-visual.spec.ts`, G17 and two WP-4 tests move with the team files and Create team.
  - TEAMS rows show "Open <team>". A signed-in Create team saves the team and opens the dashboard. The older editor is for guests only.
  - A Standard User's Create team makes a Device_Team with no cloud intent.
  - Signed-in TEAMS loses its Back and the restore picker. "Open a game file" moves to Stats → Games, and the team files move to Account.
  - Update `makeTeam` and `openTeams` in `cloud-support.ts`, keeping every assertion.
  - Update `cloud.spec.ts:69`, `:226`, `scheduled-commit.spec.ts:88`, `v092-cloud.spec.ts:39`, `:42`, `:57`, `v096-account.spec.ts:45` and `v096-team-dashboard.spec.ts:400`.
  - S1, S7 and S8 turn green.
  - _Requirements: 18.1, 18.2, 18.3, 24.1 to 24.4, 25.1, 25.2, 25.3, 31.2, 31.3_

- [x] D4. Discarded games in the team's Games, and the Captain's preview
  - Done. S5 and G9 pass.
  - [x] D4.1 Add a real-stack contract case showing that a Captain can read a team-discarded game's events, and run `scripts/ops/local-db-test.sh --reset --contract`. **If the Server refuses the read, stop and report to Giovanni** with options before D4.2.
    - Done. The Server allows the read: new `contract.ts` case, `local-db-test.sh --reset --contract` passed (843 pgTAP, 33 contract).
    - _Requirements: 14.1_
  - [x] D4.2 Add the `restoreGames` capability (Captain), with cases in `properties-permissions.test.ts`.
    - Move `DiscardedGames` from Access to Games as the "Discarded games" region, with the retention line, "View game" and "Restore".
    - Add `allowDiscarded` to `peekGame`, with a case in `sync-engine.test.ts`.
    - S5 and G9 turn green.
    - Done. `restoreGames` with a property case against the fake cloud; `peekGame`'s `allowDiscarded` and its `sync-engine.test.ts` case had shipped in `v1.3.1`.
    - _Requirements: 14.1, 14.2, 22.1, 22.2, 22.3_

- [x] D5. Explain hidden Access, and remove Quick links
  - Done. S2 and S6 pass; the line waits for a known role, so a Captain's Access link is never redirected while the role loads.
  - Show "Captains manage members and invitations." for Co-Captains, Scorers and Viewers. A link to Access replaces its address with Overview.
  - Remove the Quick links panel.
  - With #71, update `v096-team-dashboard.spec.ts:134` (`:166`, `:182`, `:191`) and `:268` (`:278`, plus no line for a Device_Team).
  - S2 and S6 turn green.
  - _Requirements: 19.1, 19.2, 19.3, 23.1, 23.2, 31.2_

- [x] D6. In-game Teams opens the game's team inside the game shell
  - Done. Signed in only (guests keep the list, D-94 (1)). S4 passes. `scheduled-commit.spec.ts` follows the team screen; `v095-scheduling.spec.ts` reaches the Upcoming dialog from TEAMS.
  - Render `TeamDashboard` for the game's team inside the game shell. A game with no saved team keeps the list, so `setup-layout.spec.ts:145-156` stays green.
  - Update `cloud.spec.ts:254` and `:286`.
  - S4 turns green.
  - _Requirements: 21.1, 21.2, 21.3, 31.2_

- [x] D7. Add the Return to scoring bar
  - Done. R1 (both), R2 with the handoff and claim case pass.
  - Add `ReturnToScoring.tsx` and export `halfName`. Append the `.return-bar` and `.app.has-return` styles, using tokens.
  - Add an R2 case to `v13x-return-to-scoring.spec.ts`: no bar after a handoff, and the bar back after a claim.
  - R1 (both tests) and R2 turn green.
  - _Requirements: 26.1 to 26.5, 30.1 to 30.7_

- [x] D8. Home sections, including Scheduled games and Join a team (D-103)
  - Done. R3 and R5 pass. The Game_Index part and the Home list names had shipped in `v1.3.1`; this adds the order, `today`, Start scoring, `JoinTeam` and Quick game.
  - Rewrite `homeSections` to use the Game_Index and today's date. Change `upcomingPlans(team, today)` so past-dated scheduled games come last, marked "Not started · <date>".
  - Extract `JoinTeam.tsx` and use it on Account and Home.
  - Update `team-actions.test.ts` and `v096-properties.test.ts`.
  - Update the Home list names in `v095-scheduling.spec.ts:34`, `:105`, `:118`, `v122-prepared-games.spec.ts:32`, `:34`, `scheduled-commit.spec.ts:28`, `team-mobile.spec.ts:46`, `v096-team-dashboard.spec.ts:106`, `:247`, `:445` and `v096-navigation.spec.ts:227`, `:239`.
  - R3 and R5 turn green.
  - _Requirements: 27.1 to 27.4, 29.2, 31.2_

- [x] D9. Order the team's main action by who is scoring (D-102)
  - Done. `TeamGameFact`, `follow`; R4, the unit cases and a property pass.
  - Change `primaryTeamAction` to read copy facts by team ID, and add `follow` ("Follow Live Game", which opens the Game page).
  - Add cases to `team-actions.test.ts` and `v096-properties.test.ts`, including "a same-name device game never resumes".
  - R4 turns green.
  - _Requirements: 28.1, 28.2, 28.3_

- [x] D10. Add a Rule profiles link to Account
  - Done. R6 passes.
  - `RuleProfiles` Back allows `account`.
  - R6 turns green.
  - _Requirements: 29.1, 29.3_

- [x] D11. Update `docs/ux/design-system.md`: Navigation contexts; the Screens entries for the shell, Home, Team Dashboard, Account & sync and Game navigation; Copy states and Discard; Large text; Visual changes.
  - _Requirements: 30.8_
  - Done.

## Release tasks (required by `specs.md`; these are not coding tasks)

Each sub-branch releases in this order. The exact approval phrases are in `release-process.md`.

- [x] R-v1.3.1. Release the `v1.3.1` sub-branch
  - Done. PR #135 merged to `feature/v1.3.x` as `bd31abb` ("Merge v1.3.1"); CI run 52997731221 on `10c87bd` green. Post handoffs on #82 and #55.
  - Open the PR to `feature/v1.3.x`, run `ci.yml` by hand, then `scripts/ops/ci-status.sh`.
  - For any visual differences: `visual-gallery.sh`, then "Approve v1.3.1 visual differences", then `release-baselines.sh`.
  - Run `deploy-dev.sh`, then device acceptance (reconciliation checks 7 and 13).
  - After "Merge v1.3.1", run `gh pr merge --merge --match-head-commit <sha>`.
  - Post handoffs on #82 and #55.
  - _Requirements: 31.1, 32.1, 32.2_
- [x] R-v1.3.2. Release the `v1.3.2` sub-branch
  - Done. PR #142 merged to `feature/v1.3.x` as `c5da75b` ("Merge v1.3.2"); CI run 53056670328 on `d7fb382` green, no visual differences; development deploy run 53062868683. The second independent review round was waived by Giovanni; live pilot check 12 was not recorded as run before the merge.
  - Same steps as R-v1.3.1. Giovanni first reviews the C7 listing with #61 and the #47 original, and decides #61.
  - Check 12 must pass on device acceptance.
  - After "Merge v1.3.2", post handoffs on #68, #69, #121, #122, #123, #124 and #132.
  - _Requirements: 5.1, 5.2, 5.3, 31.1, 32.2_
- [ ] R-v1.3.3. Release the `v1.3.3` sub-branch
  - Same steps as R-v1.3.1. Device acceptance runs IA audit pilot steps 5 and 6, and reconciliation check 2.
  - After "Merge v1.3.3", post handoffs on #70, #72, #85, #71 and #131.
  - _Requirements: 31.1, 32.2_
- [ ] R-main. Release `feature/v1.3.x` to `main`
  - Open the release PR, mark it ready, and run `ci-status.sh`.
  - Get visual approval for any differences not already approved.
  - Run `deploy-dev.sh`, then device acceptance for the whole release.
  - After "Merge v1.3.Z" (the latest version, D-90), run `merge-release.sh v1.3.Z <pr> <head-sha>`.
  - Close-out:
    - add `Status: shipped in v1.3.Z (merge <sha>)` at the top of this file and check every task;
    - update `project-state.md` and record any decisions;
    - set the issues to Done and close the `v1.3.x` milestone.
  - _Requirements: 32.2_

## Wave 5 — `v1.3.4` to `v1.3.6` (Tasks 2 to 12; not started)

Every server rule ships in one task with its pgTAP tests, fake gateway (`src/sync/fakeGateway.ts`), contract cases and a `permissions.ts` mirror, and passes `scripts/ops/local-db-test.sh --reset --contract` before review. In Kiro Web, the CI `database` job is the gate (D-108). Write tests first. Tasks that touch the team screen (Games → Started card, Roster) wait until `v1.3.3` has merged into `feature/v1.3.x`; bring it in by merge commit, never by rebase. Each sub-release closes per `release-process.md`: CI through `scripts/ops`, independent review (at most two rounds), Giovanni's typed visual approval (D-58, D-96), `deploy-dev.sh`, `project-state.md`, handoffs.

- [x] **Task 2 (`v1.3.4`, NEW-13, #147).** In a new migration, create or replace the latest `save_scheduled_game` with the same body, except that the 200-limit count uses `status = 'scheduled'` and `deleted_at is null`. Apply the same rule in the fake gateway. pgTAP: 200 started or deleted rows still accept a new scheduled game; 200 live rows are refused with `QUOTA`; editing an existing scheduled game is unaffected.
  - Done. Migration `20270101000100_v134_schedule_quota.sql`, fake gateway rule, pgTAP `15_v134_schedule_quota.test.sql` and a contract case; About reports `v1.3.4`. `npm test` 792/792; pgTAP and real-stack contract wait for the CI `database` job (D-108).
  - Prerequisite: the Wave 5 spec PR is merged (D-109 to D-114), `v1.3.3` is merged into `feature/v1.3.x`, and `v1.3.4` is created from it.
  - _Requirements: 34.3, 35.1 to 35.6_

- [x] **Task 3 (#125).** An RPC requiring `co_captain`, with the expected row version and a retry-safe mutation ID. Remove soft-deletes the started row. Repoint requires a target of the same team that is not discarded and not the started game of another live scheduled game. Write a `private.audit` entry with the old and new game IDs; games and events are untouched. Add the gateway method, the fake gateway rule, contract cases, an engine method and a `permissions.ts` capability with its mirror test. pgTAP covers the role refusals, invalid targets, the audit row and unchanged games.
  - Done. Migration `20270102000100_v134_started_schedule.sql`, fake gateway, one contract case, `engine.manageStartedScheduledGame`, the `manageStartedSchedule` mirror, and pgTAP `16_v134_started_schedule.test.sql` (36 cases). `npm test` 794/794, typecheck and build pass; pgTAP and the real-stack contract wait for the CI `database` job (D-108) because this sandbox has no Supabase CLI or running Docker.
  - Prerequisite: Task 2 on the same `v1.3.4` branch; D-110.
  - _Requirements: 34.3, 36.1 to 36.5_

- [x] **Task 4 (WP-10, #149).** A `permissions.ts` capability for Captain (role `owner`) or Co-Captain. Cloud.tsx uses it for Keep my game and the C7 line. A Scorer sees: "Only a Captain or Co-Captain can keep this version as a separate game. Your version stays on this device, and you can download it." `engine.keepMyGame` refuses without the capability. A failed discard writes an account-scoped local retry record, retried at each sync and cleared when the original is discarded or the role is lost. Remove the "season totals can count both" message. Tests: a Scorer gets no Keep my game; a Co-Captain does; a failed discard succeeds at the next sync; no account retries another account's record.
  - Done. Commit `66d4047`; test follow-up `2b72036` adds Co-Captain browser and pilot coverage. `keepMyGame` is capability-gated, refused in the engine, and retries through an account-scoped record. `npm test` 809/809, typecheck and build pass; browser/pilot suites run in CI.
  - Prerequisite: Task 2 on the `v1.3.4` branch; D-111. No Server migration; this is an app rule and local retry.
  - _Requirements: 38.1 to 38.6_

- [x] **Task 5 (NEW-14, #148).** One shared helper for every Take over confirmation (both in Account & sync, and the Game page): "The scoring device's last play reached the team at <time>. Plays it recorded after that will not be added. They stay on that device, where they can be downloaded." Use `updated_at` only if it changes solely when plays are accepted; otherwise use the last accepted event's time. Leave out the time sentence when the time is unknown.
  - Done. Commit `11e537a`. One shared last-accepted-play confirmation (`game_events.received_at`) covers Score, Account & sync and the Game page; unknown time omits only the time sentence. `npm test` 809/809, typecheck and build pass.
  - Prerequisite: Task 2 on the `v1.3.4` branch; D-111. Use the last accepted event's `received_at`, as `games.updated_at` also changes on authority, discard and reopen actions.
  - _Requirements: 39.1 to 39.4_

- [ ] **Task 6 (after `v1.3.3` merges; closes `v1.3.4`).** A ⋯ menu on the Started card for Co-Captains and above, from the capability. "Remove from schedule" confirms with "The game and its plays stay in the team's games." "Link to a different game" lists that date's games first. Offline, both items are disabled with a reason. Wording follows D-97 ("scheduled game", never "plan"). Update `docs/ux/design-system.md`.
  - Implementation. Commits `4cf35c5`, review fixes `b1f6d06` and `84a499b`. The Started-card ⋯ menu uses `manageStartedSchedule`; Remove confirms preservation, Link lists same-date games first, and offline actions are disabled with `STARTED_SCHEDULE_OFFLINE`. Added SSR, ordering, engine and browser coverage and updated `docs/ux/design-system.md`. `npm test` 819/819, typecheck and build pass. Browser suite runs in CI; local DB preflight stopped at `STOP supabase not found` (no pgTAP/real-stack run).
  - Pending. Final permitted semantic review (v3, `2027-01-02-061154-review.md`) is NEEDS_CHANGES: a retained repoint mutation ID can be reused after the plan's state advances, returning an old result without applying the new link. Scope it to the current row generation or invalidate it on sync, with an A→B→A regression test.
  - Prerequisite: Tasks 2 to 5, and `v1.3.3` merged into `feature/v1.3.x` by merge commit, never rebase.
  - Close `v1.3.4`: PR and CI, independent review (maximum two rounds), typed visual approval, `deploy-dev.sh`, device acceptance, exact "Merge v1.3.4" approval and merge, then `project-state.md` and handoffs.
  - _Requirements: 30.1 to 30.8, 34.2, 34.4, 36.5, 36.6_

- [ ] **Task 7 (`v1.3.5`, #50).** A new event type that charges one auto-out as PA 1, AB 1, H 0, allowed for the scoring holder (a Final cloud game is reopened first, as in D-72). Add the button to the auto-out's Scorebook line (`Panels.tsx`). A migration adds the type to `c_types` in `append_game_events`. Add the D-112 row to `docs/project/domain-rules.md` (recorded with this amendment; verify it against the implementation). Tests: a team-only auto-out followed by 54 plays, where only the player's line changes, undo works and the game stays Final; a pending auto-out resolves through `statResolve`; an older build refuses the game.
  - Prerequisite: Task 6 and the `v1.3.4` merge; create `v1.3.5`; D-112.
  - _Requirements: 34.3, 34.5, 40.1 to 40.8_

- [ ] **Task 8 (#57, engine and server).** New event types to add a player to the game's bench (a roster ID, or a typed player with a new ID, name, number and category) and to insert a slot at a position. Keep `lineupAdd` as is and use the new insert event for every addition `lineupAdd` would refuse. Allowed spots follow Decision 5 (D-113). The game roster, box score, files and season include added players, grouped per D-70. Extend the `v1.3.5` migration. Tests: the slot example, the after-turnover bottom-only case with its note, an unfinished plate appearance, coed category, undo, identical replay.
  - Prerequisite: Task 7 on the `v1.3.5` branch; it extends the same migration; D-113.
  - _Requirements: 34.3, 34.5, 41.1 to 41.4, 41.6 to 41.9_

- [ ] **Task 9 (#57, UI).** "Add a player" in Manage lineup, with roster players not in the game and a typed name (roster match first, ignoring case, first-name match). "Bat at the bottom" is the default and "Choose a spot" shows only allowed spots. Setup uses the same matching for players typed in for today. Follow the touch-target and accessibility rules; update `docs/ux/design-system.md`.
  - Prerequisite: Task 8 on the `v1.3.5` branch, so the new engine events and replay are available.
  - _Requirements: 30.1 to 30.8, 41.1 to 41.3, 41.5, 41.10_

- [ ] **Task 10 (after `v1.3.3` merges; closes `v1.3.5`).** Roster → Add player shows Co-Captains and above the players added in the team's games who are not on the roster. "Add to roster" adds them as a Call-up with the same ID. Then run live pilot check 12 (doubleheader with a late arrival).
  - Prerequisite: Task 9, and `v1.3.3` merged into `feature/v1.3.x` by merge commit, never rebase. Record the WP-8c pilot scenario separately from the existing season scenario also numbered 12 in `tests/pilot/plan.ts`.
  - Close `v1.3.5`: PR and CI, independent review (maximum two rounds), typed visual approval, `deploy-dev.sh`, device acceptance, exact "Merge v1.3.5" approval and merge, then `project-state.md` and handoffs.
  - _Requirements: 34.2, 34.4, 41.4, 41.10_

- [ ] **Task 11 (`v1.3.6`, #127).** Change `previousFinal` (or its v1.3.x replacement) to follow Decision 6 (D-114), using the team's record by team ID (the D-105 sync cache plus this device's games) and returning every candidate. Build the preview and the choice. Add a `domain-rules.md` row (recorded with this amendment; verify it against the implementation). Tests: doubleheader with and without times, a tripleheader, the previous day never offered, game 1 scored on another device, an unfinished game 1.
  - Prerequisite: Task 10 and the `v1.3.5` merge; create `v1.3.6`; D-114.
  - _Requirements: 42.1 to 42.6_

- [ ] **Task 12 (closes `v1.3.6`, #77).** Apply Decision 6's saved-lineup rule (D-114). Tests: a saved lineup with a bench loads with an empty bench; roster players not in the order go under Not attending today; the cloud save sends an empty bench. Update the existing D-12 (F3) tests with this issue and cite the new D- row.
  - Prerequisite: Task 11 on the `v1.3.6` branch.
  - Close `v1.3.6`: PR and CI, independent review (maximum two rounds), typed visual approval, `deploy-dev.sh`, device acceptance, exact "Merge v1.3.6" approval and merge, then `project-state.md` and handoffs. Leave the final `feature/v1.3.x` → `main` release to R-main.
  - _Requirements: 34.4, 43.1 to 43.5_
