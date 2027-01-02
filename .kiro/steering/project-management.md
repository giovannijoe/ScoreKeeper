# Project management: GitHub Issues and the Diamond Ledger Project
Normative (D-74). GitHub tracks the work; Git holds the rules, decisions and technical documents.

## Where things live
| What | Source of truth |
|---|---|
| Backlog items, bugs, findings, questions for Giovanni, evidence requests | GitHub Issues in `giovannijoe/ScoreKeeper` |
| Status, priority, size, schedule | Private Project "Diamond Ledger" (fields Status, Priority, Size, Legacy ID, Schedule note, Decision refs, Spec) |
| Release scope | Milestone `vX.Y.Z`, together with the release spec in `.kiro/specs/` |
| Roadmap | The Project's views, grouped by milestone (no dates yet) |
| Progress and handoffs | Comments on the issue |
| Decisions (normative, append-only) | `docs/project/decisions.md` |
| Scoring rules | `docs/project/domain-rules.md` |
| Release facts: tags, merge commits, deploys, pending typed approvals | `.kiro/steering/project-state.md` |
| Legacy ID to issue map | `docs/project/github-migration-map.md` |
Archived and no longer maintained: `docs/history/backlog-2026-12-23.md`, `docs/history/roadmap-v0.1.md`.

## IDs
- Legacy IDs stay valid wherever code, tests, commits and specs cite them. They are in the issue title (`[B-221] …`) and the Legacy ID field: `gh issue list --search "B-221 in:title"`.
- No new B-, JF-, Q- or E- IDs (the last are B-233, Q-35, E-08). Cite new work by issue number (`#45`) in code comments, tests, commits and specs.
- D- IDs continue in `decisions.md`; take the next free ID from its header.

## Session start
1. Read the issue you are working on, with its comments: `gh issue view <n> --comments`. The latest handoff comment is the current state. In Kiro Web use `scripts/ops/web-gh.sh issue-view <n>` (REST); `gh issue view` is GraphQL-backed and unavailable there. Post handoffs with `scripts/ops/web-gh.sh issue-comment <n> --body-file <file>`.
2. To find work: `gh issue list --milestone vX.Y.Z`, `gh issue list --label gate:needs-decision`, or the Project board. In Kiro Web use `gh api repos/giovannijoe/ScoreKeeper/issues?...`; Projects v2 and `gh project` are unavailable there.
3. Read `project-state.md` for the release facts as before.
`gh` needs the `repo` and `project` scopes to read or set Project fields. Without the `project` scope, labels and milestones still show type, gates and release; say so instead of guessing field values.

## While working
- One issue per behaviour. Every new issue gets one `type:` label, its `area:` labels, any `gate:` labels, and is added to the Project with Status, Priority and Size set.
- Status: Triage → Needs decision or Needs evidence → Ready → In progress → In review (PR open) → Awaiting release (on the release branch or the development site, not yet on `main`) → Done. Deferred means parked until Giovanni schedules it or its trigger occurs. Change Status when the state changes, not at the end of the session.
- Branches, commits and PRs name their issue (`Refs #45`). Feature PRs target release branches, so GitHub does not close issues on merge. Close the release's issues and its milestone at the release close-out (`release-process.md` step 7).
- `gate:needs-decision`: ask Giovanni (batched, with a recommended option). When he answers, append the D- row to `decisions.md` first, then comment on the issue with the D- ID and move Status.
- Typed approval phrases stay in chat and in the scripts' `SK_APPROVAL`; an issue comment never counts as an approval.

## Progress and handoff
Before ending a session or stopping mid-task, comment on each issue you touched:
```
**Handoff** YYYY-MM-DD, <agent or person>
- Status: <Project Status>; branch `…`, commit `…`, PR #…, CI run …
- Done:
- Next:
- Waiting on Giovanni:
- Checks run / not run:
```
The completion report (`delivery.md`) lists the issues and links each handoff comment.

## Public repository
Issues are public even though the Project is private. Never put emails, credentials, keys, connection strings or personal details in an issue beyond what Git already holds; cite game IDs by short prefix.
