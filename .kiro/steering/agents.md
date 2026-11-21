# Slowpitch Scorekeeper: Development Rules

This is an existing, functioning slowpitch softball scorekeeping application. We are now in incremental maintenance and stabilization, not greenfield development.

## Core principles

- Preserve all existing working features unless explicitly instructed otherwise.
- Treat the current UI as the visual baseline.
- Prefer small, targeted edits over rewrites or large refactors.
- Do not redesign unrelated screens.
- Do not modify scoring rules when the request concerns appearance or layout.
- Do not change data structures or persisted game formats without explicit approval.
- Reuse existing components, functions, and CSS conventions.
- Preserve mobile-first behavior and touch-friendly controls.
- Do not initiate a full specification workflow for a minor change.

## Before modifying code

1. Locate the specific files and functions responsible.
2. Identify the expected impact and potential regressions.
3. Keep changes within the smallest practical scope.
4. Use the existing test suite to establish a baseline.

## After modifying code

1. Run applicable automated tests and the production build.
2. Check that unrelated functionality remains unchanged.
3. For visual changes, verify relevant mobile viewport layouts.
4. Summarize exactly which files were modified and why.
5. Identify any tests or visual checks that could not be completed.
6. Do not commit or merge failed changes.

## Scope control

If a request requires a broader refactor than expected, explain why before proceeding.

Never replace the existing application with a newly generated implementation.

## Delivery

Report changes using:
- What changed
- Files modified
- Tests passed or failed
- Possible regressions or unverified behavior
- Commit or branch reference, when available

## Automated Test Maintenance Policy

Whenever modifying application code:

1. Identify which existing automated tests cover the affected behavior.
2. Determine whether the change requires new or updated unit, integration, or browser tests.
3. For new features, add tests covering the primary workflow and important edge cases.
4. For bug fixes, add a regression test that reproduces the original bug before fixing it, where practical.
5. For UI changes, verify relevant mobile layouts and interactions.
6. Never delete, weaken, skip, or rewrite an existing test simply to make the suite pass without explaining and justifying the change.
7. Run all applicable tests and ensure GitHub Actions passes before merging.
8. In the completion summary, report:
   - Tests added
   - Tests modified
   - Tests removed
   - Existing tests passed
   - Important behaviors not yet covered

If no test changes are necessary, explicitly explain why.