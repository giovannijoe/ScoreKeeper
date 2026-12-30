---
inclusion: manual
---
# Release process
Normative. Changes only with Giovanni's explicit approval. Giovanni or an agent may write the change, but an agent must not edit this file without that approval. These rules outrank convenience, speed and credit savings.

## Branches
- A minor release lives on `feature/vX.Y.x` (D-90; up to v1.2 the branch was `feature/vX.Y.0`), branched from verified `origin/main`. It collects the minor release and all of its patch updates. Creating it sets the About label to `vX.Y.0`.
- Work directly on the minor branch for small, self-contained changes, with the usual targeted checks. A direct commit does not change the version: About keeps the current label and its commit identifies the change (D-90). Batch them sensibly. Direct commits are judged by CI on the minor branch: its PR to `main`, or a manual run.
- Use a versioned sub-branch `vX.Y.Z` (for example `v1.3.1`) for medium and large work, and whenever a change should stand on its own: a patch or update with several commits, something you may deploy or revert separately, or work you want reviewed and tested away from the minor branch. It raises the About label to its version, starts from the current minor branch and merges back by PR. As a minor release grows, prefer sub-branches for anything beyond a small change.
- The aim is a readable history, not a branch for every edit. Don't create a sub-branch for each small commit, and don't fold a multi-commit change into the minor branch just to avoid a PR.
- The minor branch merges to `main` once, when the minor release closes.
- Version numbers: a sub-branch within the current minor release increments Z; a direct commit does not. A new minor release increments Y. Major X changes are Giovanni's decision. The merge to `main` is named and tagged with the latest version on the minor branch, the label About shows (D-90): a minor branch whose last sub-branch was `v1.3.4` merges as "Merge v1.3.4" with tag `v1.3.4`. Sub-branch merges are not tagged.

## Flow for a release vX.Y.Z
1. **Plan.** Give the release's issues the milestone for the version being shipped (`project-management.md`). A minor release has the spec `.kiro/specs/vX.Y.0-<name>/` (see `specs.md`), with Giovanni's approval of requirements, design and tasks. A patch needs a spec only when its change calls for one. Confirm the branch name before creating it. This supersedes the old `feature/vX.Y.Z` single-branch naming in D-05; record the change as a new D- entry when these edits merge. D-90 sets the `feature/vX.Y.x` name and the version rules above.
2. **Build.** Work in a separate worktree. A minor branch starts from verified `origin/main`; a sub-branch starts from the current `origin/feature/vX.Y.x`. Direct changes use the minor branch's worktree. Small commits; targeted local checks only.
3. **PR.** A minor release PR targets `main`. A sub-branch PR targets `feature/vX.Y.x`; run `ci.yml` by hand on the sub-branch before merging it. Direct commits to the minor branch need no PR, but they need the same targeted checks. Open one draft PR at a time; a draft skips every CI job (D-55). Mark it ready for review (`gh pr ready <pr>`) when the work should be judged, and convert it back to draft to batch more work. CI runs on ready PRs to `main` and by `workflow_dispatch`. Check with `scripts/ops/ci-status.sh`.
4. **Visual differences.** Expected visual failures are listed for Giovanni from the `ci-status.sh` log; `scripts/ops/visual-gallery.sh <ci-run-id>` puts all of them on one HTML page for his review. Baselines change only after he types exactly **"Approve vX.Y.Z visual differences"**, then: `SK_APPROVAL="<his exact words>" scripts/ops/release-baselines.sh vX.Y.Z <ci-run-id>`. Exception (D-58): v1.0 regenerates baselines once, at the v1.0 release; interim checkpoints on `feature/v1.0-mobile-ux` are not re-baselined, their visual job stays blocking and red, and they are not deployed to `deploy/development` until v1.0 (test them with a local `npm run preview`). D-66 brings that single v1.0 re-baseline forward so the branch can be deployed to `deploy/development` for user testing. Any later visual change before the merge still needs the approval above.
5. **Dev deploy.** With CI green on the branch: `scripts/ops/deploy-dev.sh` (normal fast-forward push to `deploy/development`; the workflow applies migrations before the site). Giovanni accepts on his devices.
6. **Merge.** Only after he types exactly **"Merge vX.Y.Z"** (paraphrases such as "ready to merge" do not count): pass his words in `SK_APPROVAL`. A minor release uses `scripts/ops/merge-release.sh vX.Y.Z <pr> <head-sha>`, with the latest version on the minor branch, which merges into `main` with a merge commit, verifies parents and tree, and pushes an annotated tag. A sub-branch merges into `feature/vX.Y.x` with a merge commit the same way; see the tooling note below. Main does not run CI again: the merge tree equals the PR head tree that CI passed (D-55). The exact phrase applies when merging a release or a sub-branch; a direct commit to the minor branch is not a merge and needs no phrase.
7. **Close.** Mark the spec's tasks done, update `project-state.md`, record decisions in `docs/project/decisions.md`, close the release's issues (Status Done) and its milestone. One small docs commit. A patch's issues stay Awaiting release until the minor branch lands on `main`; close them at the minor close.

