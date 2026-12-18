# Requirements Document

## Introduction

Clutch hitting analytics adds situational batting statistics to the Season view: hitting with runners in scoring position (RISP) and a new statistic, SR3B (Stranded Runner on Third Base), that counts failures to bring home a runner from third base with fewer than two outs.

The feature is a functional enhancement in the pre-v1.0 cycle. It is built on `feature/clutch-hitting-analytics`, branched from the latest commit of `feature/v1.0-mobile-ux` (verified `origin/feature/v1.0-mobile-ux` at `50a9b85`, the v0.9.9 checkpoint), and merges back into `feature/v1.0-mobile-ux`, not `main`. Codex owns the broader v1.0 UX modernization; this feature extends the existing Season leaderboard and changes no navigation, tokens or shared primitives.

Repository findings that shape the requirements:

- Every play event (schema 4, `diamond-v4`) already records per-runner movements keyed by stable runner ids, the scoring order and the counted runs. The runner on third base before a play, its identity and whether its run counted are therefore known exactly from replay. **No new event capture or scoring input is needed.**
- Statistics are recomputed by replaying events (`docs/project/domain-rules.md`, D-57). Backups, the active slot, library records and cloud events store only `config` and `events`; the replayed view is never persisted. Clutch statistics are derived the same way, so **no database migration and no persisted counter is needed**, and undo, corrections and replay are covered by construction.
- Only schema-4 games (v0.5 and later) enter the Season view today (`importBackup`). Frozen schema 1 to 3 games are replayed read-only and are not part of season statistics; that stays unchanged.
- The existing `rates()` function returns 0 for a zero denominator and `null` for pending credit. Clutch rates need a third state (undefined, shown as a dash), so they use their own null-for-undefined result and a separate pending flag.

### Scope

| ID | Item | Status in this feature |
|---|---|---|
| B-212 | Clutch hitting analytics: RISP counters and rates, SR3B, Clutch category on the Season leaderboard | In scope (new backlog item, added in task 1) |
| Q-27 to Q-35 | Statistical and product decisions listed below | Answered with the spec approval; recorded as D-59 |
| Deferred | A career (all seasons) screen; clutch columns in the Season stats CSV; clutch figures in the This game box score | Out of scope; recorded as backlog candidates in close-out |
| Deferred | Visual re-baselining of `stats-season` | Deferred to the v1.0 release (D-58) |

### Product decisions (answered by Giovanni on 2026-12-18; recorded as D-59 in task 1)

Q-28 to Q-35: Giovanni accepted the recommended answer A.

| ID | Question | Answer |
|---|---|---|
| Q-27 | Fielder's choice or error where the batter is safe and the runner from third is retired or held | Giovanni: a fielder's choice or reached-on-error is an opportunity that was not converted, although the batter is not out. It counts one 3B OPP and one SR3B whenever the Original_Third_Runner's run does not count. This extends the "batter records an out" rule; walks and hits remain excluded |
| Q-28 | Batter credited with a hit but put out on the bases, runner from third held | A: no SR3B; a credited hit is never a failed opportunity |
| Q-29 | Runner from third crosses the plate but the run does not count (third-out force or timing, appeal) | A: SR3B counts; "scores" means the run counted for the team |
| Q-30 | Absent-slot auto-out | A: never a 3B OPP or SR3B; it enters RISP counters only through the PA and AB credit the league resolves for it |
| Q-31 | OPS/RISP when RISP AB is 0 (for example only RISP walks) | A: dash. OPS/RISP needs both OBP/RISP and SLG/RISP defined. Season OPS keeps its current behaviour |
| Q-32 | Sample-size minimums | A: two selects, Min RISP AB (Any, 5, 10, 20) and Min 3B OPP (Any, 3, 5, 10), both default Any, not saved. A row is listed when it meets at least one minimum with at least one opportunity; the rates of a group it does not meet show a dash and sort last |
| Q-33 | Where the category lives | A: a Batting / Clutch category control on the Season players panel switches the table; Leaders and the season card stay as they are |
| Q-34 | Career aggregation | A: domain function and tests only; no career screen in this feature |
| Q-35 | Merge approval for a non-release merge into `feature/v1.0-mobile-ux` | A: Giovanni types exactly "Merge clutch-hitting-analytics"; merge commit through the PR, no tag |

