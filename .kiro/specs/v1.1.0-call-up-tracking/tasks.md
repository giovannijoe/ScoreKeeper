# Implementation Plan: v1.1.0 call-up tracking (B-233)

## Overview

Build order: record the decision, add the game-time mark, add identity resolution as a pure module, wire it into season statistics, then the team model, Server and sync for reconcile answers, then the Player_Dialog. Release work runs in a separate worktree on `feature/v1.1.0` from `origin/main` after v1.0.0 merges. Property tests use `fast-check` with at least 100 runs.

## Tasks

- [ ] 1. Release setup and decision record
  - Confirm the branch name `feature/v1.1.0` with Giovanni, then create a worktree from verified `origin/main` after the v1.0.0 merge (never in Giovanni's checkout)
  - Add B-233 to `docs/project/backlog.md` and D-73 to `docs/project/decisions.md` (per-line Exclude Call-ups filter, Name_Match with guards, `callUp` config field, reconcile override; updates D-70)
  - Update the "Season and season player" row of `docs/project/domain-rules.md` and add an Exclude Call-ups rule
  - _Requirements: 3.4, 3.9, 4.1, 4.2_

- [ ] 2. Game-time call-up mark
  - [ ] 2.1 Add `callUp?: true` to `Player` and validate it in `validateConfig`
    - `src/domain/types.ts`, `src/domain/engine.ts`; engine example test for absent and `true`
    - Keep `tests/v09/hash-vectors.json` and `tests/v09/canonical.test.ts` unchanged and green
    - _Requirements: 2.1, 2.2, 2.3_
  - [ ] 2.2 Write property test for invalid marks
    - **Property 2: Invalid marks are rejected**
    - **Validates: Requirements 2.2**
  - [ ] 2.3 Write property test for game export round trip
    - **Property 3: Game export round trip**
    - **Validates: Requirements 2.4**
  - [ ] 2.4 Add `defaultCallUp` and `markCallUps` to `src/domain/lineup.ts` with unit examples
    - _Requirements: 1.1, 1.2, 1.7, 1.8, 1.9_
  - [ ] 2.5 Write property test for lineup card marks
    - **Property 1: Lineup card marks**
    - **Validates: Requirements 1.7, 1.8, 1.9**
  - [ ] 2.6 Wire the mark into `src/components/Setup.tsx`
    - Default on new Today_Only_Player rows, "Mark <name> as call-up" / "Mark <name> as regular" in the row ⋮ menu, badge for marked rows, `markCallUps` on the start path; keep `addToRoster` (D-07)
    - Extend `tests/v09/v094-setup-lineup.test.ts`; add a browser case for the toggle, badge and started-game config
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10_

- [ ] 3. Identity resolution module
  - [ ] 3.1 Create `src/domain/identity.ts` with `normName`, `resolveGame`, `candidates` and `applyAnswer`
    - Examples in `tests/v09/identity.test.ts`: ID, link, conflicting links, unique name, shared roster name, conflicting numbers, blank numbers, distinct ID, roster player present in the same game, two same-name entries in one game
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 5.4, 6.2, 6.3, 6.4, 6.6_
  - [ ] 3.2 Write property test for resolution against the reference model
    - **Property 5: Resolution equals the reference model**
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.9, 4.6**
  - [ ] 3.3 Write property test for name-matching safety
    - **Property 6: Name matching never merges distinguishable people**
    - **Validates: Requirements 3.5, 3.6, 3.7, 3.8**
  - [ ] 3.4 Write property test for reconcile answers
    - **Property 13: Reconcile answers**
    - **Validates: Requirements 5.4, 6.3, 6.4, 6.6**

- [ ] 4. Season statistics integration
  - [ ] 4.1 Use `resolveGame` in `src/domain/library.ts`
    - Replace `rosterForStats` with per-game resolution in `libraryGames`; extend `LibraryGame.roster` with `via` and `team`; `seasonPlayer` returns `callUp` from current status or the mark; games-played dedupe for every resolved entry; `SeasonLine.teamId` and `rosterPlayerId`; new `lineEntries`
    - Update `tests/v08/library.test.ts` (current name for a name match, bench-only and CR-only entries, All players) and `tests/v09/clutch-view.test.ts`
    - _Requirements: 2.6, 3.10, 3.11, 3.12, 3.13, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 5.1_
  - [ ] 4.2 Write property test for games played
    - **Property 7: Games played is bounded**
    - **Validates: Requirements 3.11**
  - [ ] 4.3 Write property test for credit conservation
    - **Property 8: Credit is conserved**
    - **Validates: Requirements 3.13**
  - [ ] 4.4 Write property test for call-up classification
    - **Property 9: Call-up classification**
    - **Validates: Requirements 4.1, 4.2**
  - [ ] 4.5 Write property test for the filter
    - **Property 10: The filter removes whole call-up lines only**
    - **Validates: Requirements 4.3, 4.4**
  - [ ] 4.6 Write property test for opponent splits
    - **Property 11: Opponent splits sum to the season line**
    - **Validates: Requirements 4.7**
  - [ ] 4.7 Write property test for team totals
    - **Property 12: Team totals ignore the filter**
    - **Validates: Requirements 4.8**
  - [ ]* 4.8 Write property test that statistics leave games untouched
    - **Property 4: Statistics leave games untouched**
    - **Validates: Requirements 2.6**
  - [ ] 4.9 Add `tests/v09/call-up-cases.test.ts` for Jonathon, Oso, Salmon and two Chrises
    - Assert filtered Leaders, `seasonBatting` rows, Clutch rows, CSV rows and opponent splits
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_

- [ ] 5. Checkpoint: domain and Setup
  - Run `npm run typecheck`, `npm test` and `npm run build`; ask Giovanni if anything is unclear before the Server work

- [ ] 6. Reconcile answers in the team model, Server and sync
  - [ ] 6.1 Add `distinctPlayerIds` to `RosterPlayer` in `src/domain/teams.ts` (`readPlayer`, `cleanTeam`)
    - Extend `tests/v09/team-type-roster-status.test.ts` for malformed entries
    - _Requirements: 7.11, 7.12_
  - [ ] 6.2 Write property test for the team file round trip
    - **Property 14: Team file round trip**
    - **Validates: Requirements 7.12**
  - [ ] 6.3 Server rule, fake cloud, contract and sync in one task (one owner)
    - Migration `supabase/migrations/<timestamp>_v110_player_links.sql`: `distinct_player_ids` column and `save_player_links` RPC with role, row-version, validation, mutation idempotency and grants as in the design
    - pgTAP `supabase/tests/database/13_v110_player_links.test.sql`: each role, Device_Team not applicable, stale version, every invalid list, overlap, own ID, `save_players` preserves both lists, grants
    - `src/sync/gateway.ts`, `supabaseGateway.ts`, `fakeGateway.ts`: `savePlayerLinks` and `distinct_player_ids`; `src/sync/model.ts`: `teamFromCloud` and `links:<player_id>` records; `src/sync/operations.ts`: links push after player writes
    - Contract cases in `tests/v09/contract.ts`; extend `tests/v09/model.test.ts`, `sync-operations.test.ts` and `supabase-gateway.test.ts`; a game with `callUp` uploads and downloads with the same config hash
    - Run `node scripts/check-db-conventions.mjs` and `scripts/ops/local-db-test.sh --reset --contract` before review
    - _Requirements: 2.5, 7.1, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.13_
  - [ ] 6.4 Independent review of task 6.3
    - One review agent with the `cost-discipline.md` severity rule; at most two rounds; history in `.agents/`
    - _Requirements: 7.4, 7.5, 7.6, 7.7, 7.8, 7.9_

- [ ] 7. Player_Dialog reconcile override
  - [ ] 7.1 Wire `canReconcile` and `onReconcile` in `src/App.tsx`
    - Capability from `teamCapabilities(...).editRoster`; save through `writeScopedTeam` and the sync push; local versus cloud status from `src/sync/calmStatus.ts`
    - _Requirements: 5.3, 6.10, 7.1, 7.2, 7.11_
  - [ ] 7.2 Add the "Roster match" section to `PlayerBatting` in `src/components/StatsViews.tsx`
    - Matched rows with "No, different player"; not-on-roster text, candidate question, "Same player as…", "Add to roster as Call-up" with the roster-limit message; no actions without the capability
    - Unit examples for `lineEntries` and `candidates`; roster-limit edge case; browser cases for Co-Captain, Scorer and Device_Team, and the filter result after "Add to roster as Call-up"
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 7.2_

- [ ] 8. Documentation
  - `docs/ux/design-system.md` (Setup lineup rows, Stats player dialog) and `docs/cloud/database.md` (replace the operator SQL section with the in-app reconcile and `save_player_links`)
  - _Requirements: 6.5, 7.4_

- [ ] 9. Checkpoint: all local checks
  - Run `npm run typecheck`, `npm test`, `npm run build`, `node scripts/check-no-secrets.mjs`, `node scripts/check-db-conventions.mjs` and `scripts/ops/local-db-test.sh --reset --contract`; browser and visual suites run in CI

- [ ] 10. Release
  - [ ] 10.1 Open the PR to `main`, mark it ready for review, and run `scripts/ops/ci-status.sh`; read its log once
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7_
  - [ ] 10.2 Visual approval and `scripts/ops/release-baselines.sh`
    - Expected differences only in Setup (typed-in player in a Saved_Team game) and the Season Player_Dialog, at 360x800 and 390x844; `visual-gallery.sh` for Giovanni's review; never self-approve
    - _Requirements: 1.6, 5.1, 6.1_
  - [ ] 10.3 `scripts/ops/deploy-dev.sh` and device acceptance
    - Giovanni checks Jonathon, Oso and Salmon on the development site
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_
  - [ ] 10.4 After Giovanni types exactly "Merge v1.1.0", run `scripts/ops/merge-release.sh v1.1.0 <pr> <head-sha>` with his words in `SK_APPROVAL`
    - _Requirements: 8.1_
  - [ ] 10.5 Close-out
    - Spec status line in this file, `.kiro/steering/project-state.md`, decisions and backlog
    - _Requirements: 8.1_

## Notes

- Tasks marked `*` are optional.
- Each finished task gets one short "Done:" line; review history goes in `.agents/` or git.
- Property tests on FakeCloud prove the fake only; pgTAP and the real-stack contract prove the Server.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.4", "3.1", "6.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.5", "2.6", "3.2", "3.3", "3.4", "6.2", "6.3"] },
    { "id": 3, "tasks": ["4.1", "6.4"] },
    { "id": 4, "tasks": ["4.2", "4.3", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9", "7.1"] },
    { "id": 5, "tasks": ["5", "7.2"] },
    { "id": 6, "tasks": ["8"] },
    { "id": 7, "tasks": ["9"] },
    { "id": 8, "tasks": ["10.1"] },
    { "id": 9, "tasks": ["10.2"] },
    { "id": 10, "tasks": ["10.3"] },
    { "id": 11, "tasks": ["10.4"] },
    { "id": 12, "tasks": ["10.5"] }
  ]
}
```
