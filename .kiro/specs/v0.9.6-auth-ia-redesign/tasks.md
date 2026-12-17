# Implementation Plan: v0.9.6 authorization and information-architecture redesign

Status: shipped in v0.9.6 (merge 8757ca2)

## Overview

The work runs in five phases, each testable on its own: Phase 1 is the server model and migration (tasks 2 and 3), Phase 2 is account UX (4), Phase 3 is navigation (5), Phase 4 is team dashboards (6), and Phase 5 is release readiness (7). Requirements, design and the recommended Q-16 to Q-25 answers were approved on 2026-12-15. Work happens in a separate worktree on `feature/v0.9.6` (name confirmed by Giovanni, D-05), never in Giovanni's checkout. Local checks are the unit tests for touched modules and `npm run build`; browser, visual and database suites run in PR CI.

## Tasks

- [x] 1. Release setup and steering
  - [x] 1.1 Create the worktree and branch
    - `git worktree add` from verified `origin/main`; branch `feature/v0.9.6` (confirmed); `package.json` version 0.9.6
    - _Requirements: 21.1_
  - [x] 1.2 Record the approved model in project memory and steering
    - Add D-42 onward to `docs/project/decisions.md` for the Q-16 to Q-25 answers; mark Q-16 to Q-25 answered in `backlog.md`
    - Write `.kiro/steering/authorization.md` (account level, team level, Owner rules, permission matrix, "Server decides, `permissions.ts` mirrors", v2.0 boundary); point `agents.md` invariant 5 to it; `project-state.md`: v0.9.6 started
    - _Requirements: 22.4_

