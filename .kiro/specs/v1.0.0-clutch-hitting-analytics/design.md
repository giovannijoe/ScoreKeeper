# Design Document

## Overview

Clutch hitting analytics derives RISP and SR3B statistics from the play events the app already stores. The Engine appends one derived PA_Record per plate appearance while it replays a game; a new pure module, `src/domain/clutch.ts`, turns those records into counters, rates and leaderboard rows; and a new component, `src/components/ClutchTable.tsx`, shows them under a Batting / Clutch category control on the Season players panel.

Nothing new is stored. Backups, the active slot, library records and cloud events keep holding only `config` and `events`, so the feature needs no migration, no sync change and no fake-cloud or pgTAP work.

### Key decisions

| Decision | Choice | Alternatives considered | Why |
|---|---|---|---|
| Where the pre-play situation comes from | The Engine records it in `applyPlay` while replaying (derived, in memory) | (a) Replay every prefix of the event log in `clutch.ts`; (b) an observer callback parameter on `replay` | (a) is O(n²) replays per game and slow on phones for a full season. (b) changes the public `replay` signature. Recording inside `applyPlay` is additive and follows the v0.9.3 precedent (`courtesy?`, `outsBy?` on `ViewState`) |
| How Credit is computed | Difference of the batter's `PlayerStats` before and after the play | Re-deriving AB, H, SF from the outcome in `clutch.ts` | The difference reuses the official rules exactly (sacrifice fly rule, XFR penalty, winning-run hit limit). A second derivation could drift from the standard statistics |
| How rates are computed | Build a `PlayerStats`-shaped object from RISP counters and call the existing `rates()`, then mark zero denominators as undefined | A new OBP formula | One OBP definition for standard and situational statistics |
| Undefined vs pending | `ClutchRate = number \| null`, where `null` means undefined (dash); pending is a separate row flag (`…`) | Reusing `rates()`'s `null`, which already means pending | `formatRate(null)` prints `…`; the clutch table must show a dash for an undefined rate |
| Who decides eligibility | `clutch.ts` predicates (`isRisp`, `isThirdBaseOpportunity`, `isSr3b`) over raw facts in the PA_Record | Engine flags such as `record.risp` | The Engine records facts; the statistical rules live in one domain module that tests can target |
| UI placement | Category control (`.seg.side-pill`) above the Season batting table; Clutch swaps the table | A new Stats tab; metric chips in Leaders | No navigation change (D-56); Leaders cannot show seven columns |
| Sorting control | Sortable column headers (`<th aria-sort>` with a button) | Metric-style chips plus a direction toggle | The standard accessible table pattern; added once to the design-system inventory so Codex can reuse it |
| Scope of a season | The `SeasonView` already filtered by Existing_Filters | A second filter implementation | Existing filters and person identity are respected by construction |

### Repository analysis (deliverable answers)

- **Affected modules.** `src/domain/types.ts`, `src/domain/engine.ts` (additive), new `src/domain/clutch.ts`, new `src/components/ClutchTable.tsx`, `src/components/StatsViews.tsx` (Season players panel only), `src/styles.css` (one appended block), docs. Untouched: `src/frozen/`, `src/storage/`, `src/sync/`, `supabase/`, navigation, tokens.
- **Additional event capture.** None. Play events already carry `movements` keyed by stable runner ids (`Runner.id`, unchanged by courtesy runners), `scoringOrder` and `thirdOut`; the Engine already derives counted runs (`creditedRuns`).
- **Database and history.** No migration. Every schema-4 game (v0.5 onward) gains clutch figures on its next replay. Schema 1 to 3 games never enter the Season view (`importBackup` accepts schema 4 only), so they contribute nothing, as today for standard statistics.
- **Product decisions.** Q-27 to Q-35 in `requirements.md`, answered by Giovanni on 2026-12-18 (Q-27: FC and ROE count as unconverted opportunities; Q-28 to Q-35: recommended answers). Recorded as D-59 in task 1.
- **Codex conflicts.** See "Codex UX modernization: conflicts and handoff".

## Architecture

