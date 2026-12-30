# Tasks: v1.3.x Team and game navigation

**Status: draft for Giovanni's review, 2026-12-30. Not approved.**

## Conventions

- Each task names the tests it adds or updates. Tests come before or with the code, never after the PR.
- A finished task gets one short "Done:" line. Review history goes in `.agents/` or the commit message.
- A sub-branch starts from the current `origin/feature/v1.3.x` in its own worktree, and raises the About label to its version (D-90).

**Local checks for every task**, as described in `cost-discipline.md`:
- `npm test` for the touched modules;
- `npm run typecheck`;
- `npm run build`;
- that branch's red-first spec file(s) run locally.

The full browser and visual suites run in CI.

**The red-first browser tests already exist** on the local branch `spec/v1.3-navigation`, confirmed red on `36e238e`:
- `tests/browser/v13x-support.ts`
- `v13x-wording.spec.ts`
- `v13x-game-page.spec.ts`
- `v13x-team-screen.spec.ts`
- `v13x-return-to-scoring.spec.ts`

## A. `feature/v1.3.x` (direct commits)

- [ ] A1. Commit the approved `requirements.md`, `design.md` and `tasks.md`. Add `tests/browser/v13x-support.ts` with them, so every sub-branch starts with the shared helpers.
- [ ] A2. Fix #133 (D-97), Requirement 33. The commit must contain W1 green and `v122-prepared-games.spec.ts:118` updated together.
  - Add `tests/browser/v13x-wording.spec.ts` (W1) and confirm it fails.
  - Reword `Setup.tsx:176` to "Edit the scheduled game".
  - Reword `App.tsx:758` to end "…or edit the scheduled game."
  - Update `v122-prepared-games.spec.ts:118`.

## B. `v1.3.1` WP-6 Game page (#82, #55)

- [ ] B1. Create `v1.3.1` and raise About to `v1.3.1`. Add `v13x-game-page.spec.ts` (G1 to G8, G10 to G12) and confirm each test is red at its first new step.
- [ ] B2. Routes and origin (Requirements 6.1, 9, 17).
  - `appRoute.ts`: `game-page`, `gamePageHref`, `gamePageFromHash`; `navFor` takes the origin; `resolveAppRoute` takes `scoringHere`.
  - `useAppRoute.ts`: origin hash, `goHref`, `replaceHref`.
  - Add `tests/v09/v13x-game-route.test.ts`.
  - Update `tests/v09/navigation.test.ts:10`, `:33` and `v096-properties.test.ts:417-426` (D-93).
- [ ] B3. The game actions mirror (Requirement 10).
  - Add `gameActions` to `permissions.ts`.
  - Move `mayReopen` there from `gameIntegrity.ts`, re-exporting it so existing callers keep working.
  - `Cloud.tsx`'s take-over checks read the mirror.
  - Add `tests/v09/v13x-game-actions.test.ts`, extend `properties-permissions.test.ts`, and keep `permissions.test.ts` green.
- [ ] B4. Where the Game page reads its game (Requirements 8, 13).
  - Add `src/sync/gamePage.ts` (`gamePageSource`) and `engine.peekGame`, which writes no cache or library entry.
  - Add `tests/v09/v13x-game-page.test.ts`, the `peekGame` cases in `sync-engine.test.ts`, and G4 in `tests/v09/v13x-game-page-properties.test.ts`.
- [ ] B5. The Game page screen (Requirements 6, 9, 11, 13, 16).
  - Add `GamePage.tsx` and `Scorebook` `readOnly`, and append the `.game-page` styles.
  - Render the route in `App.tsx`, with Back and the shell taken from the origin.
  - Tests G1, G7 and G11 turn green.
- [ ] B6. Entry points and following (Requirements 7, 11).
  - Repoint:
    - Stats → Games;
    - "View Game Summary";
    - the Started card for a game this device does not score;
    - the team's Games "Live" and "Final games", in place of "Saved games";
    - Home "Live in my teams" and "Recent finals".
  - Resume appears only for a game this device scores.
  - Update `v13x-support.ts` `discardForTeam` to use the Game page, keeping its assertions.
  - Update `stats-library.spec.ts:171-188`, `touch-targets.spec.ts:231`, `cloud.spec.ts:280`, `v096-team-dashboard.spec.ts:201-202`, `:432`, `:465`, and `v125-discard-everywhere.spec.ts:37`, with D-91.
  - Tests G2, G3/G5, G6 and G8 turn green.
- [ ] B7. Launch landing (Requirement 17, D-93). Wire `scoringHere` in `App.tsx`. Update `v096-navigation.spec.ts:81` with D-93. Both G12 tests turn green.
- [ ] B8. One game file (Requirement 15, D-92).
  - Add `gameFileName` in `export.ts`, with unit cases in a new `tests/v09/v13x-game-file.test.ts`.
  - Label every path "Save game file".
  - Update the label and file-name assertions in `v092-teams-games.spec.ts:151,153`, `export-restore.spec.ts`, `quick-setup.spec.ts:178`, `discard-backup.spec.ts:77` and `tests/browser/README.md`.
  - G10 turns green.
