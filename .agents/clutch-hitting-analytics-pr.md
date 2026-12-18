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

## Visual differences (task 9, D-58)
The spec expected only `stats-season` to differ. CI run 50359945162 (`d145013`) reported 30 differing screenshots: 15 names at both 360×800 and 390×844. All 30 already differ on the base branch, so none is caused by this PR except the change inside `stats-season`.
- Baselines were last committed in `c2182df` ("v0.9.6 new screen baselines"), an ancestor of `0c47e91` (v0.9.7). No baseline changed in `50a9b85..HEAD`. D-58 defers re-baselining to the v1.0 release.
- No CI run exists on `50a9b85`. The latest base run is 50215523252 on `feature/v1.0-mobile-ux` @ `0c47e91` (v0.9.7). Its visual job failed on the same 30 screenshots, by name and viewport.
- Pixel counts that match the base run exactly: `cloud-sign-in`, `more`, `scorebook`, `setup` and `setup-text200`. The cloud screens (`cloud-account-unsynced`, `cloud-conflict`, `cloud-scoring-elsewhere`, `cloud-sign-in-text200`, `home-dashboard`, `team-overview`) differ in both runs.
- Pixel counts that moved: `score-our-half-runners`, `score-our-half-empty-text200` and `teams`. These come from v0.9.8 (`bd9c2eb`, live scoring) and v0.9.9 (`50a9b85`, team management), which changed `Scoring.tsx`, `Teams.tsx`, `TeamRoster.tsx` and `styles.css` after `0c47e91`. This PR does not touch those components. Its CSS adds only new classes (`.sort-header`, `.clutch-table`, `.clutch-help`), which are used only in `ClutchTable.tsx`.
- `stats-season` changes because of this PR: the page grows from 2038px to 2090px at 360×800 (the Batting / Clutch control), and the pixel diff goes from 67963 to 74126. This is the expected difference.
- Per screen: `stats-season` already differs on the base, and this PR adds the Batting / Clutch control to it. The other 14 screens already differ on the base and are not new in this PR. No artifact download was needed.
Baselines are not updated here.
## Notes for reviewers
- The jersey-number tie-break compares numbers as text, so "10" sorts before "9".
- Sorting the Player column descending also reverses the number tie-break (the whole name-then-number comparison is negated).
- `aggregateClutch` omits players with no included plate appearance, so such players have no Clutch row.

## CI
CI was started by hand (workflow_dispatch). The pushes after `d145013` are docs-only, so they have no new CI run.
- Run 50357852987 on `b9d6387`: database, backup pass. Validate fails: `stats-clutch.spec.ts:181` at 360×800 and 390×844 (page-level sideways scroll from the clutch screen-reader text). This was fixed in `d145013`. Visual fails: base differences, see above.
- Run 50359945162 on `d145013`: database, backup pass. Validate: 417 passed, 1 failed, `tests/browser/cloud.spec.ts:143` (two devices, offline take-over becomes a conflict). That test does not cover the clutch screens. It is logged as flaky B-213 and was not investigated or re-run (Giovanni's decision). Visual fails: 30 differences, see Visual differences.
## Local preview
From `/Users/giovanni.gravesandecarr/dev/sk-worktrees/clutch-hitting-analytics`: `npm run build && npm run preview`, then open http://localhost:4173. You need saved games: score one or more games, or use Stats → Games → Import games (JSON). Then open Stats → Season, scroll to the players table and choose Clutch.
## Review
- Round 1 (`67f6071`, `.agents/clutch-hitting-analytics-review-round1.md`): Engine edit confirmed purely additive; credit diff, XFR and absent-out resolution, group children, SR3B (Q-27 to Q-29), official cut-off and Person_Key aggregation match the spec. Blocking: none. Major: M-1, clutch minimums and sort reset on the Batting / Clutch switch (Requirement 11.8). Minor: six, listed.
- Round 2 (`aee2c9d`, `.agents/clutch-hitting-analytics-review-round2.md`): M-1 fixed (state held in `Season`) with a browser regression test (runs in CI). Local checks pass (typecheck, 583 unit tests, build, secrets). Minor m-1 to m-5 left for Giovanni with recommendations (leave as is); m-6 (this description) fixed.