```mermaid
flowchart LR
  E[Stored events<br/>config + events] --> R[Engine replay<br/>engine.ts]
  R --> V[ViewState.stats<br/>unchanged]
  R --> P[ViewState.plateAppearances<br/>PA_Records, derived]
  P --> C[clutch.ts<br/>predicates, counters, rates]
  V --> S[library.ts seasonView<br/>Existing_Filters, Person_Key]
  S --> C
  C --> T[ClutchTable.tsx<br/>presentation only]
  S --> B[Season batting table<br/>unchanged]
```

Data flows one way: events, replay, derived records, pure statistics, presentation. Undo, statResolve corrections and engine rule fixes reach the clutch figures through the same replay that rebuilds the standard statistics.

## Components and Interfaces

### `src/domain/types.ts` (additive)

```ts
/** B-212: one plate appearance of our team, as replay saw it. Derived, never persisted. */
export interface PlateAppearanceRecord {
  unitId: string;                 // the play's event id (group child id for grouped plays)
  kind: 'play' | 'absent-out';
  outcome?: Outcome;              // the play's outcome (kind 'play' only); FC and ROE matter for SR3B (Q-27)
  batterId: string; inning: number; half: Half;
  outsBefore: number;             // 0..2
  basesBefore: Readonly<Partial<Record<Base, { runnerId: string; playerId: string }>>>;
  batterOut: boolean;             // the batter's own movement went to 'out' (absent-out: true)
  countedRunIds: readonly string[]; // runs that counted on this play (creditedRuns[unitId])
  credit: Readonly<Record<ClutchCreditField, number>>;
  pending: readonly CreditField[]; // unresolved fields for this unit and batter
}
export type ClutchCreditField = 'PA' | 'AB' | 'H' | '2B' | '3B' | 'HR_F' | 'HR_I' | 'TB' | 'BB' | 'SF' | 'RBI' | 'GIDP';
// ViewState gains:
plateAppearances?: readonly PlateAppearanceRecord[];
```

The field is optional, like `courtesy?`, so hand-built `ViewState` objects in existing tests still type-check.

### `src/domain/engine.ts` (additive edits only)

| Function | Change |
|---|---|
| `initialView` | `plateAppearances: []` |
| `MutableView` type | `plateAppearances: PlateAppearanceRecord[]` |
| `applyPlay` | Before `s.PA += 1`: capture `outsBefore`, `basesBefore` from `list` (participants with `from > 0`) and `prior = { ...view.stats[batterId] }`. After `s.RBI += rbi`: push the record with `outcome = action.outcome`, `credit[f] = s[f] - prior[f]`, `batterOut = batterMove.to === 'out'`, `countedRunIds = credited`, `pending = [...pending]` |
| `applyControl` case `absentOut` | Before `view.outs` changes: push a record of kind `absent-out`, zero credit, `batterOut: true`, `countedRunIds: []`, `pending: pendingAttribution ? ['PA', 'AB'] : []` |
| `applyControl` case `statResolve` | After resolving: find the record with `unitId === action.targetId && batterId === entry.playerId`; add `v[f]` to `credit[f]` for each resolved field; remove those fields from `pending` |

No existing statement changes behaviour. `R` and `BB2` are not part of Credit: runs belong to the runner who reached (domain rules), and BB2 is a subset of BB.

### `src/domain/clutch.ts` (new, pure)