- [ ] B9. Update `docs/ux/design-system.md`: a Game page entry, Navigation contexts, the Stats paragraph, and the game file under Game navigation (D-96).
- [ ] B10. Release `v1.3.1`.
  1. Open the PR to `feature/v1.3.x`, run `ci.yml` by hand, then `scripts/ops/ci-status.sh`.
  2. If there are visual differences: `visual-gallery.sh`, the phrase "Approve v1.3.1 visual differences", then `release-baselines.sh`.
  3. Run `deploy-dev.sh`, then device acceptance with reconciliation checks 7 and 13.
  4. After "Merge v1.3.1": `gh pr merge --merge --match-head-commit <sha>`, following the tooling note in `release-process.md`.
  5. Post handoffs on #82 and #55.

## C. `v1.3.2` WP-4 team season (#68, #69, #121, #122, #123, #124, #132)

- [ ] C1. Create `v1.3.2` after `v1.3.1` merges, and raise About to `v1.3.2`. Write the red-first tests and confirm each fails at its first new step:
  - `tests/v09/v13x-team-season.test.ts`;
  - the D-99 order cases in `tests/v08/library.test.ts`: a doubleheader with and without times, and an import whose event times fall on a later date;
  - the season CSV scope;
  - `rolling-lineup.test.ts` cases by team ID;
  - `tests/browser/v13x-team-season.spec.ts`:
    - two devices show equal totals while a same-name local game exists;
    - a guest and a Device_Team have no season, with the sentence;
    - offline shows "As of <time>, last sync";
    - "On this device only" appears in TEAMS, Playing for and Stats;
    - "Add this game to <team>" is confirmed and names who will see the game.
- [ ] C2. The counted games and their order (Requirement 1, D-87, D-99).
  - Add `src/sync/teamSeason.ts`, `orderGames`, the `seasonView` scope and the `seasonCsv` scope.
  - Update `tests/v08/library.test.ts:55`, `63`, `186`, `201`, `217`, `229`, `team-actions.test.ts:110-121`, `v096-properties.test.ts:222`, and the `seasonView` callers in `box-score.test.ts:52`, `clutch-view.test.ts:33,193` and `v093-courtesy.test.ts:145-168`.
- [ ] C3. Season screens (Requirements 1 to 3).
  - `StatsViews.tsx`, `TeamDashboard.tsx` and `App.tsx` `exportSeason` read the team season.
  - No season for guests or Device_Teams; the coverage note; the offline label (`engine.teamFetchedAt`).
  - Move the guest season assertions in `stats-library.spec.ts:43`, `:69-150`, `:329` and `stats-clutch.spec.ts:22` to a signed-in team or to `seasonView` unit tests, keeping every figure.
  - Change `:213` with D-79.
  - Expected baseline change: `stats-season`.
- [ ] C4. Rolling lineup by team ID with the D-99 order (Requirement 1.5). Update `rolling-lineup.test.ts:74-91`.
- [ ] C5. Labels and Add to team (Requirement 4, D-100).
  - Add the labels in `Teams.tsx`, `Setup.tsx` and `Home.tsx`, and the Stats rows.
  - Add the `gameActions` case for "Add this game to <team>", the confirmation, and the link through `importLibrary` (library game) or `saveGame` plus `engine.assign` (open game).
  - Extend `import-to-team.spec.ts` where it asserts the D-67 rules.
