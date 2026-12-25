# Slowpitch Scorekeeper: development rules

This is an existing, working slowpitch softball scorekeeping app in incremental maintenance. Never replace it with a newly generated implementation.

## Core principles
- Preserve every working feature unless told otherwise. The current UI is the visual baseline.
- Prefer small, targeted edits. No unrelated redesigns, rewrites or refactors. If a request needs a broader change than expected, explain why before proceeding.
- Do not change scoring rules for an appearance or layout request. Scoring, credit and statistic rules: `docs/project/domain-rules.md`; confirm anything it does not cover with Giovanni.
- Do not change data structures or persisted game formats without explicit approval.
- Reuse existing components, functions and CSS conventions where they fit; replace a legacy pattern only through approved UX work (`design-system.md`). Keep mobile-first, touch-friendly controls.
- Do not start a full spec workflow for a minor change. Releases use one spec each (`.kiro/specs/`).

## Product invariants
1. Cloud first, never blocked offline (D-78): for a team game the server's record is authoritative, and each device keeps a cache of it and an outbox of plays not yet accepted. Save every play on the device before upload, never block live scoring on connectivity, and distinguish saved on this device from accepted by the cloud. Device-only and guest games stay on the device until added to a team.
2. No unauthorized writes: the server enforces permissions; hiding something in the UI is not security.
3. History stays true: cloud game logs are append-only and hash-chained; frozen game formats replay exactly; statistics are recalculated from plays, never stored; player identities and imported records are never silently changed. Local game-library writes and deletes go only through `src/storage/persistence.ts`.
4. Team scorebooks stay independent: an official league score is a separate future authority.
5. Roles are scoped: team Captain, global App Admin and League Admin are different things. Account level, team level, Owner rules, the permission matrix and the v2.0 boundary: `.kiro/steering/authorization.md`.
6. One official scorer per team-owned game.
7. Free tiers only (Cloudflare Pages Free, Supabase Free). Migrations are additive and never rewrite history.

## Every change
1. Locate the files and functions responsible, and the tests that cover them, before editing.
2. Bug fix: add a regression test that reproduces the bug first, where practical. New feature: add tests for the main workflow and important edge cases.
3. Never delete, skip, weaken or loosen a test to get green, and never fix a flaky test by re-running it.
4. Run the relevant local checks (database changes: `scripts/ops/local-db-test.sh`), then let CI judge (see `cost-discipline.md`). Do not commit or merge failing changes.
5. Before the completion report, read `.kiro/steering/delivery.md` and use its format.
6. Work from a GitHub issue: keep its Project Status current and leave a handoff comment before stopping (`.kiro/steering/project-management.md`, D-74).

Releases, merges, baselines and deploys: `.kiro/steering/release-process.md` (include it with `#release-process`).