```ts
export type ClutchRate = number | null;            // null = undefined (dash)
export interface ClutchCounters {
  PA: number; AB: number; H: number; '2B': number; '3B': number; HR: number; TB: number; BB: number; SF: number; RBI: number; GIDP: number; // RISP
  opp3B: number; sr3b: number;
  pending: boolean;                                 // an included RISP record holds unresolved fields
}
export interface ClutchRates { AVG: ClutchRate; OBP: ClutchRate; SLG: ClutchRate; OPS: ClutchRate; SR3BPct: ClutchRate }

export const zeroClutch: () => ClutchCounters;
export function isRisp(r: PlateAppearanceRecord): boolean;                  // basesBefore[2] || basesBefore[3]
export function isThirdBaseOpportunity(r: PlateAppearanceRecord): boolean;  // kind 'play' && basesBefore[3] && outsBefore <= 1
export function isSr3b(r: PlateAppearanceRecord): boolean;                  // opp && credit.H === 0 && !countedRunIds.includes(basesBefore[3].runnerId)
                                                                            //   && (batterOut || outcome === 'FC' || outcome === 'ROE')   (Q-27)
export function includedRecords(state: GameState): readonly PlateAppearanceRecord[]; // revert: inning <= officialCutoff
export function addRecord(c: ClutchCounters, r: PlateAppearanceRecord): ClutchCounters;
export function addCounters(a: ClutchCounters, b: ClutchCounters): ClutchCounters;
export function gameClutch(state: GameState): Readonly<Record<string, ClutchCounters>>; // by roster player id
export function aggregateClutch(states: readonly GameState[]): Map<string, ClutchCounters>; // by personKey; season and career
export function clutchRates(c: ClutchCounters): ClutchRates;               // via rates(); null for zero denominators; OPS null when AB = 0

export interface ClutchThresholds { minRispAB: number; min3BOpp: number }
export const RISP_AB_OPTIONS = [0, 5, 10, 20] as const;
export const OPP_3B_OPTIONS = [0, 3, 5, 10] as const;
export type ClutchColumn = 'player' | 'rispAB' | 'avg' | 'ops' | 'opp3B' | 'sr3b' | 'sr3bPct';
export interface ClutchSort { column: ClutchColumn; direction: 'asc' | 'desc' }
export const DEFAULT_DIRECTION: Record<ClutchColumn, 'asc' | 'desc'>;      // player asc; sr3b, sr3bPct asc; others desc
export const DEFAULT_CLUTCH_SORT: ClutchSort;                              // { column: 'ops', direction: 'desc' }
export type ClutchCell = { value: number } | { missing: 'undefined' | 'below-minimum' };
export interface ClutchRow {
  key: string; name: string; number: string; pending: boolean;
  counters: ClutchCounters; rates: ClutchRates;                         // true values, for exports and Codex
  rispAB: number; avg: ClutchCell; ops: ClutchCell; opp3B: number; sr3b: number; sr3bPct: ClutchCell; // what the table shows
}
export interface ClutchView { rows: ClutchRow[]; filteredPlayers: number }
export function clutchView(season: SeasonView, thresholds: ClutchThresholds, sort: ClutchSort): ClutchView;
export function sortClutchRows(rows: readonly ClutchRow[], sort: ClutchSort): ClutchRow[];
export function formatPercent(v: number): string;                         // 33.3%
```

`clutchView` aggregates `season.games` (already limited by Last 5 games), keeps only Person_Keys present in `season.players` (already filtered by search, Min 10 PA and Women), applies the listing rule (Requirement 11.3) and masks rates below a group minimum. Sorting puts cells with `missing` after every value cell in either direction; ties order by name, then number.

### `src/components/ClutchTable.tsx` (new, presentation only)

Props: `{ view: SeasonView, thresholds, setThresholds, sort, setSort }`. `thresholds` (default `DEFAULT_CLUTCH_THRESHOLDS`, Any and Any) and `sort` (default OPS/RISP descending) are held in `Season`, so switching to Batting and back keeps them (Requirement 11.8; review round 1, M-1). Renders:

1. `.filter-row` with two labelled selects, "Min RISP AB" and "Min 3B OPP".
2. A muted line, "N of M players · – = no qualifying opportunity or below the minimum".
3. `.table-scroll` > `table.season-table.clutch-table` with a caption (sr-only), `<th scope="col" aria-sort>` containing `<button type="button" className="sort-header">`, and one row per `ClutchRow`. A `missing` cell renders `<span aria-hidden="true">–</span><span className="sr-only">not available</span>` or `…below minimum`.
4. The empty state "No player has a qualifying opportunity for these filters."
5. `<details className="clutch-help"><summary>About clutch stats</summary><dl>…</dl></details>`, collapsed by default.

It imports only from `src/domain/clutch.ts`, `library.ts` (types, `formatRate`) and React.

### `src/components/StatsViews.tsx` (Season players panel only)

Add `const [category, setCategory] = useState<'batting' | 'clutch'>('batting')` in `Season`. Directly above `<h2>Season batting</h2>`, render `<div className="seg side-pill stats-tabs" role="group" aria-label="Statistics category">` with Batting and Clutch buttons (`aria-pressed`). While Clutch is pressed, render `<h2>Clutch hitting</h2>` and `<ClutchTable view={view} />` in place of the Season batting heading, count line and table. Everything else in `Season`, and `StatsScreen`, `Games` and `GameDetail`, stays as is.

### `src/styles.css`

