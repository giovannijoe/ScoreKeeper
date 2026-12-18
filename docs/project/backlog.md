# Backlog, open questions and evidence
Status: advisory. Agent-maintained; Giovanni decides scheduling. IDs are never reused.
- When an item is scheduled for a release, add it to that release's spec (`.kiro/specs/vX.Y.Z-<name>/requirements.md`) with the same ID and mark it here as `Scheduled vX.Y.Z`. Remove it from this file once the release is merged.
- When a question is answered, write the decision into `decisions.md` with a new D- ID and delete the question here (the D- row names it).
- Next IDs: B-213, Q-36, E-09.

Types: Bug (observed wrong behaviour), Finding (new need), Design, Wording, Hardening, Planned, Investigation. Sizes: S / M / L.

## Backlog

| ID | Item | Type | Size | Schedule when |
|---|---|---|---|---|
| B-201 | League-level rule ownership (a league and its admin publish confirmed profiles that teams adopt) | Planned | L | After v1.0 with SK-15, unless Giovanni approves earlier (D-19) |
| B-202 | Modern look for the CR tag on the base | Design | S | Redesign (v0.9.6+) |
| B-203 | Why the `stats-season` baseline shows no About line (CI shows it stable) | Investigation | S | Any time; curiosity only |
| B-204 | Dropped with the handover kit (D-41): the kit `sk fix` step no longer applies. Kept only so the ID is not reused | — | — | — |
| B-207 | 200 % text check (no broken words, no sideways scroll) for Home, Team Overview and App_Nav; today `touch-targets` checks them at normal text only (D-56) | Hardening | S | Only after an observed usability failure (D-58) |
| B-208 | Responsive checks beyond the two visual phone sizes: a large phone and a tablet for the screens whose layout supports them, functional (not new baselines unless approved) (D-56) | Hardening | S–M | Only after an observed usability failure (D-58) |
| B-209 | Source cleanup found in the D-56 audit: rename `RuleProfiles` `ownerTeams` (it holds Captain teams, role `owner`), fix the `--feature*` comment in `tokens.css` (season summary too), remove the unused `.tabs` CSS | Wording | S | Any code release; `.tabs` removal needs a visual check |
| B-210 | Optional CSS modularization of `styles.css` (late overrides, stale index) as its own refactor with visual and functional regression evidence | Design | M | Only if Giovanni schedules it |
| B-211 | `scripts/ops/ci-status.sh` (`wait_run`) can hang in `gh run watch`: observed 2026-12-17 after CI run 50126160194 had completed; `gh` has no HTTP-request timeout and the wait has no deadline, with its output discarded (exact stalled request unproven). Proposed fix when scheduled: a bash 3.2-safe watchdog for `gh` calls (macOS has no `timeout`), bounded 60-second `run_state` checks inside the script with an overall 30-minute limit and compact timeout log, keeping the one-invocation/one-log rule; fake-`gh` hang tests. Create the bugfix spec first (entry point and target release still to choose) | Bug | S–M | Deferred by Giovanni 2026-12-17; reschedule when CI waits next need attention |
| B-212 | Clutch hitting analytics: RISP counters and rates (AVG, OBP, SLG, OPS with runners in scoring position), SR3B (runner stranded on third with fewer than two outs) and a Clutch category on the Season leaderboard, derived from replay with no stored data (D-59) | Finding | M | Scheduled v1.0.0 (`.kiro/specs/v1.0.0-clutch-hitting-analytics/`) |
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
