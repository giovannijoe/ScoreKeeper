# Implementation Plan: Clutch hitting analytics (B-212)

Status: shipped in v1.0.0 (merge d790659, 2026-12-22); merged into feature/v1.0-mobile-ux at 6868276

## Overview

Build order: branch and decisions, Engine records, the pure `clutch.ts` module, the Season view UI, docs, then PR, CI and merge into `feature/v1.0-mobile-ux`. TypeScript throughout. Tests come with each task. Local checks are `npm run typecheck`, `npm test` and `npm run build`; browser and visual suites run in CI only. No database script is needed: nothing under `supabase/` changes.

## Tasks

- [x] 1. Branch, backlog and decisions
  - Done: `ba45d4c`
  - Verify `origin/feature/v1.0-mobile-ux` (expected `50a9b85` or a later commit Giovanni names) and create `feature/clutch-hitting-analytics` in a new worktree outside Google Drive; never switch, stash or clean Giovanni's checkout
  - Copy this spec into the worktree and commit it
  - Add B-212 to `docs/project/backlog.md` and move "Next IDs" on (B-213, Q-36)
  - Record Giovanni's answers to Q-27 to Q-35 as D-59 in `docs/project/decisions.md`
  - Add the "RISP statistics" and "SR3B" rows, with the edge-case table from `design.md`, to `docs/project/domain-rules.md`
  - Tests: none (docs only); say so in the commit message
  - _Requirements: 14.4, 15.1_

- [x] 2. Engine plate appearance records
  - Done: `930c90b`, `fa61a01`
  - [x] 2.1 Add `PlateAppearanceRecord`, `ClutchCreditField` and `ViewState.plateAppearances?` to `src/domain/types.ts`; record plays in `applyPlay`, absent-outs and statResolve updates in `applyControl`, and initialise in `initialView` (`src/domain/engine.ts`)
    - Write `tests/v09/clutch-records.test.ts` first: record fields (including `outcome`) for a single, a fielder's choice with a runner on third, a walk with runners on first and second, a double play with a runner on third, a coed BB2 group (one record per child), an absent-out with pending attribution and its statResolve, an XFR with pending AB, H and TB and its statResolve, undo of the latest play, and `backupJson` output unchanged (no `plateAppearances` key)
    - Run `npm test` and `npm run typecheck`; every existing test must still pass unchanged
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10_

  - [x] 2.2 Write a random legal game generator and Property 1 in `tests/v09/clutch-properties.test.ts`
    - **Property 1: Credit equals the standard statistics**
    - **Validates: Requirements 1.2, 1.6, 2.6, 6.1, 6.2, 6.4**
    - Generator: outcomes 1B, 2B, 3B, HRI, BB, K, groundout, airout, GIDP and FC through `tests/v05/helpers.ts`, rejected transitions skipped, random undo events, optional `endGame` revert; at least 100 runs

  - [x] 2.3 Write Property 2 in `tests/v09/clutch-properties.test.ts`
    - **Property 2: Records match the pre-play state (reference model)**
    - **Validates: Requirements 1.1, 1.3, 1.4, 4.4**
    - Reference: replay each event prefix and read `outs`, `bases` and `creditedRuns`

  - [x] 2.4 Write Property 3 in `tests/v09/clutch-properties.test.ts`
    - **Property 3: Undo leaves no trace**
    - **Validates: Requirements 1.7**