One block appended at the end, commented `/* B-212 clutch table: sortable headers and help */`: `.sort-header` (inherits font, transparent background, `min-block-size: var(--tap-min)`, `min-inline-size: var(--tap-min)`, focus via the existing focus tokens), `.clutch-table` numeric alignment, `.clutch-help` spacing. Hover styling only inside `@media (hover: hover)`. No existing rule is moved or edited.

### Documentation

- `docs/project/domain-rules.md`: rows "RISP statistics" and "SR3B" (with the edge-case table below), after D-59 is recorded.
- `docs/project/decisions.md`: D-59 with the answers to Q-27 to Q-35.
- `docs/project/backlog.md`: B-212 (this feature), next IDs updated; deferred items as new backlog rows at close-out.
- `docs/ux/design-system.md`: inventory rows for `ClutchTable`, `.sort-header` (sortable table header pattern) and the Stats outside a game paragraph.

## Data Models

| Data | Stored? | Owner | Notes |
|---|---|---|---|
| Play and control events | Yes (unchanged) | Persistence_Layer, cloud | No new fields |
| `ViewState.plateAppearances` | No, derived on every replay | Engine | Rebuilt from active events; undo removes records by replaying the remaining prefix |
| `ClutchCounters`, `ClutchRates`, `ClutchRow` | No | `clutch.ts` | Recomputed per render through `useMemo` |
| Threshold and sort choices | No | `Season` state, passed to `ClutchTable` | Kept across the Batting / Clutch switch; reset when the Season view unmounts, like the Existing_Filters |

### Edge-case treatments (to be copied into domain-rules after approval)

| Situation (runner on third, 0 or 1 out before) | 3B OPP | SR3B | RISP effect |
|---|---|---|---|
| Strikeout, infield fly, dead-ball out (XFR penalty), runner holds | 1 | 1 | PA, AB |
| Ground out or caught ball, runner scores and the run counts | 1 | 0 | PA, AB (SF instead of AB when the sacrifice-fly rule applies) |
| Sacrifice fly scores the runner | 1 | 0 | PA, SF |
| Caught ball, runner doubled off or out on appeal | 1 | 1 | PA, AB |
| Double play, 1 out before: batter out, runner crosses but the run does not count (Q-29) | 1 | 1 | PA, AB, GIDP when a ground force DP |
| Double play, 0 out before: batter out, runner's run counts | 1 | 0 | PA, AB, GIDP when a ground force DP |
| Fielder's choice, batter safe, runner out at home or held, run does not count (Q-27) | 1 | 1 | PA, AB |
| Reached on error, runner's run does not count (Q-27) | 1 | 1 | PA, AB |
| Fielder's choice or reached on error, runner's run counts | 1 | 0 | PA, AB |
| Hit (any), including a batter put out stretching (Q-28) | 1 | 0 | PA, AB, H, TB |
| Walk, BB2, authorized walk | 1 | 0 | PA, BB |
| XFR with pending AB, H, TB | 1 | by movements | PA now; AB, H, TB after statResolve; row pending meanwhile |
| Absent-slot auto-out (Q-30) | 0 | 0 | Only the resolved PA and AB credit |
| Runner out between plays ends the half before the PA | no record | no record | none |
| Courtesy runner on third | same runner id | same rule | same rule |
| Two outs before | 0 | 0 | RISP still counts when 2B or 3B is occupied |
| Run cap or walk-off limit reached mid-play | Handled by "run counted"; with the cap, a play is only allowed while at least one run can count, and the runner from third crosses first in normal scoring orders | | |

## Error Handling

- **Replay failure.** Unchanged: a game that does not replay is counted in the existing "could not be read" notice and contributes no standard or clutch figures.
- **Missing record field.** `clutch.ts` treats an absent `plateAppearances` (a `ViewState` built outside the Engine) as no records, never as an error.
- **statResolve without a record.** Cannot happen for events the Engine accepted; if no record matches, the Engine still resolves the standard statistics exactly as today and the clutch credit stays pending, so the row keeps its `…` marker instead of showing invented values.
- **Zero denominators.** `clutchRates` returns `null`; the table shows a dash with the accessible text "not available".
- **No qualifying rows.** The empty-state sentence replaces the table.

## Testing Strategy