## Glossary

- **Engine**: the schema-4 scoring engine, `src/domain/engine.ts` (`replay`, `applyPlay`, `applyControl`).
- **Clutch_Module**: the new pure module `src/domain/clutch.ts` that classifies plate appearances and computes clutch counters, rates and table rows. It contains no UI and no storage code.
- **Clutch_Table**: the new presentation component `src/components/ClutchTable.tsx` that shows Clutch_Module rows on the Season view.
- **Season_View**: the Season tab of `StatsScreen` in `src/components/StatsViews.tsx`, fed by `seasonView` in `src/domain/library.ts`.
- **Scoring_Screen**: every screen and dialog used to record a play.
- **Persistence_Layer**: `src/storage/persistence.ts`, the backup JSON (`backupJson`), library records and the cloud event store.
- **Release_Workflow**: the git, CI and merge steps for this feature (`.kiro/steering/release-process.md`, `scripts/ops/`).
- **PA_Record**: one derived record per plate appearance of our team, appended by the Engine during replay to `ViewState.plateAppearances`. It holds the situation before the plate appearance and the credit the plate appearance produced. It is never persisted.
- **Credit**: the PlayerStats fields a plate appearance gave the batter (PA, AB, H, 2B, 3B, HR_F, HR_I, TB, BB, SF, RBI, GIDP), under the existing official rules.
- **RISP_PA**: a PA_Record in which at least one runner occupied second or third base immediately before the plate appearance.
- **Third_Base_Opportunity (3B OPP)**: a PA_Record of kind play in which a runner occupied third base and there were zero or one outs immediately before the plate appearance.
- **Original_Third_Runner**: the runner, identified by runner id, who occupied third base immediately before a Third_Base_Opportunity.
- **SR3B**: a Third_Base_Opportunity in which the batter is credited no hit, the Original_Third_Runner's run is not among the runs counted on that play, and either the batter's own movement is an out or the play's outcome is a fielder's choice (FC) or reached on error (ROE) (Q-27).
- **SR3B%**: SR3B divided by 3B OPP, times 100.
- **Undefined_Rate**: a rate whose denominator is zero; displayed as a dash, never as zero.
- **Pending_Credit**: existing unresolved credit (`ViewState.pending`) from an umpire fence ruling (XFR) or an absent-slot auto-out with pending attribution.
- **Official_Cutoff**: for a game ended with the revert treatment, the last completed inning whose statistics are official (`control.ended.officialCutoff`).
- **Person_Key**: the existing season identity of a player, name plus jersey number (`personKey` in `src/domain/library.ts`).
- **Existing_Filters**: the Season view filters search, Min 10 PA, Women (F) and Last 5 games.

## Requirements

### Requirement 1: Plate appearance situation records

**User Story:** As a scorer, I want clutch statistics to come from the plays I already record, so that I never enter anything extra during a game.

Source: B-212, D-57, domain-rules "Statistics source".

#### Acceptance Criteria

1. WHEN the Engine applies a play for our team, THE Engine SHALL append one PA_Record holding the unit id, batter id, inning, half, the outs before the play, the runner id and player id on each base occupied before the play, the play's outcome, whether the batter's own movement is an out, and the play's Credit.
2. THE Engine SHALL compute the Credit of a PA_Record as the difference between the batter's PlayerStats immediately after and immediately before the play.
3. WHEN the Engine applies a play, THE Engine SHALL record in the PA_Record the run ids counted on that play.
4. WHEN the Engine applies an atomic group, THE Engine SHALL append one PA_Record for each child play, each holding the situation immediately before that child play.
5. WHEN the Engine applies an absent-slot auto-out, THE Engine SHALL append one PA_Record of kind absent-out holding zero Credit and the Pending_Credit fields the auto-out created.
6. WHEN a statResolve event resolves Pending_Credit for a unit, THE Engine SHALL add the resolved values to the Credit of that unit's PA_Record and remove the resolved fields from its pending fields.
7. THE Engine SHALL build PA_Records only while replaying active events, so that an undone event leaves no PA_Record.
8. THE Engine SHALL produce the same statistics, unit summaries, transition results and every other existing ViewState field as before this feature for every event history.
9. THE Persistence_Layer SHALL write the same backup JSON, library record and cloud event content as before this feature.
10. THE Scoring_Screen SHALL ask the scorer for no input that it did not ask for before this feature.

