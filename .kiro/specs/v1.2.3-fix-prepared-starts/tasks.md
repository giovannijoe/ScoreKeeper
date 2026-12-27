# Prepared game start tasks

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

- [ ] Open the patch PR, run `ci-status.sh` and verify browser coverage. Simulated server tests establish client behaviour only.
- [ ] Review both phone layouts and obtain visual approval before any `release-baselines.sh` update.
- [ ] After approval, run `deploy-dev.sh` and check device acceptance, including cancellation while offline.
- [ ] Obtain “Merge v1.2.3” approval and follow `merge-release.sh`.
- [ ] Close out the spec, project state, applicable decisions, issues and milestone.