Unit and property tests run with `node --test` (`npm test`) and `fast-check` 4.11.0 (D-51), at least 100 runs per property. New test files go in `tests/v09/` so the `npm test` script and `package.json` stay unchanged (fewer conflicts with Codex).

| File | Kind | Covers |
|---|---|---|
| `tests/v09/clutch-records.test.ts` | Examples | Requirement 1: record fields per play, grouped plays (coed BB2), absent-out, statResolve update, undo, `backupJson` unchanged |
| `tests/v09/clutch-stats.test.ts` | Examples and edge cases | Requirements 2 to 8: empty bases, first only, second, third, multiple and bases loaded; 0, 1 and 2 outs; hit, walk, K, groundout, flyout, sacrifice fly, FC, ROE, double plays; runner advancement success and failure; zero denominators; game, season (with Last 5) and career aggregation; reverted game cutoff; XFR pending and resolution; a historical schema-4 backup JSON (v0.5-era config without `sacFly` or `courtesy`) through `importBackup`; a schema-3 record left out |
| `tests/v09/clutch-properties.test.ts` | Properties 1 to 8 | Random legal games and record sets (see below) |
| `tests/v09/clutch-view.test.ts` | Examples | Requirement 11.1 Existing_Filters, thresholds, row listing, empty state data, sort defaults |
| `tests/browser/stats-clutch.spec.ts` | Playwright functional (CI) | Requirements 9 to 13: category control, columns, dashes, pending marker, header sorting and `aria-sort`, selects, definitions disclosure, keyboard operation, no page-level horizontal scroll and 44 px controls at 360 by 800 and 390 by 844, Batting table unchanged |
| Existing suites | Regression | `npm test`, `npm run typecheck`, `npm run build`, `node scripts/check-no-secrets.mjs`; CI runs functional, accessibility, touch-target and visual suites |

The random game generator plays outcomes from the always-available set (1B, 2B, 3B, HRI, BB, K, groundout, airout, GIDP, FC when legal) through the existing test helpers (`play`, `exec`, `withBases`, `finishOurHalf`, `quick` in `tests/v05/helpers.ts`), skips a transition the Engine rejects, inserts undo events at random points, and optionally ends the game with `endGame` revert. Property tests prove domain behaviour only; there is no server behaviour in this feature.

Not property-tested: UI rendering and layout (browser functional tests), the no-new-input and no-migration constraints (review, unchanged `supabase/` and Scoring components), branch, CI and merge steps (process).

Local checks before review: `npm run typecheck`, `npm test`, `npm run build`. The database script is not needed because no migration, policy or function changes. Browser and visual suites run in CI only (cost discipline).

### Expected visual baseline changes

| Screen | Sizes | Change | Treatment |
|---|---|---|---|
| `stats-season` | 360 by 800, 390 by 844 | The Batting / Clutch category control appears above Season batting | Reported by CI for information; no re-baseline until v1.0 (D-58) |
| Others | both | None expected | Any other difference is a regression to investigate |

Roles: every role that can open the Season view today (Guest, Standard User, any Team_Role, Device_Team); no role-specific variant. States: no games, games without opportunities, pending credit, reverted game. Text sizes: normal first; the existing 200% Stats test keeps running unchanged.

## Correctness Properties

### Property 1: Credit equals the standard statistics

*For any* legal event history (including undo events and an optional revert ending), and for every player and every Credit field, the sum of that field over the game's PA_Records equals `view.stats[player][field]`, and the sum over `includedRecords(state)` equals `officialProjection(state).stats[player][field]`.

**Validates: Requirements 1.2, 1.6, 2.6, 6.1, 6.2, 6.4**

### Property 2: Records match the pre-play state (reference model)

*For any* legal event history, the play PA_Records, in order, correspond one-to-one with the active plays of our team (group children included), and each record's `outsBefore`, `basesBefore` and `countedRunIds` equal the `outs`, `bases` of the state obtained by replaying the events before that play and the `creditedRuns` of that play.

**Validates: Requirements 1.1, 1.3, 1.4, 4.4**

### Property 3: Undo leaves no trace

*For any* event history with undo events, the PA_Records of `replay(config, events)` equal the PA_Records of replaying only the active events without the undo records.

**Validates: Requirements 1.7**

### Property 4: Classification predicates match the definitions