- [x] 2. Phase 1: authorization model, ownership and migration
  - [x] 2.1 Write the pgTAP file first
    - `supabase/tests/database/10_v096_league_admin_ownership.test.sql`: League Admin approve, decline, grant, revoke, idempotent request; quota default 5, custom, bounds 0/50/-1/51; create within and over quota; Standard User and revoked refusals; transfer success and `NOT_ELIGIBLE`, `QUOTA`, non-Owner `FORBIDDEN`; reassignment; revocation keeps teams and memberships; owner trigger; the permission matrix enumerated over roles × Owner × actions; the carrgiancarlog scenario (Captain, not Owner, not League Admin: roster, schedule, start, append allowed; create, delete, transfer, Captain promotion refused); cross-team, League Admin and App Admin isolation; App Admin functions refuse non-admins
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.1, 4.2, 4.3, 4.5, 5.1, 5.2, 5.3, 5.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.9, 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3, 8.4, 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 10.1, 10.2, 10.3, 10.4_
  - [x] 2.2 Migration part 1: schema, helpers and backfill
    - `supabase/migrations/20261216000100_v096_league_admin_ownership.sql`: `public.league_admins` with RLS own-row select; `teams.owned_by` and index; `private.is_league_admin`, `owned_count`, `lock_league_admin`, `is_team_owner`, `require_team_owner`; `private.is_team_admin` replaced (same signature); `private.is_team_admin_v095` copy; `private.v096_backfill()` called once, printing `needs_review`
    - Add backfill cases to the pgTAP file: creator rule, earliest-Captain rule, no-Captain edge case, transitional quota (owner of 7 gets 7), owners not made League Admins, idempotent second run, row checksums of `team_members`, `games`, `game_events`, `team_players` unchanged
    - Done: 16 backfill assertions (plan 344 → 360); `01_privileges.test.sql` table and RLS inventory gains `public.league_admins` (addition only)
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 3.1, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 22.1_
  - [x] 2.3 Migration part 2: Owner rules on existing functions
    - Trigger `private.guard_owner_membership`; `create_team` with League Admin check, row lock and `QUOTA` detail; `delete_team` Owner-only; `create_invitation`, `change_role`, `remove_member` Owner-only for anything involving Captain
    - Done: bodies taken from the latest versions (`create_team` v0.9.2; `create_invitation`, `change_role` v0.9.4; `delete_team`, `remove_member` v0.9.0); `check-db-conventions.mjs` passes
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 5.2, 5.3, 9.3, 9.4_
  - [x] 2.4 Migration part 3: transfer, admin and status functions
    - `private.apply_ownership` (lock team then account), `transfer_team_ownership`, `account_status`, `request_league_admin`, `admin_list_league_admin_requests`, `admin_decide_league_admin_request`, `admin_set_league_admin`, `admin_set_team_quota`, `admin_list_league_admins`, `admin_list_team_ownership`, `admin_reassign_team_owner`; v0.9.5 Captain-account RPCs become wrappers with the same result keys; grants and revokes per `check-db-conventions.mjs`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.9, 3.2, 3.3, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 7.1, 7.2, 7.3, 7.4, 7.5, 8.3, 8.4, 11.9_
  - [x] 2.5 Update existing pgTAP files for the Q-17 rule
    - `02`, `06`, `08`, `09`: assertions that a non-Owner Captain may delete a team or manage Captains now assert refusal, each with a comment citing Q-17; the former positive case moves to the Owner. No case removed or loosened
    - _Requirements: 9.3, 9.4_
  - [x] 2.6 Rollback script and its CI proof
    - `supabase/rollback/v096_rollback.sql`; `ci.yml` database job runs `scripts/ops/prove-v096-rollback.sh` after the contract tests: it resets the database, applies the rollback and runs the tagged v0.9.5 pgTAP suite (including `01_privileges` and `09_v095_scheduling_admin`), then `supabase db reset` as today
    - _Requirements: 11.10_
  - [x] 2.7 Bootstrap, expected SQL and backup lists
    - `scripts/ops/bootstrap-dev-admin.sql` upserts the dev App Admin's `league_admins` row and stops writing `can_create_teams`; update `scripts/ops/expected-sql.sh`; add `public.league_admins` to the backup table list and `tests/v09/backup.test.ts`
    - _Requirements: 1.1, 11.2_
  - [x] 2.8 Gateway interface, Supabase gateway and fake cloud
    - `src/sync/gateway.ts` types and methods; `supabaseGateway.ts` bindings and `owned_by` via `selectNewColumns`; `fakeGateway.ts` League Admins, quotas, `ownedBy`, owner guard, transfer, admin functions; extend `tests/v09/supabase-gateway.test.ts` for the new RPC names and the column fallback
    - _Requirements: 1.1, 3.7, 5.5, 6.1, 7.1, 11.9_
  - [x] 2.9 Contract tests, including real concurrency
    - `tests/v09/contract.ts`: every new method, v0.9.5 wrapper results, carrgiancarlog scenario; real-stack only: 4 parallel `create_team` at 4 of 5 (exactly 1 succeeds, `owned_count` 5) and 3 parallel transfers to a recipient with one slot (exactly 1 succeeds)
    - `tests/cloud/contract-supabase.test.ts` helper grants League Admin through an App Admin test account calling `admin_set_league_admin`
    - _Requirements: 4.4, 6.8, 9.5, 11.9_
  - [x] 2.10 Client permission mirror
    - Add `fast-check` as a dev dependency (Q-25); `src/sync/permissions.ts` `teamCapabilities`; `tests/v09/permissions.test.ts` with the matrix as examples, Device_Team case and Viewer case; add the file to `npm test` if a new folder is used
    - _Requirements: 9.1, 9.2, 9.6_
  - [x] 2.11 Property test: quota never exceeded
    - **Property 1: Quota is never exceeded by creation or transfer**
    - **Validates: Requirements 3.4, 3.5, 4.1, 4.2, 4.3, 6.6, 8.4**
  - [x] 2.12 Property test: one Owner who is always a Captain
    - **Property 2: One Owner who is always a Captain**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 6.2, 6.3**
  - [x] 2.13 Property test: ownership changes preserve team data
    - **Property 3: Ownership changes preserve team data**
    - **Validates: Requirements 6.4, 7.3, 8.1, 8.2, 9.7**
  - [x] 2.14 Property test: revocation and quota changes never remove teams
    - **Property 4: Revocation and quota changes never remove teams**
    - **Validates: Requirements 3.6, 8.1, 8.2, 8.3**
  - [x] 2.15 Property test: client capabilities equal server decisions
    - **Property 5: Client capabilities equal server decisions**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 10.2, 10.3, 19.6**
  - [x] 2.16 Property test: isolation across teams
    - **Property 6: Isolation across teams**
    - **Validates: Requirements 10.1, 10.4**
  - [x] 2.17 Property test: admin functions refuse non-admins
    - **Property 7: Admin functions refuse non-admins**
    - **Validates: Requirements 2.8**
  - [x] 2.18 Database documentation
    - `docs/cloud/database.md`: table, column, functions, Owner trigger, backfill rule, rollback; `docs/cloud/runbook.md`: production bootstrap now inserts a `league_admins` row
    - _Requirements: 11.10, 22.2, 22.3_
  - [x] 2.19 Independent review of Phase 1
    - An agent or person that did not write it reviews the migration, rollback, `permissions.ts`, the fake-cloud permission code and the pgTAP file; findings fixed before the checkpoint
    - Done: approved after five rounds; review records in `.agents/tasks/2.19/`. The lock order that came out of it is in design.md
    - _Requirements: 11.1, 9.1_