### Tooling note
`merge-release.sh` currently requires a PR based on `main`. It needs a reviewed update, with tests per the Risky changes rule, before the first sub-branch release that tags from a minor branch. Until then, merge a sub-branch PR into its minor branch with `gh pr merge --merge --match-head-commit <head-sha>` after the exact phrase and record the merge in the issue.

## Rules
| Area | Rule |
|---|---|
| His checkout | Never touch Giovanni's checkout or stash: no stash pop/drop/apply, clean, reset or branch switch. Ref-only writes (fetch, tag) are fine |
| Merge | Merge commits only (`--merge --match-head-commit`). Never squash, rebase-merge or force-push |
| Phrases | No merge, tag or deploy without the exact typed phrase. Pass his words verbatim to the script in the `SK_APPROVAL` environment variable; the scripts compare them |
| Baselines | Only through the `update-visual-baselines.yml` container workflow, and only for the screens he reviewed. Never change thresholds |
| Gates | Keep every functional, walkthrough, accessibility, database and contract gate. Never delete, skip or loosen a test to get green |
| Flakes | Never fix a flaky test by re-running it; find the nondeterminism |
| Publishing | An artifact-storage or quota failure is a separate publishing blocker, never a test result |
| Data | Preserve scoring history, frozen game formats, player identities, cloud data, permissions and offline-first behaviour. Migrations are additive (new columns or functions, `create or replace` with the same signature, widened constraints), each with a written plan in the spec |
| Risky changes | Release scripts, anything that changes git state, destructive or recovery logic, data migrations and permission or security logic need executable tests including failure cases (pgTAP and contract tests for the database) plus an independent review by an agent or person that did not write the change, using the severity rule and the two-round limit in `cost-discipline.md`. Never a self-review. Wording and docs: CI only (D-15) |
| Deploy | `deploy/development` hosts the pilot site and counts as production until a separate production instance exists: deploy it only with `deploy-dev.sh`, which requires a green CI run with every job. Production needs its own approval; migrations before the site. No production instance exists yet |
| Honesty | Ground every claim in what you ran or read; say "unproven" otherwise. Giovanni's Mac, GitHub CI and his devices are the judges |

## Scripts (`scripts/ops/`)
The `SK_` prefix in script names and environment variables is historical, from an earlier version. The names stay so that scripts, tests, docs and muscle memory keep working.
All are bash 3.2-compatible, run from a clean worktree whose branch matches `origin`, stop on the first unexpected state, and write one log to `${SK_LOG_DIR:-/tmp/sk-ops}/<name>.log`. Read the log once when the script exits.
- `ci-status.sh [ref]`: waits for `ci.yml` on a commit (the PR must be ready for review); logs job results, failing tests and the list of visual differences.
- `release-baselines.sh <version> <ci-run-id>`: regenerates baselines, commits only the screenshots that differed in that run, pushes, waits for CI.
- `visual-gallery.sh <ci-run-id>`: downloads the run's visual diagnostics and writes one HTML page with baseline, actual and diff for every differing screenshot. Read-only.
- `deploy-dev.sh`: fast-forwards `deploy/development` to the current branch head and waits for the deploy.
- `merge-release.sh <version> <pr> <head-sha>`: merge, verify, tag. Never deploys production.
