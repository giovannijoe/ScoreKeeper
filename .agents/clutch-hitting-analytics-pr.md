# Clutch hitting analytics (B-212, D-59)

Branch `feature/clutch-hitting-analytics` → base `feature/v1.0-mobile-ux` @ `50a9b85`. Non-release merge: merge commit through this PR, no tag; Giovanni types exactly "Merge clutch-hitting-analytics" (D-59, Q-35). Spec: `.kiro/specs/v1.0.0-clutch-hitting-analytics/`.

## Summary
Adds RISP counters and rates (AVG, OBP, SLG, OPS with a runner on second or third) and SR3B (runner left on third with fewer than two outs) for our team's batters, derived from replay with nothing stored. The Season players table gains a Batting / Clutch category control; Clutch shows a sortable table with Min RISP AB and Min 3B OPP filters and a help section. Leaders and the season card do not change. Rules: `docs/project/domain-rules.md` (RISP statistics, SR3B); decisions Q-27 to Q-35 recorded as D-59.

## Modified files (`git diff --stat 50a9b85..HEAD`)
| File | Why |
|---|---|
| `.kiro/specs/v1.0.0-clutch-hitting-analytics/*` | Spec: requirements, design, tasks |
| `docs/project/decisions.md` | D-59 |
| `docs/project/backlog.md` | B-212 scheduled; Q-27 to Q-35 answered |
| `docs/project/domain-rules.md` | RISP and SR3B rules in the rules table |
| `docs/ux/design-system.md` | `ClutchTable` inventory row, `.sort-header` pattern, Batting / Clutch control |
| `src/domain/types.ts` | `ClutchCreditField`, `PlateAppearanceRecord`, optional `ViewState.plateAppearances` |
| `src/domain/engine.ts` | Replay pushes one record per plate appearance (plays and absent-slot auto-outs) and applies resolved pending credit to it |
| `src/domain/clutch.ts` (new) | Classification, counters, aggregation, rates, thresholds, sorting |
| `src/components/ClutchTable.tsx` (new) | Clutch table presentation |
| `src/components/StatsViews.tsx` | Batting / Clutch category control on the Season players panel; holds the clutch minimums and sort |
| `src/styles.css` | B-212 block appended at the end: `.sort-header`, `.clutch-table`, `.clutch-help` |
| `tests/v09/clutch-*.test.ts` (new) | Unit and property tests |
| `tests/browser/stats-clutch.spec.ts` (new) | Browser walkthrough |
| `tests/browser/fixtures.ts` | New helper `pendingRispGame` appended; no existing fixture changed |

## New component
`ClutchTable({ view, thresholds, setThresholds, sort, setSort })` in `src/components/ClutchTable.tsx`; `Season` holds the minimums and sort so the Batting / Clutch switch keeps them (Requirement 11.8). Presentation only: every row, cell, threshold and sort comes from `clutchView`; it computes no statistic. Column headers are `<th scope="col" aria-sort>` with a `<button type="button" class="sort-header">` (44px minimum via `--tap-min`, `--focus` outline, hover only under `@media (hover: hover)`).

## Data model change
`PlateAppearanceRecord` (in `src/domain/types.ts`) is a derived field on `ViewState` (`plateAppearances?`), rebuilt by replay from active events. It is never persisted: no stored game, event, export or backup format changes, and `backupJson` (`src/domain/export.ts`) is unchanged. Each record holds the unit id, kind (`play` or `absent-out`), outcome, batter, inning and half, outs and bases before the play, whether the batter was out, the run ids that counted, the credit delta for `PA AB H 2B 3B HR_F HR_I TB BB SF RBI GIDP` and any still-pending credit fields.

## `src/domain/clutch.ts` interface
- Types: `ClutchRate`, `ClutchCounters`, `ClutchRates`, `ClutchThresholds`, `ClutchColumn`, `ClutchSort`, `ClutchCell`, `ClutchRow`, `ClutchView`
- Constants: `zeroClutch()`, `DEFAULT_CLUTCH_THRESHOLDS` (Any, Any), `RISP_AB_OPTIONS` (0, 5, 10, 20), `OPP_3B_OPTIONS` (0, 3, 5, 10), `DEFAULT_DIRECTION`, `DEFAULT_CLUTCH_SORT` (OPS/RISP descending)
- Classification: `isRisp`, `isThirdBaseOpportunity`, `isSr3b`
- Counters: `addRecord`, `addCounters`, `includedRecords(state)`, `gameClutch(state)`, `aggregateClutch(states)` (by Person_Key; also the career function, Q-34)
- Rates and view: `clutchRates`, `clutchView(season, thresholds, sort)`, `sortClutchRows`, `formatPercent`

## Tests
- `tests/v09/clutch-records.test.ts`: plate appearance records (situation, groups, absent-out, XFR, undo, backup JSON)
- `tests/v09/clutch-stats.test.ts`: RISP and SR3B edge cases, rates, official projection, game, season and career aggregation, history
- `tests/v09/clutch-view.test.ts`: thresholds, listing, filters and sorting
- `tests/v09/clutch-properties.test.ts`: properties 1 to 8
- `tests/browser/stats-clutch.spec.ts`: Season → Clutch walkthrough, including the category switch keeping minimums and sort (runs in CI)

No existing test was deleted, skipped or loosened.

## Not changed
No migration. `git diff 50a9b85..HEAD` is empty for `src/frozen/`, `src/storage/`, `src/sync/` and `supabase/`. No navigation, token or shared primitive change.

## Expected visual differences
`stats-season` at 360×800 and 390×844 only (the new category control above the players table). Baselines are not updated here; re-baselining is deferred to the v1.0 release (D-58).

## Notes for reviewers
- The jersey-number tie-break compares numbers as text, so "10" sorts before "9".
- Sorting the Player column descending also reverses the number tie-break (the whole name-then-number comparison is negated).
- `aggregateClutch` omits players with no included plate appearance, so such players have no Clutch row.

## CI
- Run: _TBD_

## Review
- Round 1 (`67f6071`, `.agents/clutch-hitting-analytics-review-round1.md`): Engine edit confirmed purely additive; credit diff, XFR and absent-out resolution, group children, SR3B (Q-27 to Q-29), official cut-off and Person_Key aggregation match the spec. Blocking: none. Major: M-1, clutch minimums and sort reset on the Batting / Clutch switch (Requirement 11.8). Minor: six, listed.
- Round 2 (`aee2c9d`, `.agents/clutch-hitting-analytics-review-round2.md`): M-1 fixed (state held in `Season`) with a browser regression test (runs in CI). Local checks pass (typecheck, 583 unit tests, build, secrets). Minor m-1 to m-5 left for Giovanni with recommendations (leave as is); m-6 (this description) fixed.
