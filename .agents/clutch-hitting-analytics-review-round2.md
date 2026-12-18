# B-212 clutch hitting analytics: independent review, round 2

Reviewer: Kiro. Head `aee2c9d` (round 1 at `67f6071`). Round 2 verifies the round 1 fix; this is the last round (pre-1.0 limit).

## Fix verified
**M-1 (Requirement 11.8), fixed in `aee2c9d`.**
- `src/components/StatsViews.tsx` `Season` now holds `clutchThresholds` (`DEFAULT_CLUTCH_THRESHOLDS`) and `clutchSort` (`DEFAULT_CLUTCH_SORT`) next to `category`, and passes them with their setters to `ClutchTable`. `Season` stays mounted while the category changes, so the values survive Clutch → Batting → Clutch and still reset when the Season view unmounts, like the Existing_Filters.
- `src/components/ClutchTable.tsx` no longer has its own state; `activate` and the selects call the passed setters with the same updater logic as before, so sort-toggle behaviour is unchanged.
- `src/domain/clutch.ts` adds `DEFAULT_CLUTCH_THRESHOLDS` only; no rule changed.
- Regression test: `tests/browser/stats-clutch.spec.ts`, "R11.8 (review M-1): switching to Batting and back keeps the minimums, sort column and direction". It sets Min RISP AB 5 and SR3B descending, switches to Batting and back, and checks both selects, `aria-sort` and the rows against `clutchView`. By reading the code, it fails on `67f6071` (the select returns to Any and `aria-sort` to OPS/RISP); this was not run. It runs in CI; locally it type-checks and is listed by `npx playwright test --list` (9 tests), but browser suites are not run locally (cost-discipline).
- `design.md` (ClutchTable props, state table) and the PR description now describe the lifted state. No other file changed.

No existing test was modified; the browser spec and its new case are part of this branch.

## Checks after the fix (run once each)
| Check | Result |
|---|---|
| `npm run typecheck` (includes `tests/`) | pass |
| `npm test` | pass, 583 tests, 0 failed, 0 skipped |
| `npm run build` | pass |
| `node scripts/check-no-secrets.mjs` | pass |
| `src/frozen` diff vs `50a9b85` | empty |

## Remaining findings (Minor, for Giovanni; not fixed)
| ID | Finding | Recommendation |
|---|---|---|
| m-1 | Jersey-number tie-break compares as text ("10" before "9") | Leave; only orders equal names. If wanted, compare with `localeCompare(…, undefined, { numeric: true })` in a later change |
| m-2 | Player descending also reverses the number tie-break | Leave; consistent with Z to A |
| m-3 | `aggregateClutch` omits players with no included plate appearance | Leave; intentional (no PA ≠ zero) and such a player is never listed |
| m-4 | A pending XFR with the batter out counts SR3B until H is resolved | Leave; matches the design row "by movements", row is marked pending |
| m-5 | Absent-out zero credit via `clutchCredit(after)` without `before` | Optional naming tidy-up later |
| m-6 | PR description test-file mapping and missing `fixtures.ts` row | Fixed (doc) |

No Blocking or Major findings remain.

## Verdict
Approved for CI (manual `ci.yml` dispatch per Requirement 15.3). The browser regression test for M-1 is unverified until CI runs.