- [ ] C6. Remove `src/sync/gameParity.ts`, its fixtures and report, the parity cases in `game-index.test.ts:88-130`, and `docs/cloud/sync.md:172-176`.
- [ ] C7. Add `scripts/ops/team-final-games.sh` (#124): read-only, logs to `${SK_LOG_DIR:-/tmp/sk-ops}`, and covered by `scripts/ops/test-lib.sh`. Giovanni runs it, reviews the listing with #61 and the #47 original, and decides #61 before C10.
- [ ] C8. Add live pilot check 12 (#123): `tests/pilot/scenarios/season.ts`, the `season` group in `tests/pilot/plan.ts`, `plan.test.ts`, the deterministic CI version in `tests/browser/pilot-helpers.spec.ts`, and its line in the pilot README.
- [ ] C9. Docs. In `docs/project/domain-rules.md`, mark the Season and Last 5 rows as in effect by removing "Until WP-4 ships". In `docs/ux/design-system.md`, update the Stats and Team Dashboard paragraphs.
- [ ] C10. Release `v1.3.2`.
  1. Same steps as B10, with the phrase "Approve v1.3.2 visual differences".
  2. Device acceptance runs check 12 and must pass, after #124's review and the #61 decision.
  3. After "Merge v1.3.2", post handoffs on #68, #69, #121, #122, #123, #124 and #132.

## D. `v1.3.3` WP-7 team screen, Home and return to scoring (#70, #72, #85, #71, #131)

- [ ] D1. Create `v1.3.3` after `v1.3.1` merges (after `v1.3.2` too, if it has landed), and raise About to `v1.3.3`. Add `v13x-team-screen.spec.ts` (S1 to S8, G9) and `v13x-return-to-scoring.spec.ts` (R1 to R6), and confirm each is red.
- [ ] D2. Team origin and Back (Requirement 20).
  - `openTeamSection` and Account's Team access use `goHref`, section changes use `replaceHref`, and the dashboard gets "← Back".
  - Add team-origin cases to `tests/v09/navigation.test.ts`.
  - S3 turns green.
- [ ] D3. One team screen (Requirements 18, 24, 25).
  - TEAMS gets the "Open <team>" button. A signed-in Create team saves and opens the dashboard. The older editor is for guests only.
  - A Standard User's Create team makes a Device_Team.
  - Signed-in TEAMS loses its Back and the restore picker; "Open a game file" moves to Stats → Games and the team files to Account.
  - Update `cloud-support.ts` `makeTeam` and `openTeams`, keeping every assertion.
  - Update `cloud.spec.ts:69`, `:226`, `scheduled-commit.spec.ts:88`, `v092-cloud.spec.ts:39`, `:42`, `:57`, `v096-account.spec.ts:45` and `v096-team-dashboard.spec.ts:400`.
  - S1, S7 and S8 turn green.
- [ ] D4. Discarded games in Games, and the Captain's preview (Requirements 22, 14).
  - First add a real-stack contract case showing that a Captain can read a team-discarded game's events, and run `scripts/ops/local-db-test.sh --reset --contract`. **If the Server refuses the read, stop and report to Giovanni** with options.
  - Add `restoreGames` to the mirror, with cases in `properties-permissions.test.ts`.
  - Move `DiscardedGames` to Games as a region with "View game" and "Restore". `peekGame` takes `allowDiscarded`.
  - S5 and G9 turn green.
- [ ] D5. The hidden-Access line and no Quick links (Requirements 19, 23).
  - Update `v096-team-dashboard.spec.ts:134` (Quick links at `:166`, `:182`, `:191`) and `:268` (Quick links at `:278`; assert the Device_Team has no hidden-Access line), with #71.
  - S2 and S6 turn green.
- [ ] D6. In-game Teams shows the game's team inside the game shell (Requirement 21). `setup-layout.spec.ts:145-156` stays green, because a game without a saved team keeps the list. Update `cloud.spec.ts:254`, `:286`. S4 turns green.
- [ ] D7. The Return_Bar (Requirement 26). Add `ReturnToScoring.tsx`, export `halfName`, and append the `.return-bar` and `.app.has-return` styles with tokens (D-96). Both R1 tests and R2 turn green. Expected baseline changes: `home-dashboard`, `team-overview` and `cloud-account-unsynced`.
- [ ] D8. Home sections and Next up (Requirement 27).
  - Add `homeSections` with the Game_Index and today, `upcomingPlans(team, today)`, `JoinTeam.tsx`, and the "Not started · <date>" mark.
  - Update `team-actions.test.ts` and `v096-properties.test.ts`, and the Home list names in `v095-scheduling.spec.ts:34`, `:105`, `:118`, `v122-prepared-games.spec.ts:32`, `:34`, `scheduled-commit.spec.ts:28`, `team-mobile.spec.ts:46`, `v096-team-dashboard.spec.ts:106`, `:247`, `:445` and `v096-navigation.spec.ts:227`, `:239`.
  - R3 and R5 turn green.
- [ ] D9. The main action (Requirement 28, D-102). `primaryTeamAction` reads copy facts by team ID and gains `follow` and "Follow Live Game". Add cases to `team-actions.test.ts` and `v096-properties.test.ts`, including "a same-name device game never resumes". R4 turns green.
- [ ] D10. Account's Rule profiles link, with `RuleProfiles` Back allowing `account` (Requirement 29). R6 turns green.
- [ ] D11. Update `docs/ux/design-system.md`: Navigation contexts, the Screens entries (shell, Home, Team Dashboard, Account & sync, Game navigation), Copy states and Discard, Large text and Visual changes (D-96).
- [ ] D12. Release `v1.3.3`.
  1. Same steps as B10, with the phrase "Approve v1.3.3 visual differences".
  2. Device acceptance runs IA audit pilot steps 5 and 6 and reconciliation check 2.
  3. After "Merge v1.3.3", post handoffs on #70, #72, #85, #71 and #131.

## E. Release `feature/v1.3.x` to `main`

- [ ] E1. Open the release PR from `feature/v1.3.x` to `main`, mark it ready for review, and run `scripts/ops/ci-status.sh`.
- [ ] E2. Visual approval: any differences not already approved on a sub-branch go to Giovanni through `visual-gallery.sh`. After "Approve v1.3.Z visual differences", run `release-baselines.sh`.
- [ ] E3. Run `scripts/ops/deploy-dev.sh`, then device acceptance on the development site with the whole release's pilot checks.
- [ ] E4. After "Merge v1.3.Z", where Z is the latest version on the branch (D-90), run `scripts/ops/merge-release.sh v1.3.Z <pr> <head-sha>`.
- [ ] E5. Close-out:
  - add `Status: shipped in v1.3.Z (merge <sha>)` at the top of this file and check every task;
  - update `.kiro/steering/project-state.md` and record any decisions;
  - set the release's issues to Done and close the `v1.3.x` milestone.
