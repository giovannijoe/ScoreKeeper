---
inclusion: fileMatch
fileMatchPattern: ".kiro/specs/**"
---
# Spec conventions
One Kiro spec per release; it replaces the old plan and feature-status files.

## Layout
- `.kiro/specs/vX.Y.Z-<short-name>/` for a release, for example `v0.9.6-auth-ia-redesign`. Create it through Kiro's spec workflow (feature, requirements-first) so `.config.kiro` is generated, then rename the folder if needed.
- A bug that is fixed outside a release gets its own bugfix spec, `vX.Y.Z-fix-<short-name>`, named for the release that ships it.
- A spec folder stays after release as the record of what shipped. Mark it done instead of deleting it: every task checked, and a `Status: shipped in vX.Y.Z (merge <sha>)` line at the top of `tasks.md`.

## requirements.md
- Start with a scope table: each backlog item (B-, JF-) in the release with its ID, and the deferrals Giovanni approved.
- Every requirement cites its source ID (B-, D-, Q-) and states acceptance criteria that a test can check.
- Questions that block the design go to `docs/project/backlog.md` as Q- items, asked in one batch with a recommended option.

## design.md
- Name the files, functions, migrations and screens that change, and the expected visual baseline changes (which screens, both phone sizes).
- Any migration or permission change: the additive plan, its pgTAP or contract tests, and who does the independent review.

## tasks.md
- Small tasks, each naming the tests it adds or updates. Tests come before or with the code, never after the PR.
- End every release spec with these tasks: open the PR and run `ci-status.sh`; visual approval and `release-baselines.sh`; `deploy-dev.sh` and device acceptance; "Merge vX.Y.Z" and `merge-release.sh`; close-out (spec status line, `project-state.md`, decisions, backlog).

## Not in a spec
Decisions go to `docs/project/decisions.md`; open questions and evidence to `docs/project/backlog.md`; the current release state to `.kiro/steering/project-state.md`.
