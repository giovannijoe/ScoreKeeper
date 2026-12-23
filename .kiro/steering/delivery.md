---
inclusion: manual
---
# Delivery report and test maintenance

## After modifying code
1. Run the applicable automated tests and the production build (`npm test`, `npm run build`; browser suites run in CI).
2. Check that unrelated functionality is unchanged.
3. For visual changes, verify 360x800 and 390x844 at normal text size first (the visual job's two phone sizes).
4. Identify the tests or visual checks that could not be completed.

## Test maintenance
1. Identify which existing automated tests cover the affected behaviour.
2. Decide whether the change needs new or updated unit, integration or browser tests.
3. New features: tests for the primary workflow and important edge cases.
4. Bug fixes: a regression test that reproduces the original bug before the fix, where practical.
5. UI changes: verify the relevant mobile layouts and interactions. Cover each affected role and state at normal text size. Keep the existing keyboard, focus, 200% text and touch-target tests passing; add new accessibility checks only for an observed usability failure (D-58). Locate controls by role and accessible name, not class or styled text. An intentional selector or layout change migrates its tests in the same task without reducing what they check; exact control counts belong to layout-specific tests, not to design rules.
6. Never delete, weaken, skip or rewrite an existing test only to make the suite pass. Any test change must be explained and justified.
7. All applicable tests pass and GitHub Actions is green before merging.

If no test changes are needed, say why.

## Report format
- What changed
- Files modified (and why)
- Tests: added, modified, removed, existing tests passed or failed
- Important behaviours not yet covered by tests
- Possible regressions or unverified behaviour
- Commit, branch, PR or CI run reference, when available
- GitHub issues worked on, each with a link to its handoff comment (`project-management.md`)