- [x] 3. Checkpoint: Phase 1 green in CI
  - Run `npm test` for the touched modules and `npm run build`; push the branch and open the one draft PR to `main`; run `scripts/ops/ci-status.sh` once and read its log. Database and contract jobs must be green before Phase 2. Fix forward once; a second identical failure is reported instead
  - Done: draft PR #19; CI run 49894346098 green (validate, database, visual, backup). The first run failed only in backup: the test-stack wipe missed `captain_account_requests` and `league_admins`; fixed with a regression test
  - _Requirements: 11.1, 4.4_

- [x] 4. Phase 2: account and administrative UX
  - [x] 4.1 Sync engine wording and status
    - `src/sync/engine.ts`: `canCreateTeams` from `accountStatus`; `isOwner` in the roles map; League Admin messages for `NOT_TEAM_ADMIN`, `QUOTA`, `NOT_ELIGIBLE`, `OWNER_MEMBERSHIP`; `tests/v09/sync-engine.test.ts` assertion `/Captain account/` becomes `/League Admin/` (wording change, B-205)
    - _Requirements: 3.7, 12.1, 12.6_
  - [x] 4.2 League Admin panel for Standard Users and League Admins
    - `Cloud.tsx` `LeagueAdminPanel` replaces `CaptainAccountPanel`: "You are Captain of …", neutral creation line with quiet request action, pending state; League Admin status, Owned_Count, Team_Quota, remaining, owned teams separate from participating teams with roles
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 13.1, 13.2, 13.5_
  - [x] 4.3 Ownership transfer dialog
    - Transfer action on each owned team; email entry, confirmation naming the team, Server result in plain words
    - _Requirements: 13.3, 13.4_
  - [x] 4.4 App Admin panel
    - `AppAdminPanel`: requests with approve and decline; League Admins with quota editor and revoke; grant by email; ownership list with `needs_review` and non-League-Admin flags and reassignment by email; rendered only for App Admins
    - _Requirements: 8.5, 14.1, 14.2, 14.3, 14.4, 14.5_
  - [x] 4.5 Teams list copy and grouping
    - `Teams.tsx`: groups "Teams you own", "Your teams", "On this device"; League Admin creation copy; creation disabled with no allocation left; the `inGame` path unchanged
    - _Requirements: 4.6, 12.6, 13.2, 13.5_
  - [x] 4.6 Account UX tests
    - Rename `tests/v09/captain-accounts.test.ts` to `league-admins.test.ts` keeping every case under League Admin names; `tests/browser/v096-account.spec.ts` (from `v095-captain-account.spec.ts`): Standard User Captain copy, no "Captain account" text anywhere, pending state, non-default quota display, transfer, App Admin screens; update `v095-structural.spec.ts` entries for the renamed panel
    - _Requirements: 3.7, 12.1, 12.2, 12.3, 12.4, 12.5, 13.1, 13.3, 13.4, 14.1, 14.2, 14.3, 14.4, 14.5_