### Requirement 2: RISP counters

**User Story:** As a coach, I want to see how each player hits with runners in scoring position, so that I can judge situational batting.

Source: B-212.

#### Acceptance Criteria

1. WHEN a runner occupied second base or third base immediately before a plate appearance, THE Clutch_Module SHALL classify its PA_Record as a RISP_PA.
2. WHEN no runner occupied second or third base immediately before a plate appearance, THE Clutch_Module SHALL exclude that plate appearance from every RISP counter.
3. THE Clutch_Module SHALL count each RISP_PA once, however many runners were in scoring position.
4. THE Clutch_Module SHALL compute a player's RISP PA, AB, H, 2B, 3B, HR, TB, BB, SF, RBI and GIDP as the sum of the Credit of that player's RISP_PA records, with HR equal to HR_F plus HR_I.
5. THE Clutch_Module SHALL classify a RISP_PA by the bases before the plate appearance with zero, one or two outs.
6. THE Clutch_Module SHALL count, for any set of PA_Records, RISP counters that are less than or equal to the player's standard counters for the same field over the same records.

### Requirement 3: RISP rates

**User Story:** As a coach, I want RISP averages calculated with the same rules as the standard averages, so that the two never disagree in definition.

Source: B-212, Q-31.

#### Acceptance Criteria

1. THE Clutch_Module SHALL compute AVG/RISP as RISP H divided by RISP AB.
2. THE Clutch_Module SHALL compute OBP/RISP as (RISP H plus RISP BB) divided by (RISP AB plus RISP BB plus RISP SF), the formula of the existing `rates` function.
3. THE Clutch_Module SHALL compute SLG/RISP as RISP TB divided by RISP AB.
4. THE Clutch_Module SHALL compute OPS/RISP as OBP/RISP plus SLG/RISP.
5. IF a rate's denominator is zero, THEN THE Clutch_Module SHALL return that rate as an Undefined_Rate.
6. IF RISP AB is zero, THEN THE Clutch_Module SHALL return OPS/RISP as an Undefined_Rate.
7. THE Clutch_Module SHALL compute every RISP rate from counters summed over all included plate appearances, never by averaging per-game rates.

### Requirement 4: SR3B opportunities and stranded runners

**User Story:** As a coach, I want to see how often a batter fails to bring home a runner from third with fewer than two outs, so that I can coach run production.

Source: B-212, Q-27, Q-28, Q-29.

#### Acceptance Criteria

1. WHEN a runner occupied third base and there were zero or one outs immediately before a plate appearance recorded as a play, THE Clutch_Module SHALL classify its PA_Record as a Third_Base_Opportunity.
2. IF there were two outs immediately before the plate appearance, THEN THE Clutch_Module SHALL exclude that plate appearance from 3B OPP and SR3B.
3. WHEN the batter on a Third_Base_Opportunity is credited no hit, the Original_Third_Runner's run is not among the runs counted on that play, and either the batter's own movement is an out or the outcome is FC or ROE, THE Clutch_Module SHALL count one SR3B for the batter.
4. THE Clutch_Module SHALL identify the Original_Third_Runner by the runner id recorded in the PA_Record, never by whether third base is occupied after the play.
5. THE Clutch_Module SHALL count at most one SR3B per plate appearance.
6. IF the batter's own movement on a Third_Base_Opportunity is not an out and the outcome is neither FC nor ROE, THEN THE Clutch_Module SHALL count no SR3B for that plate appearance.
7. IF the batter is credited a hit on a Third_Base_Opportunity, THEN THE Clutch_Module SHALL count no SR3B for that plate appearance.
8. THE Clutch_Module SHALL compute SR3B% as SR3B divided by 3B OPP, times 100.
9. IF 3B OPP is zero, THEN THE Clutch_Module SHALL return SR3B% as an Undefined_Rate.

### Requirement 5: Documented edge-case treatments

**User Story:** As Giovanni, I want every unusual play to have one written and tested clutch treatment, so that the statistics are predictable.

Source: B-212, Q-27 to Q-30.

#### Acceptance Criteria

