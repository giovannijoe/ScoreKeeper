# Backlog, open questions and evidence
Status: advisory. Agent-maintained; Giovanni decides scheduling. IDs are never reused.
- When an item is scheduled for a release, add it to that release's spec (`.kiro/specs/vX.Y.Z-<name>/requirements.md`) with the same ID and mark it here as `Scheduled vX.Y.Z`. Remove it from this file once the release is merged.
- When a question is answered, write the decision into `decisions.md` with a new D- ID and delete the question here (the D- row names it).
- Next IDs: B-220, Q-36, E-09.

Types: Bug (observed wrong behaviour), Finding (new need), Design, Wording, Hardening, Planned, Investigation. Sizes: S / M / L.

## Backlog

| ID | Item | Type | Size | Schedule when |
|---|---|---|---|---|
| B-201 | App-wide immutable rule templates, delegated publishing per template, and game-only rule overrides | Approved | L | v1.0 pilot (D-69). A separate league entity and league membership remain part of SK-15. |
| B-202 | Modern look for the CR tag on the base | Design | S | Redesign (v0.9.6+) |
| B-203 | Why the `stats-season` baseline shows no About line (CI shows it stable) | Investigation | S | Any time; curiosity only |
| B-204 | Dropped with the handover kit (D-41): the kit `sk fix` step no longer applies. Kept only so the ID is not reused | — | — | — |
| B-207 | 200 % text check (no broken words, no sideways scroll) for Home, Team Overview and App_Nav; today `touch-targets` checks them at normal text only (D-56) | Hardening | S | Only after an observed usability failure (D-58) |
| B-208 | Responsive checks beyond the two visual phone sizes: a large phone and a tablet for the screens whose layout supports them, functional (not new baselines unless approved) (D-56) | Hardening | S–M | Only after an observed usability failure (D-58) |
| B-209 | Source cleanup found in the D-56 audit: rename `RuleProfiles` `ownerTeams` (it holds Captain teams, role `owner`), fix the `--feature*` comment in `tokens.css` (season summary too), remove the unused `.tabs` CSS | Wording | S | Any code release; `.tabs` removal needs a visual check |
| B-210 | Optional CSS modularization of `styles.css` (late overrides, stale index) as its own refactor with visual and functional regression evidence | Design | M | Only if Giovanni schedules it |
| B-211 | `scripts/ops/ci-status.sh` (`wait_run`) can hang in `gh run watch`: observed 2026-12-17 after CI run 50126160194 had completed; `gh` has no HTTP-request timeout and the wait has no deadline, with its output discarded (exact stalled request unproven). Proposed fix when scheduled: a bash 3.2-safe watchdog for `gh` calls (macOS has no `timeout`), bounded 60-second `run_state` checks inside the script with an overall 30-minute limit and compact timeout log, keeping the one-invocation/one-log rule; fake-`gh` hang tests. Create the bugfix spec first (entry point and target release still to choose) | Bug | S–M | Deferred by Giovanni 2026-12-17; reschedule when CI waits next need attention |
| B-212 | Clutch hitting analytics: RISP counters and rates (AVG, OBP, SLG, OPS with runners in scoring position), SR3B (runner stranded on third with fewer than two outs) and a Clutch category on the Season leaderboard, derived from replay with no stored data (D-59) | Finding | M | Merged into feature/v1.0-mobile-ux (6868276); ships v1.0.0 |
| B-213 | Flaky browser test `tests/browser/cloud.spec.ts:143` ("Two devices › definition of done 8 and one scorer per game: a take-over while the first device was offline becomes a Conflict"): passed in CI run 50357852987, then hit the 180 s timeout in run 50359945162 waiting for `.saved-play-bar` inside `strikeout()` (`tests/browser/cloud-support.ts:93`, called from `cloud.spec.ts:157`). The only change between the runs was a CSS rule scoped to `.clutch-table`. Investigate the timing first (does it also fail on `feature/v1.0-mobile-ux`?); never fix by re-running | Investigation | S–M | Before the next CI run counted as green for PR #25 (B-212) |
| B-214 | Fence over-limit penalty is a profile setting, not guaranteed for signed-in teams. Association templates (NSA, SPN, USSSA) set "dead-ball out", so an out fence ball (XFR) is a final batter out. The Generic baseline and any profile left with the penalty unconfirmed record an umpire ruling instead, with AB, H and TB pending until `statResolve`. Giovanni's rule: teams should always carry a league rule that says whether HR(F) is limited and, if so, the limit and the penalty, so the out is never pending. Related gap: `statResolve` accepts H = 1 for a fence ruling where the batter was ruled out, which would also turn an SR3B into a non-SR3B. A fix tightens validation, so it must check that every existing game log still replays (frozen formats). Needs a decision on the default (Q- item) and a spec | Finding | M | After v1.0 unless Giovanni schedules it earlier |
| B-215 | Career (all seasons) clutch screen. The domain already aggregates games from any number of seasons (`aggregateClutch`, tested); B-212 shipped no career screen (D-59, Q-34) | Planned | S–M | Deferred from B-212; only if Giovanni schedules it |
| B-216 | Clutch columns (RISP counts and rates, SR3B) in the Season stats CSV; B-212 left the CSV unchanged (D-59) | Planned | S | Deferred from B-212; only if Giovanni schedules it |
| B-217 | Clutch figures in the This game box score; B-212 shows them on the Season view only (D-59) | Planned | S–M | Deferred from B-212; only if Giovanni schedules it |
| B-218 | Update all 35 exact `✓ Cloud Saved` references across 10 files in `tests/browser` to `Cloud Saved` (D-64). Keep the sync-state assertions and timeouts. Run the affected functional and visual checks before approving the refreshed screenshots. Updating images alone will leave text assertions failing. | Planned | S | v1.0 baseline refresh commit, deferred by Giovanni |
| B-219 | Team Dashboard "Resume Scoring" tap sometimes does nothing. CI run 50588294829 (commit `a354e5c`), `tests/browser/v096-team-dashboard.spec.ts:208`, last step: the trace shows the button enabled and the click delivered, then no navigation and no error for 5 s, about 20 ms before the strikeout's `append_game_events` upload finished. The same test passed in four earlier CI runs, 6/6 locally and 5/5 locally at 6x CPU throttling (each tap navigated in about 10 ms; the button was never disabled). Because the URL never changed, `resumeHomeGame` (`src/App.tsx`) did not take its already-open-game path, so it treated the open game as a different one and `openGame` returned silently: a dismissed `window.confirm`, a held `busyRef` lock, a failed `persist` or an account check. Which one, and why the ids differed, is unproven. Proposed: make each silent exit visible (wait and retry, or "Still saving, try again"), with a test per message, so the next occurrence names its cause; related to B-213. Never fix by re-running | Investigation | S–M | Blocks a green PR #26 run until it is fixed or does not recur |
| JF-2 | Joint finding 2: "Use the cloud game → The cloud cannot be reached" while Sync works. Likely the fetch-verify-then-download order in `Cloud.tsx` `resolveGame` (unproven) | Bug | S–M | After evidence E-02 |
| JF-4 | Joint finding 4 hardening: H1 keep an in-progress setup lineup across reconnect; H2 name lost lineups before "Keep my team" | Hardening | M | After evidence E-03 |