- [x] 5. Phase 3: authenticated navigation
  - [x] 5.1 Routes and navigation choice
    - `src/appRoute.ts`: `team` route `#/teams/<id>[/section]`, `signedIn` in `resolveAppRoute`, `navFor`; extend `tests/v09/navigation.test.ts`
    - _Requirements: 15.1, 15.2, 15.3, 16.1, 16.2, 16.3, 16.4_
  - [x] 5.2 Property test: landing and navigation choice
    - **Property 8: Landing and navigation choice**
    - **Validates: Requirements 15.1, 15.2, 15.3, 16.1, 16.2, 16.3, 16.4**
  - [x] 5.3 App navigation component and shell wiring
    - `BottomNav.tsx` `AppNav` with `aria-current="page"`; `App.tsx` shows it when `navFor` returns `app`; `has-nav` padding; Game_Nav untouched
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 20.2, 20.5_
  - [x] 5.4 Home selectors
    - `src/domain/teamActions.ts` `homeSections`; `tests/v09/team-actions.test.ts` examples for empty, limits and order
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.6_
  - [x] 5.5 Property test: Home sections bounded and ordered
    - **Property 10: Home sections are bounded and ordered**
    - **Validates: Requirements 17.1, 17.2, 17.3**
  - [x] 5.6 Home dashboard screen
    - `src/components/Home.tsx`; `App.tsx` renders it for signed-in `home` and keeps Setup for guests; Start Quick Game opens Setup; renders from local data offline
    - _Requirements: 15.2, 15.4, 15.5, 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 20.1, 20.5_
  - [x] 5.7 Navigation browser tests
    - `tests/browser/v096-navigation.spec.ts`: guest lands on Setup; signed-in lands on Home; bare launch with an open game returns to Score; App_Nav routes and back; Game_Nav unchanged in a game; sign-out returns to the guest experience; offline Home from local data
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 21.2_

- [x] 6. Phase 4: team dashboards and operational workflows
  - [x] 6.1 Primary action selector
    - `primaryTeamAction` in `src/domain/teamActions.ts`; examples per role and state in `team-actions.test.ts`
    - _Requirements: 19.1, 19.2, 19.3, 19.4, 19.5, 19.7_
  - [x] 6.2 Property test: primary action follows state and permission
    - **Property 9: Primary action follows state and permission**
    - **Validates: Requirements 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7**
  - [x] 6.3 Team dashboard Overview
    - `src/components/TeamDashboard.tsx`: name, season year, role or Owner badge, record and runs via `seasonView`, next game, 3 recent results, Primary_Action wired to the existing schedule, lineup, start (`onStartPlan`), resume and summary paths, quick links
    - _Requirements: 18.1, 18.3, 18.4, 18.5, 19.1, 19.2, 19.3, 19.4, 19.5, 20.4_
  - [x] 6.4 Roster, Games and Access sections
    - Host the existing roster editor, saved lineups, `TeamGames`, `ScheduledPlanEditor` and `TeamAccess` (Captain options only for the Owner); Access shown to Captain and Owner; `Cloud.tsx` Teams panel links to Access instead of embedding it (Q-22)
    - _Requirements: 9.6, 18.1, 18.2, 18.6_
  - [x] 6.5 Open the dashboard from the Teams list and Home
    - Edit or View on a team and My Teams on Home navigate to the `team` route; Setup's "Manage teams & rosters" unchanged
    - _Requirements: 17.4, 18.1_
  - [x] 6.6 Team dashboard browser tests
    - `tests/browser/v096-team-dashboard.spec.ts`: sections and Primary_Action for Owner, Captain, Co-Captain, Scorer, Viewer and a Device_Team; the Captain-not-League-Admin flow manages the roster, schedules a game and scores it; offline start and continue scoring from the dashboard
    - Done: `v096-team-dashboard.spec.ts`, 4 tests; green in CI
    - _Requirements: 9.5, 18.1, 18.2, 19.6, 19.7, 21.4_
  - [x] 6.7 Layout, touch targets and new visual screens
    - `structural.ts` and `touch-targets.spec.ts` cover Home, Team Overview and App_Nav at 360x800 and 390x844; `cloud-visual.spec.ts` adds `home-dashboard` and `team-overview` (Q-25); contrast check on the new screens
    - Done: Home, Team Overview and App_Nav in `touch-targets.spec.ts` at both sizes, with a contrast and first-screen check in `structural.ts`; `home-dashboard` and `team-overview` in `cloud-visual.spec.ts`
    - _Requirements: 20.1, 20.2, 20.3, 20.4, 20.5_
  - [x] 6.8 Checkpoint: local unit tests and build
    - `npm test` and `npm run build` pass in the worktree before pushing Phase 2 to 4
    - Done: 514 unit and property tests and the build pass
    - _Requirements: 21.1_