1. WHEN a double play with one out before it retires the batter and the Original_Third_Runner crosses the plate without the run counting, THE Clutch_Module SHALL count one 3B OPP and one SR3B.
2. WHEN a double play with no outs before it retires the batter and the Original_Third_Runner's run counts, THE Clutch_Module SHALL count one 3B OPP and no SR3B.
3. WHEN a fielder's choice leaves the batter safe on a Third_Base_Opportunity and the Original_Third_Runner's run does not count, THE Clutch_Module SHALL count one 3B OPP and one SR3B, whether the Original_Third_Runner is retired or held.
4. WHEN the batter reaches on an error on a Third_Base_Opportunity and the Original_Third_Runner's run does not count, THE Clutch_Module SHALL count one 3B OPP and one SR3B.
5. WHEN a sacrifice fly scores the Original_Third_Runner, THE Clutch_Module SHALL count one 3B OPP, no SR3B, one RISP PA, one RISP SF and no RISP AB.
6. WHEN a caught ball retires the batter and the Original_Third_Runner is doubled off or out on appeal, THE Clutch_Module SHALL count one 3B OPP and one SR3B.
7. WHEN a strikeout, infield fly or dead-ball out retires the batter and the Original_Third_Runner does not score, THE Clutch_Module SHALL count one 3B OPP and one SR3B.
8. WHEN a play ends the half-inning and retires the batter while the Original_Third_Runner's run does not count, THE Clutch_Module SHALL count one SR3B.
9. WHILE a courtesy runner runs for the Original_Third_Runner, THE Clutch_Module SHALL apply the same treatment as for the original runner, using the unchanged runner id.
10. WHEN a lineup substitution or courtesy-runner change happens between plate appearances, THE Clutch_Module SHALL evaluate the next plate appearance from the bases and outs immediately before it.
11. WHEN a runner out between plays ends the half-inning before the batter's plate appearance is recorded, THE Clutch_Module SHALL count no plate appearance for that batter.
12. THE Clutch_Module SHALL exclude PA_Records of kind absent-out from 3B OPP and SR3B.
13. WHEN an absent-out PA_Record has resolved PA or AB Credit and a runner in scoring position, THE Clutch_Module SHALL include that resolved Credit in the RISP counters.
14. WHEN an umpire fence ruling (XFR) leaves AB, H and TB pending on a RISP_PA, THE Clutch_Module SHALL count the RISP PA and add the AB, H and TB only after they are resolved.
15. WHEN a fielder's choice or reached-on-error play on a Third_Base_Opportunity counts the Original_Third_Runner's run, THE Clutch_Module SHALL count one 3B OPP and no SR3B.
16. WHEN a walk on a Third_Base_Opportunity leaves the Original_Third_Runner on third, THE Clutch_Module SHALL count one 3B OPP and no SR3B.

### Requirement 6: Pending credit and official projection

**User Story:** As a coach, I want clutch figures to follow the same official projection and pending rules as the standard figures, so that a called or unresolved game is treated consistently.

Source: B-212, domain-rules "Statistics source".

#### Acceptance Criteria

1. WHERE a game ended with the revert treatment, THE Clutch_Module SHALL count only that game's PA_Records whose inning is at or before the Official_Cutoff.
2. WHERE a game did not end with the revert treatment, THE Clutch_Module SHALL count every PA_Record of that game.
3. WHILE a player's included RISP_PA records hold unresolved pending fields, THE Clutch_Module SHALL mark that player's clutch row as pending.
4. THE Clutch_Module SHALL count, for every player and every Credit field, the same total over all included PA_Records as the official projection (`officialProjection`) holds for that player and field.

### Requirement 7: Game, season and career aggregation

**User Story:** As a coach, I want season and career clutch figures built from the underlying counts, so that a small game never distorts a season rate.

Source: B-212, Q-34, domain-rules "Season and season player".

#### Acceptance Criteria

1. THE Clutch_Module SHALL compute clutch counters for one game per roster player id.
2. THE Clutch_Module SHALL aggregate clutch counters for several games by Person_Key, summing every counter before any rate is computed.
3. THE Clutch_Module SHALL produce the same aggregated counters and rates for a set of games in any order.
4. WHEN the Season_View shows a season, THE Clutch_Module SHALL aggregate the same games the Season_View uses, including the Last 5 games filter.
5. THE Clutch_Module SHALL provide one aggregation function that accepts games from any number of seasons, so that career figures use the same rules as season figures.