- [x] 3. Clutch statistics module
  - Done: `410feb5`, `e88e66c`, `1b71d8b`, `58d749a`, `30cbf65`, `fa5641e`
  - [x] 3.1 Implement predicates, counters and rates in `src/domain/clutch.ts` (`isRisp`, `isThirdBaseOpportunity`, `isSr3b`, `zeroClutch`, `addRecord`, `addCounters`, `clutchRates`, `formatPercent`)
    - Write `tests/v09/clutch-stats.test.ts` first, scripted through the Engine: empty bases, first only, second, third, first and third, bases loaded; 0, 1 and 2 outs; single, double, walk, strikeout, groundout, flyout, sacrifice fly, double play with 0 and 1 out; fielder's choice and reached on error with the runner from third held, retired at home and scoring (Q-27); walk with a runner on third; runner from third scoring and held; doubled off; batter put out stretching a hit; courtesy runner on third; substitution between plate appearances; runner out between plays ending the half; zero denominators for every rate; OPS/RISP with RISP walks only
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 5.14, 5.15, 5.16_

  - [x] 3.2 Implement `includedRecords`, `gameClutch` and `aggregateClutch` in `src/domain/clutch.ts`
    - Add to `tests/v09/clutch-stats.test.ts`: reverted game counts only innings up to the official cutoff; XFR pending row flag and resolution; one game, one season of three games, two seasons as a career; a hand-written schema-4 backup JSON with a v0.5-era config (no `sacFly`, no `courtesy`) through `importBackup`; a schema-3 record left out by `libraryGames`; zero, undefined and pending results distinguished
    - _Requirements: 3.7, 6.1, 6.2, 6.3, 6.4, 7.1, 7.2, 7.3, 7.5, 8.1, 8.2, 8.3, 8.4, 8.5_

  - [x] 3.3 Implement `clutchView`, `sortClutchRows`, the threshold options and the default sort in `src/domain/clutch.ts`
    - Write `tests/v09/clutch-view.test.ts`: search, Min 10 PA, Women (F) and Last 5 games narrow the rows; each threshold option; row listing and below-minimum masks; default sort OPS/RISP descending; default direction per column; reversal; dashes last both ways; tie order by name then number; empty result
    - _Requirements: 7.4, 10.1, 10.2, 10.3, 10.4, 10.5, 11.1, 11.2, 11.3, 11.4, 11.5_

  - [x] 3.4 Write Property 4 in `tests/v09/clutch-properties.test.ts`
    - **Property 4: Classification predicates match the definitions**
    - **Validates: Requirements 2.1, 2.3, 2.5, 4.1, 4.3, 4.5**

  - [x] 3.5 Write Property 5 in `tests/v09/clutch-properties.test.ts`
    - **Property 5: Counters are filtered sums and stay bounded**
    - **Validates: Requirements 2.4, 2.6, 4.5**

  - [x] 3.6 Write Property 6 in `tests/v09/clutch-properties.test.ts`
    - **Property 6: Rates agree with the existing rate rules**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.8, 4.9**

  - [x] 3.7 Write Property 7 in `tests/v09/clutch-properties.test.ts`
    - **Property 7: Aggregation sums before rating and ignores order**
    - **Validates: Requirements 3.7, 7.2, 7.3, 7.5**

  - [x] 3.8 Write Property 8 in `tests/v09/clutch-properties.test.ts`
    - **Property 8: Listing and sorting rules**
    - **Validates: Requirements 10.4, 10.5, 11.3, 11.4, 11.5**

- [x] 4. Checkpoint: domain complete
  - Done: checks green at `fa5641e` (583 tests)
  - Run `npm run typecheck`, `npm test` and `npm run build`; all pass, no existing test changed
  - Ask Giovanni if a result contradicts a D-59 decision before continuing

- [x] 5. Season view Clutch category
  - Done: `69f713f`, `faba4a5`, `67f6071`
  - [x] 5.1 Create `src/components/ClutchTable.tsx` and append the commented B-212 block to `src/styles.css` (`.sort-header`, `.clutch-table`, `.clutch-help`; tokens only; hover inside `@media (hover: hover)`)
    - Selects, count line, sortable headers with `aria-sort`, dash cells with "not available" or "below minimum" screen-reader text, pending marker, empty state, collapsed "About clutch stats" disclosure
    - _Requirements: 9.3, 9.6, 9.7, 9.8, 9.9, 10.6, 11.2, 11.6, 11.7, 11.8, 12.1, 12.2, 12.3, 13.2, 13.3, 13.4_

  - [x] 5.2 Add the Batting / Clutch category control to `Season` in `src/components/StatsViews.tsx`, rendering `ClutchTable` in place of the Season batting table while Clutch is pressed
    - No other change to `StatsScreen`, `Season`, `Games` or `GameDetail`
    - _Requirements: 9.1, 9.2, 9.4, 9.5, 14.2_

  - [x] 5.3 Write `tests/browser/stats-clutch.spec.ts` (functional project; runs in CI)
    - Category control default and switching; Batting table unchanged; seven columns; dashes and pending marker; header sorting, reversal and `aria-sort`; both selects; disclosure; keyboard operation; at 360 by 800 and 390 by 844 normal text, no page-level horizontal scroll and every new control at least 44 px
    - Build games with `seasonGame` in `tests/browser/fixtures.ts`; locate controls by role and name
    - _Requirements: 9.1, 9.2, 9.3, 9.7, 9.8, 10.1, 10.2, 10.3, 10.6, 11.2, 11.7, 12.1, 13.1, 13.2, 13.3, 13.5_

