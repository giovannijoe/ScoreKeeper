---
inclusion: manual
---
# Delivery report and test maintenance

## After modifying code
1. Run the applicable automated tests and the production build (`npm test`, `npm run build`; browser suites run in CI).
2. Check that unrelated functionality is unchanged.
3. For visual changes, verify the relevant mobile viewports (the visual job covers 390x844 and the second phone size).
4. Identify the tests or visual checks that could not be completed.

## Test maintenance
1. Identify which existing automated tests cover the affected behaviour.
2. Decide whether the change needs new or updated unit, integration or browser tests.
3. New features: tests for the primary workflow and important edge cases.
4. Bug fixes: a regression test that reproduces the original bug before the fix, where practical.
5. UI changes: verify the relevant mobile layouts and interactions. Cover each affected role and state, keyboard operation and focus return, 200% text (no broken words, no sideways scroll), long names and real touch-target size. Locate controls by role and accessible name, not class or styled text. An intentional selector or layout change migrates its tests in the same task without reducing what they check; exact control counts belong to layout-specific tests, not to design rules.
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
