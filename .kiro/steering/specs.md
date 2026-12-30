---
inclusion: fileMatch
fileMatchPattern: ".kiro/specs/**"
---
# Spec conventions
Use one Kiro spec per minor release. A patch needs a spec only when its scope calls for one (`release-process.md`).

## Layout
- `.kiro/specs/vX.Y.Z-<short-name>/` for a release, for example `v0.9.6-auth-ia-redesign`. Create it through Kiro's spec workflow (feature, requirements-first) so `.config.kiro` is generated, then rename the folder if needed.
- A bug that is fixed outside a release gets its own bugfix spec, `vX.Y.Z-fix-<short-name>`, named for the release that ships it.
- A spec folder stays after release as the record of what shipped. Mark it done instead of deleting it: every task checked, and a `Status: shipped in vX.Y.Z (merge <sha>)` line at the top of `tasks.md`.

## requirements.md
- Start with a scope table: each GitHub issue in the release (number, and legacy ID such as B- or JF- where it has one), and the deferrals Giovanni approved. The issues carry the release milestone.
- Every requirement cites its source (issue number or legacy B- or Q- ID, and D- IDs) and states acceptance criteria that a test can check.
- Questions that block the design become `type:question` issues labelled `gate:needs-decision`, asked in one batch with a recommended option.

### Product principles (D-84)
Every future release spec, including any patch spec, must include a compliance table in `requirements.md`. Give each principle its own row. Link the relevant acceptance criteria, design choices in `design.md` and verification tasks in `tasks.md`. For an unaffected principle, explain why the release preserves it.

| Principle | What the spec must demonstrate |
| --- | --- |
| Cloud-first, offline resilient | Identify the authoritative record and show how local saves precede upload, scoring continues offline, safe reconciliation runs automatically on reconnect and device-only and guest games remain supported. |
| One entity, one consistent experience | Trace each entry point to the same team or game identity, state and destination. Compare information, permissions and actions for the same user and state. |
| Minimum user intervention | Describe automatic storage, sync and recovery. Identify each prompt, the decision it requires and the plain-language outcomes, consequences and actions shown. |

## design.md
- Name the files, functions, migrations and screens that change, and the expected visual baseline changes (which screens, both phone sizes).
- A UI change also names the roles, states, text sizes (normal first; 200% only where existing suites cover it) and viewports it affects, and the `docs/ux/design-system.md` sections it updates (`design-system.md`).
- Any migration or permission change: the additive plan, its pgTAP or contract tests, and who does the independent review.
- A migration that replaces existing functions or triggers lists every replaced object, including triggers it changes indirectly, and the rollback restores each one.
- A migration that adds or reorders row locks has a lock table: every path that locks the affected tables, in order, including existing triggers and foreign-key cascades (for example an `auth.users` deletion). One global order for the whole release.
- Say which tests prove server behaviour against the real stack. Property tests that run on the fake cloud prove the fake only.

## tasks.md
- Small tasks, each naming the tests it adds or updates. Tests come before or with the code, never after the PR.
- A server rule, its pgTAP tests, the fake-cloud rule and its contract cases belong to one task, done by one agent (`cost-discipline.md`, Sub-agents). Tests written first are fine inside that task.
- Each finished task gets one short "Done:" line. Review rounds and fix history go in `.agents/` or git, not here.
- End every release spec with these tasks: open the PR and run `ci-status.sh`; visual approval and `release-baselines.sh`; `deploy-dev.sh` and device acceptance; "Merge vX.Y.Z" and `merge-release.sh`; close-out (spec status line, `project-state.md`, decisions, closing the release's issues and milestone).

## Not in a spec
Decisions go to `docs/project/decisions.md`; open questions and evidence to GitHub Issues (`project-management.md`); the current release facts to `.kiro/steering/project-state.md`.