- [x] 6. Documentation and handoff
  - Done: `82e0ea5`
  - Add `ClutchTable`, the `.sort-header` sortable header pattern and the Clutch category to `docs/ux/design-system.md` (component inventory, Lists and data, Stats outside a game)
  - Draft the PR description: modified files, new components, the `PlateAppearanceRecord` data model change, the `clutch.ts` exports, expected visual differences (`stats-season` at both sizes)
  - _Requirements: 14.2, 14.3, 14.5_

- [x] 7. Checkpoint: local checks and independent review
  - Done: review 2 rounds; M-1 fixed in `aee2c9d`, `b9d6387`
  - Run `npm run typecheck`, `npm test`, `npm run build` and `node scripts/check-no-secrets.mjs`; all pass
  - Independent review of the Engine edit and `clutch.ts` by an agent that did not write them, with the severity rule and the two-round limit from `cost-discipline.md`; review history in `.agents/`
  - _Requirements: 14.1, 14.3_

- [x] 8. Pull request and CI
  - Done: PR #25; CI runs 50357852987 and 50359945162; fix `d145013`; B-213 flaky test accepted by Giovanni
  - Push the branch; open one PR to `feature/v1.0-mobile-ux`
  - Start CI by hand: `gh workflow run ci.yml --ref feature/clutch-hitting-analytics`; run `scripts/ops/ci-status.sh` once and read its log once
  - Every job except the visual job passes; fix forward once on failure, then stop and report
  - _Requirements: 15.2, 15.3, 15.6_

- [x] 9. Visual differences and acceptance (D-58)
  - Done: visual differences all pre-existing on the base (`088e354`)
  - List the visual differences from the CI log for Giovanni; expected: `stats-season` at 360 by 800 and 390 by 844 only
  - Do not run `release-baselines.sh` and do not run `deploy-dev.sh`; Giovanni checks the feature with a local `npm run preview` build
  - _Requirements: 15.4, 15.5_

- [x] 10. Merge into `feature/v1.0-mobile-ux`
  - Done: merge `6868276`
  - Only after Giovanni types exactly "Merge clutch-hitting-analytics": `gh pr merge <pr> --merge --match-head-commit <tested-sha>`; no squash, rebase, force push or tag
  - _Requirements: 15.7_

- [x] 11. Close-out
  - Done: this commit
  - Add `Status: merged into feature/v1.0-mobile-ux (merge <sha>); ships in v1.0.0` at the top of this file and tick every task
  - Update `.kiro/steering/project-state.md`; add backlog rows for the deferred items (career screen, clutch CSV columns, This game clutch figures)
  - Remind Giovanni to remove the untracked spec copy in his checkout before it fast-forwards to the merge
  - _Requirements: 14.4_

## Notes

- Property tests prove the domain only; there is no server behaviour in this feature.
- Each finished task gets one short "Done:" line; review history goes in `.agents/` or git.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.4", "3.1"] },
    { "id": 3, "tasks": ["3.2", "3.4", "3.5", "3.6"] },
    { "id": 4, "tasks": ["3.3", "3.7"] },
    { "id": 5, "tasks": ["3.8", "4"] },
    { "id": 6, "tasks": ["5.1"] },
    { "id": 7, "tasks": ["5.2"] },
    { "id": 8, "tasks": ["5.3", "6"] },
    { "id": 9, "tasks": ["7"] },
    { "id": 10, "tasks": ["8"] },
    { "id": 11, "tasks": ["9"] },
    { "id": 12, "tasks": ["10"] },
    { "id": 13, "tasks": ["11"] }
  ]
}
```
