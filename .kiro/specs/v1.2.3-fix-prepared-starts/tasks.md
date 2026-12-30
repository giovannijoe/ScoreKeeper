# Prepared game start tasks
Status: patch merged into `feature/v1.2.0` (PR #102, merge `fc2eea4`); release to `main` and issue closure await the v1.2.0 close-out.

## Implementation

- [x] 1. Reproduce independent uploads and add atomic storage checks in `tests/v09/team-intent.test.ts`.
  - Done. Covered failed save, retry, duplicate start, missing marker, account scope and restart.
- [x] 2. Guard uploads and verify the server identities in `tests/v09/sync-engine.test.ts` and `tests/v09/team-intent.test.ts`.
  - Done. Added simulated server assertions for refused, edited, cancelled, delayed and successful starts, lost answers and legacy receipts.
- [x] 3. Connect the screens and add the Retry save interaction to `tests/browser/v122-prepared-games.spec.ts`.
  - Done. Added a browser scenario that aborts the first transaction and records a play while the retried request waits.
- [x] 4. Save the selected plan separately and scope Setup restoration and notices to the current account.
  - Done. Added storage tests for explicit selection and browser cases for two drafts, a Quick Game reload, removal of access and account changes.
- [x] 5. Share the conflict version check between export and recovery and resolve by conflict ID.
  - Done. Covered reused IDs with different content, take-over and export parity, retaining other conflicts, a lost upload response and a cloud head that fails verification.
- [x] 6. Verify live discard status on open and persist device hides before deletion.
  - Done. Covered state changes between polls and during a download, mark write failure, deletion failure, restart after deletion and concurrent sync.
- [x] 7. Check the sign-in before offering Start and retain refused plays across role changes.
  - Done. Added tests for refresh and re-sign-in, Viewer download, membership removal and re-linking after authorized access returns. Added the dashboard and schedule regression to the browser suite.

## Release verification

- [x] Open the patch PR, run `ci-status.sh` and verify browser coverage. Simulated server tests establish client behaviour only.
  - Done. PR #102; CI runs 52055469806 on `df2ea3e` and 52059405451 on `ff3afa4` passed validate (including browser and both phone layouts), database, visual and backup.
- [x] Review both phone layouts and obtain visual approval before any `release-baselines.sh` update.
  - Done. Both phone layouts passed with no visual differences or baseline changes, so no visual approval phrase or baseline update was needed.
- [x] After approval, run `deploy-dev.sh` and check device acceptance, including cancellation while offline.
  - Done. Deploy run 52059124962 served `df2ea3e`; all nine live checks passed in run 52176618773, including check 2 (Captain cancels while Scorer is offline). Preflight run 52178901837 re-verified About `v1.2.3 (df2ea3e)` without another deployment.
- [x] Obtain “Merge v1.2.3” approval and follow the sub-branch merge rule in `release-process.md`.
  - Done. Giovanni approved the merge; PR #102 merged at `fc2eea4`, and both parents and the tested tree were verified. No separate v1.2.3 tag is created while the patch awaits the minor release.
- [x] Close out the spec, project state, applicable decisions, issues and patch milestone; keep release issues open until the minor close.
  - Done. Project state, this checklist, Project statuses and issue handoffs are reconciled. Completed patch work is Awaiting release; #48 and #47 remain open and Ready. The v1.2.3 milestone stays open until the v1.2.0 close-out. No new decision was needed.