*For any* generated PA_Record (bases mask 0 to 7, outs 0 to 2, kind, any outcome, batter out or safe, hit or not, third runner's run counted or not), `isRisp` is true exactly when base 2 or 3 is occupied; `isThirdBaseOpportunity` is true exactly when the kind is play, base 3 is occupied and outs are at most 1; `isSr3b` is true exactly when the record is an opportunity, H credit is 0, the original third runner's id is not counted, and the batter is out or the outcome is FC or ROE; and a record adds at most 1 to RISP PA, 3B OPP and SR3B.

**Validates: Requirements 2.1, 2.3, 2.5, 4.1, 4.3, 4.5**

### Property 5: Counters are filtered sums and stay bounded

*For any* list of PA_Records, the RISP counters equal the field-wise sum of Credit over the RISP records, and SR3B ≤ 3B OPP ≤ number of play records, and every RISP counter ≤ the same standard total.

**Validates: Requirements 2.4, 2.6, 4.5**

### Property 6: Rates agree with the existing rate rules

*For any* clutch counters, `clutchRates` returns AVG, OBP and SLG equal to `rates()` of the same counters when their denominators are positive and `null` otherwise; OPS equals OBP plus SLG when RISP AB is positive and `null` otherwise; and SR3B% equals 100 × SR3B / 3B OPP when 3B OPP is positive and `null` otherwise.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 4.8, 4.9**

### Property 7: Aggregation sums before rating and ignores order

*For any* list of games, `aggregateClutch` returns, for each Person_Key, the field-wise sum of the per-game counters, and the same map for every permutation of the list; the rates of the aggregate equal `clutchRates` of the summed counters.

**Validates: Requirements 3.7, 7.2, 7.3, 7.5**

### Property 8: Listing and sorting rules

*For any* rows, thresholds and sort, the listed rows are exactly those meeting Requirement 11.3; a row below a group's minimum has that group's rate cells marked below minimum; and `sortClutchRows` returns a permutation in which every value cell precedes every missing cell, value cells are ordered in the requested direction, and equal values are ordered by name then number.

**Validates: Requirements 10.4, 10.5, 11.3, 11.4, 11.5**

## Codex UX modernization: conflicts and handoff

| Area | Conflict risk | Mitigation |
|---|---|---|
| `src/components/StatsViews.tsx` `Season` | Medium: v1.0 Stats modernization will likely restyle this panel | Insertion limited to the category control and one conditional; all clutch markup lives in `ClutchTable.tsx`, which Codex can move as one unit |
| `src/styles.css` | Medium: v0.9.7 to v0.9.9 rewrote about 1,200 lines | One appended, commented block; no existing rule touched; tokens only |
| `stats-season` visual baseline | Low: deferred to v1.0 (D-58) | Listed as an expected difference |
| `src/domain/engine.ts`, `types.ts` | Low: Codex's checkpoints did not touch them | Additive edits only |
| `docs/ux/design-system.md` | Low | New inventory rows only |

Handoff interface for Codex: render `ClutchTable` (or a replacement) from `clutchView(season, thresholds, sort)`; every value, mask and order comes from `src/domain/clutch.ts`, so a redesigned table needs no statistical code. The PR description lists modified files, new components, the `PlateAppearanceRecord` data model change and the `clutch.ts` exports.

## Release workflow

- Worktree outside Google Drive from verified `origin/feature/v1.0-mobile-ux` (`50a9b85` at spec time; re-verify before branching). Giovanni's checkout is not switched, stashed or cleaned.
- The spec files written in Giovanni's checkout are untracked there. They are committed on the feature branch; before Giovanni's checkout later fast-forwards to a commit that contains them, the untracked copies must be removed with his agreement, or git will refuse the update.
- PR to `feature/v1.0-mobile-ux`. CI does not run automatically for that base (D-55): `gh workflow run ci.yml --ref feature/clutch-hitting-analytics`, then `scripts/ops/ci-status.sh`. The visual job stays red by design (D-58); every other job must pass.
- No `release-baselines.sh`, no `deploy-dev.sh`, no tag. Merge only after the exact phrase (Q-35), with `gh pr merge <pr> --merge --match-head-commit <sha>`.
- Independent review: the Engine edit touches scoring code, so one review by an agent that did not write it, using the severity rule and the two-round limit in `cost-discipline.md`.