## Open questions for Giovanni

| ID | Item | Question |
|---|---|---|
| Q-10 | B-101 | Now that team-wide discard has shipped, should the empty IHT/FT vs Buffaloes duplicate (`f8835d11-602e-4675-8363-cb805e1e9ecb`) and the H8 Us vs PGM game be discarded? Data change only through the app's discard, with his OK |
Answered questions Q-01 to Q-09 and Q-11 to Q-25 are recorded as D-22 to D-36 and D-42 to D-51; Q-26 as D-57; Q-27 to Q-35 (clutch hitting analytics, B-212) as D-59.

## Evidence requested from Giovanni

| ID | Requested | Evidence needed | Purpose |
|---|---|---|---|
| E-02 | 2026-12-11 | Joint finding 2 reproduction on iPad Safari, MacBook and S24: the exact message, and whether it shows "(HTTP …)" | Diagnose JF-2 before fixing |
| E-03 | 2026-12-11 | Appendix B read-only SQL of the v0.9.3 assessment (removed presets, `default_lineup_cleared` audit rows) | JF-4 |
| E-04 | 2026-12-11 | The About-box developer attribution text | Observation 11 |
| E-05 | 2026-12-11 | Observation 12 screenshot (serif text, Custom Stats / ROVR badges) | Redesign |