- [x] 7. Phase 5: regression testing and release readiness
  - [x] 7.1 Push and run CI
    - Push; `scripts/ops/ci-status.sh`; read the log once. Expected visual differences only: `cloud-account-unsynced`, `cloud-conflict`, `teams` (both sizes) and the 4 new baselines; all other suites (quick-score, shell-recovery, export-restore, scoring, scorebook, cloud, frozen) green. Fix forward once
    - Done: CI run 49960552736 green except the expected visual differences
    - _Requirements: 21.1, 21.2, 21.3_
  - [x] 7.2 Visual approval and baselines
    - List the differences for Giovanni; after he types exactly "Approve v0.9.6 visual differences": `SK_APPROVAL="<his words>" scripts/ops/release-baselines.sh v0.9.6 <ci-run-id>`; record the new baseline count as an update to D-04
    - Done: approved; 30 baselines (D-53); CI run 49984499109 green
    - _Requirements: 20.1_
  - [x] 7.3 Backup, dev deploy and device acceptance
    - `scripts/ops/pull-backups.sh` before `scripts/ops/deploy-dev.sh`; read the backfill `needs_review` notice; Giovanni accepts on his devices, including carrgiancarlog on IHT/FT (roster, schedule, score without League Admin) and the App Admin ownership list
    - Done: verified development backup (run 49990996144, new `scripts/ops/backup-dev.sh`); deployed `48e8b0c` to development; About shows v0.9.6 (`BUILD` had stayed v0.9.5, fixed with a regression test); Giovanni accepted and typed "Merge v0.9.6"
    - _Requirements: 9.5, 11.3, 11.4, 21.1_
  - [x] 7.4 Merge
    - After he types exactly "Merge v0.9.6": `SK_APPROVAL="<his words>" scripts/ops/merge-release.sh v0.9.6 <pr> <head-sha>`
    - Done: merge 8757ca2, tag v0.9.6, main CI run 49996995662 green; no production deploy
    - _Requirements: 21.1_
  - [x] 7.5 Close-out
    - Spec status line `Status: shipped in v0.9.6 (merge <sha>)`, all tasks checked; `project-state.md`; decisions; move B-205 and B-206 out of `backlog.md`; one docs commit
    - Done: this commit
    - _Requirements: 22.4_

## Notes

- Tests come with or before their code; no test is deleted, skipped or loosened. Changed assertions in 2.5 and 4.1 cite Q-17 and B-205.
- All of Q-16 to Q-25 were answered with the recommended option; no task revision is needed.
- Progress (2026-12-16): 2.1 to 2.18 done in the worktree, not yet committed; 2.19 awaits a fourth review of the 13:30 fixes. Local checks after those fixes: the touched unit and property tests pass (33 of 33), `tsc --noEmit` reports no errors, `check-db-conventions.mjs` passes (805 planned pgTAP assertions). The only `prove-v096-rollback.log` is a dry run with faked `psql` and `supabase`; the only `ci-status.log` is from 2026-12-15, before this branch. Neither proves anything for v0.9.6. The pgTAP suite has not run anywhere yet: this machine has no Supabase CLI or Docker, so the first real database run is the task 3 checkpoint in CI. `fast-check` is pinned at 4.11.0.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1", "2.10"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["2.5", "2.6", "2.7", "2.8"] },
    { "id": 7, "tasks": ["2.9", "2.11", "2.12", "2.13", "2.14", "2.15", "2.16", "2.17", "2.18"] },
    { "id": 8, "tasks": ["2.19"] },
    { "id": 9, "tasks": ["3"] },
    { "id": 10, "tasks": ["4.1", "5.1", "5.4", "6.1"] },
    { "id": 11, "tasks": ["4.2", "4.5", "5.2", "5.3", "5.5", "6.2"] },
    { "id": 12, "tasks": ["4.3", "4.4", "5.6"] },
    { "id": 13, "tasks": ["4.6", "5.7", "6.3"] },
    { "id": 14, "tasks": ["6.4"] },
    { "id": 15, "tasks": ["6.5"] },
    { "id": 16, "tasks": ["6.6", "6.7"] },
    { "id": 17, "tasks": ["6.8"] },
    { "id": 18, "tasks": ["7.1"] },
    { "id": 19, "tasks": ["7.2"] },
    { "id": 20, "tasks": ["7.3"] },
    { "id": 21, "tasks": ["7.4"] },
    { "id": 22, "tasks": ["7.5"] }
  ]
}
```