### Requirement 8: Historical compatibility

**User Story:** As Giovanni, I want old games to gain clutch figures automatically where the record is complete, and never show invented figures, so that history stays true.

Source: B-212, product invariant 3, D-57.

#### Acceptance Criteria

1. WHEN a saved schema-4 game is replayed, THE Clutch_Module SHALL derive its clutch figures from its stored events without any change to stored data.
2. IF a saved game does not replay through `importBackup`, THEN THE Clutch_Module SHALL contribute no clutch figures for it, as for standard statistics.
3. THE Clutch_Module SHALL derive clutch figures without a database migration and without a persisted counter.
4. THE Clutch_Module SHALL distinguish a zero count, an Undefined_Rate and Pending_Credit in its results.
5. THE Clutch_Module SHALL derive no clutch value that the replayed events do not determine.

### Requirement 9: Clutch category on the Season leaderboard

**User Story:** As a coach on a phone, I want a Clutch category next to the season batting table, so that I can compare players' situational hitting.

Source: B-212, Q-33, D-56, D-58.

#### Acceptance Criteria

1. THE Season_View SHALL show a category control with the options Batting and Clutch on the season players panel, with Batting selected by default.
2. WHILE Batting is selected, THE Season_View SHALL show the existing Season batting table unchanged.
3. WHILE Clutch is selected, THE Clutch_Table SHALL show the columns Player, RISP AB, AVG/RISP, OPS/RISP, 3B OPP, SR3B and SR3B%.
4. THE Season_View SHALL keep the season card, the pending-credit notice, the Leaders list, the CSV button and Recent games unchanged.
5. THE Clutch_Table SHALL appear wherever the Season_View appears, with no new route, navigation entry or permission check.
6. THE Clutch_Table SHALL show AVG/RISP and OPS/RISP in the existing rate format (`formatRate`) and SR3B% with one decimal place and a percent sign.
7. WHEN a value is an Undefined_Rate, THE Clutch_Table SHALL show a dash with the accessible text "not available".
8. WHILE a row is pending, THE Clutch_Table SHALL show the existing pending marker "…" after the player's name.
9. THE Clutch_Table SHALL take every value from the Clutch_Module and compute no statistic itself.

### Requirement 10: Sorting

**User Story:** As a coach, I want to sort the clutch table by any column, so that I can rank players by what I care about.

Source: B-212.

#### Acceptance Criteria

1. WHEN the Clutch_Table first opens, THE Clutch_Table SHALL sort rows by OPS/RISP, highest first.
2. WHEN the user activates a column header that is not the current sort column, THE Clutch_Table SHALL sort by that column in its default direction: AVG/RISP, OPS/RISP, RISP AB and 3B OPP highest first; SR3B and SR3B% lowest first; Player A to Z.
3. WHEN the user activates the header of the current sort column, THE Clutch_Table SHALL reverse the sort direction.
4. THE Clutch_Module SHALL place rows whose sort value is an Undefined_Rate or below the group minimum after every other row, in either direction.
5. THE Clutch_Module SHALL order rows with equal sort values by player name and then jersey number.
6. THE Clutch_Table SHALL expose the sort column and direction through `aria-sort` on the column header.

### Requirement 11: Existing filters and sample-size minimums

**User Story:** As a coach, I want to hide small samples separately for RISP and third-base situations, so that one lucky at-bat does not top the table.

Source: B-212, Q-32.

#### Acceptance Criteria

1. THE Clutch_Table SHALL list only season players that pass the Existing_Filters currently selected.
2. THE Clutch_Table SHALL offer a Min RISP AB select with the options Any, 5, 10 and 20, and a Min 3B OPP select with the options Any, 3, 5 and 10, each defaulting to Any.
3. WHEN a player has at least one RISP PA and meets the Min RISP AB value, or has at least one 3B OPP and meets the Min 3B OPP value, THE Clutch_Module SHALL list a row for that player.
4. IF a listed row does not meet the Min RISP AB value, THEN THE Clutch_Module SHALL return its AVG/RISP and OPS/RISP as below minimum, shown as a dash.
5. IF a listed row does not meet the Min 3B OPP value, THEN THE Clutch_Module SHALL return its SR3B% as below minimum, shown as a dash.
6. THE Clutch_Table SHALL show how many of the filtered season players are listed.
7. IF no row is listed, THEN THE Clutch_Table SHALL show a message that no player has a qualifying opportunity for these filters.
8. WHILE the Season_View stays open, THE Clutch_Table SHALL keep the chosen minimums, sort column and sort direction.

