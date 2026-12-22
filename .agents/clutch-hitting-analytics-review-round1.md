# B-212 clutch hitting analytics: independent review, round 1

Reviewer: Kiro (independent; did not write the code). Branch `feature/clutch-hitting-analytics`, base `50a9b85`, head `67f6071`.
Scope: Engine edit (`src/domain/engine.ts`, `src/domain/types.ts`), `src/domain/clutch.ts`, the Season wiring (`src/components/StatsViews.tsx`, `src/components/ClutchTable.tsx`) against requirements 1 to 8, 10.4, 10.5, 11.3 to 11.5, 11.8, the design "Edge-case treatments" table and D-59.

## Local checks (run once each)
| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm test` | pass, 583 tests, 0 failed, 0 skipped |
| `npm run build` | pass (existing chunk-size warning only) |
| `node scripts/check-no-secrets.mjs` | pass (392 files) |
| `git diff --name-only 50a9b85..HEAD -- src/frozen` | empty |
| `git diff --diff-filter=MDR --name-only 50a9b85..HEAD -- tests` | `tests/browser/fixtures.ts` only: one new helper (`pendingRispGame`) appended; no existing line changed. No test file was modified, deleted or renamed |

Browser and visual suites were not run locally (CI judges them).

## Engine edit: purely additive (Requirements 1.8, 1.9)
- `applyPlay`: two reads before `s.PA += 1` (`basesSnapshot(view.bases)`, a copy of the batter's stats) and one `push` after `s.RBI += rbi`. Neither mutates any existing field; `batterOut` repeats the existing XFR expression. Nothing changes the batter's credit fields after the push (later code touches `R`, which is excluded, bases, outs and narrative).
- `absentOut`: one `push` before the existing state change; reads only.
- `statResolve`: the record update runs after every existing statement of the branch and only touches the record.
- `initialView` adds `plateAppearances: []`; `ViewState.plateAppearances` is optional. `replay` rebuilds the view from `initialView` on every undo and on every transition, and an exception aborts the whole replay, so a rejected or undone event leaves no record (1.7). No code path persists or serialises `state.view` (`src/storage`, `src/sync`, `export.ts` checked); `backupJson` is covered by `clutch-records.test.ts`.

Credit diff: `after - before` per field is exact because every credit mutation for the batter happens between the two points. XFR: AB, H, TB (and RBI when runs counted) stay pending with zero credit, then `statResolve` adds the resolved values to the same record and clears the fields. Absent-out: zero credit (`clutchCredit(after)` with no `before` yields zeros), pending `PA, AB` only when `absence.stat === 'pending'`, otherwise the standard stats are not touched either, so the totals agree.

Group children: `applyGroup` calls `applyPlay` with `child.id`, so each child records its own pre-play bases and outs, and a pending entry from a child carries the child id that `statResolve` targets; the record lookup matches.

## clutch.ts
- `isRisp`, `isThirdBaseOpportunity`, `isSr3b` match the glossary, Q-27 (FC/ROE with the run not counted), Q-28 (`credit.H === 0`), Q-29 (`countedRunIds` is the engine's `credited` after third-out timing, cap and walk-off clamps) and Q-30 (`kind === 'play'`). The Original_Third_Runner is the pre-play runner id (4.4). Every row of the edge-case table maps to the code and to a test in `clutch-stats.test.ts`.
- `includedRecords` uses the same condition as `officialProjection` (revert keeps `inning <= officialCutoff`; `officialStats` is always set under revert). `statResolve` updates `officialStats` exactly when `entry.inning <= officialCutoff`, which is the same inning filter, so 6.4 holds; Property 1 checks it.
- `aggregateClutch` keys by `personKey(name, number)` from each game's roster, the seasonView rule; addition is commutative.
- `clutchRates` goes through `rates()`; OPS is null unless both OBP and SLG are defined (Q-31).
- `clutchView` listing (`PA >= 1 && rispOk` or `opp3B >= 1 && oppOk`) and masking per group match 11.3 to 11.5. `sortClutchRows` puts missing cells last in both directions (10.4) and ties by name then number (10.5).

## Findings

### Blocking
None.

### Major
**M-1. Clutch minimums and sort are lost when the user switches category (Requirement 11.8).** `ClutchTable` keeps `thresholds` and `sort` in its own `useState`, and `Season` renders it only while Clutch is selected. Switching Clutch → Batting → Clutch unmounts and remounts it, so Min RISP AB, Min 3B OPP and the sort column reset to Any / OPS/RISP although the Season view stayed open. Design §ClutchTable ("Local state") and the state table ("Reset when the Season view unmounts") did not account for the category switch. Fix: hold the two values in `Season`, next to `category`, and pass them to `ClutchTable`. Cheap; regression test in the browser spec.

### Minor (listed, not fixed unless trivial in a doc)
- m-1 (known) Jersey-number tie-break compares as text (`"10"` before `"9"`). Applies only to equal names with different numbers; order stays deterministic. Minor.
- m-2 (known) Player descending negates the whole name-then-number comparison, so numbers also reverse. Consistent with "Z to A"; Minor.
- m-3 (known) `aggregateClutch` has no entry for a player with no included plate appearance. Intentional (distinguishes no PA from zero, Requirement 8.4); `clutchView` would not list such a player anyway. Minor, documented.
- m-4 XFR with the batter out and AB, H, TB pending counts an SR3B before H is resolved; a later H = 1 removes it. Matches the design row "by movements", and the row carries the pending marker meanwhile. No change.
- m-5 `clutchCredit(view.stats[player])` for the absent-out relies on "no `before` means zero"; a named zero helper would read better. Naming only.
- m-6 PR description: the Tests section assigns properties to the wrong files (properties 1 to 8 are all in `clutch-properties.test.ts`), and `tests/browser/fixtures.ts` is missing from the modified-files table (Requirement 14.5). Fixed in the PR description (doc only).

## Verdict
Changes requested: fix M-1, then round 2.
