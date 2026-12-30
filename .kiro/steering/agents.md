# Slowpitch Scorekeeper: development rules

This is an existing, working slowpitch softball scorekeeping app in incremental maintenance. Never replace it with a newly generated implementation.

## Core principles
- Preserve every working feature unless told otherwise. The current UI is the visual baseline.
- Prefer small, targeted edits. No unrelated redesigns, rewrites or refactors. If a request needs a broader change than expected, explain why before proceeding.
- Do not change scoring rules for an appearance or layout request. Scoring, credit and statistic rules: `docs/project/domain-rules.md`; confirm anything it does not cover with Giovanni.
- Do not change data structures or persisted game formats without explicit approval.
- Reuse existing components, functions and CSS conventions where they fit; replace a legacy pattern only through approved UX work (`design-system.md`). Keep mobile-first, touch-friendly controls.
- Do not start a full spec workflow for a minor change. Follow `release-process.md` for when a spec is required and `specs.md` for D-84 compliance.

## Product invariants
D-84 establishes the first three principles for every release and implementation.

1. **Cloud-first, offline resilient.** The cloud is the authoritative source for shared team records. Save every play locally before upload. Connectivity must never interrupt scoring. Synchronize and reconcile automatically wherever safe. Keep a device cache and an outbox for unaccepted plays (D-78). Distinguish local saves from cloud acceptance. Device-only and guest games remain supported and stay local until explicitly added to a team.
2. **One entity, one consistent experience.** Each team and game has one identity, one authoritative state and one consistent user experience. For the same user and state, every entry point must lead to the same destination with the same information, permissions and available actions.
3. **Minimum user intervention.** Manage storage, synchronization, routine recovery and technical complexity on the user’s behalf. Prompt only when a meaningful decision is required. Describe outcomes, consequences and available actions in plain language.
4. No unauthorized writes: the server enforces permissions; hiding something in the UI is not security.
5. History stays true: cloud game logs are append-only and hash-chained; frozen game formats replay exactly; statistics are recalculated from plays, never stored; player identities and imported records are never silently changed. Local game-library writes and deletes go only through `src/storage/persistence.ts`.
6. Team scorebooks stay independent: an official league score is a separate future authority.
7. Roles are scoped: team Captain, global App Admin and League Admin are different things. Account level, team level, Owner rules, the permission matrix and the v2.0 boundary: `.kiro/steering/authorization.md`.
8. One official scorer per team-owned game.
9. Free tiers only (Cloudflare Pages Free, Supabase Free). Migrations are additive and never rewrite history.

## Every change
1. Locate the files and functions responsible, and the tests that cover them, before editing.
2. Bug fix: add a regression test that reproduces the bug first, where practical. New feature: add tests for the main workflow and important edge cases.
3. Never delete, skip, weaken or loosen a test to get green, and never fix a flaky test by re-running it.
4. Run the relevant local checks (database changes: `scripts/ops/local-db-test.sh`), then let CI judge (see `cost-discipline.md`). Do not commit or merge failing changes.
5. Before the completion report, read `.kiro/steering/delivery.md` and use its format.
6. Work from a GitHub issue: keep its Project Status current and leave a handoff comment before stopping (`.kiro/steering/project-management.md`, D-74).

Releases, merges, baselines and deploys: `.kiro/steering/release-process.md` (include it with `#release-process`).