### Requirement 12: Statistic definitions

**User Story:** As a coach, I want short definitions of the clutch statistics on the screen, so that I read them correctly.

Source: B-212.

#### Acceptance Criteria

1. THE Clutch_Table SHALL provide a collapsed disclosure, using the existing `details` and `summary` pattern, with one-sentence definitions of RISP, AVG/RISP, OPS/RISP, 3B OPP, SR3B and SR3B%.
2. THE Clutch_Table SHALL explain in the same disclosure that a dash means no qualifying opportunity or a sample below the chosen minimum.
3. THE Clutch_Table SHALL state in the same disclosure that higher AVG/RISP and OPS/RISP are better and lower SR3B and SR3B% are better.

### Requirement 13: Mobile layout and accessibility

**User Story:** As a scorer on a phone, I want the clutch table to fit the existing Season layout, so that it works one-handed at the field.

Source: D-56, D-58, `docs/ux/design-system.md`.

#### Acceptance Criteria

1. WHILE the Clutch_Table is shown at 360 by 800 and 390 by 844 at normal text size, THE Season_View SHALL have no page-level horizontal scroll, and the table SHALL scroll inside the existing `.table-scroll` container.
2. THE Clutch_Table SHALL give each sort control and each select a hit area of at least 44 px by 44 px.
3. THE Clutch_Table SHALL make the category control, sort controls, selects and disclosure operable by keyboard and expose pressed, sort and expanded states semantically.
4. THE Clutch_Table SHALL use existing tokens and classes (`.seg.side-pill`, `.filter-row`, `.table-scroll`, `table.season-table`), with any new CSS in one commented block appended to `src/styles.css`.
5. THE Season_View SHALL keep the existing accessibility, touch-target and 200% text suites passing.

### Requirement 14: Isolation, regression and handoff

**User Story:** As Giovanni, I want the feature isolated from the v1.0 UX work and documented for Codex, so that the two streams merge without rework.

Source: B-212, D-56, D-57, D-58.

#### Acceptance Criteria

1. THE Release_Workflow SHALL keep every existing test passing with no existing test deleted, skipped or loosened.
2. THE Release_Workflow SHALL change no navigation, Game_Nav, App_Nav, design token, shared primitive or existing screen other than the Season players panel.
3. THE Release_Workflow SHALL leave `src/frozen/` unchanged.
4. WHEN the decisions are approved, THE Release_Workflow SHALL record them as D-59 in `docs/project/decisions.md` and add the RISP and SR3B rules to the table in `docs/project/domain-rules.md`.
5. THE Release_Workflow SHALL document for Codex every modified file, new component, data model change and Clutch_Module interface in `docs/ux/design-system.md` and the pull request description.

### Requirement 15: Branch, CI and merge

**User Story:** As Giovanni, I want the feature built, checked and merged under the existing release safety rules, so that the v1.0 branch stays sound.

Source: release-process.md, D-55, D-58, Q-35.

#### Acceptance Criteria

1. THE Release_Workflow SHALL create `feature/clutch-hitting-analytics` from a verified `origin/feature/v1.0-mobile-ux` commit in a separate git worktree, never in Giovanni's checkout.
2. THE Release_Workflow SHALL open one pull request from `feature/clutch-hitting-analytics` to `feature/v1.0-mobile-ux`.
3. WHEN the work is ready to be judged, THE Release_Workflow SHALL start `ci.yml` by manual dispatch on the branch and read its result once through `scripts/ops/ci-status.sh`.
4. THE Release_Workflow SHALL list the visual differences reported by CI for Giovanni and update no screenshot baseline (D-58).
5. THE Release_Workflow SHALL deploy nothing to `deploy/development`.
6. IF any functional, unit, accessibility or touch-target gate fails, THEN THE Release_Workflow SHALL not request the merge.
7. WHEN Giovanni types exactly "Merge clutch-hitting-analytics", THE Release_Workflow SHALL merge the pull request with a merge commit that matches the tested head commit, with no squash, rebase or force push.
