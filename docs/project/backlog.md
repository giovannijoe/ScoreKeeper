# Backlog, open questions and evidence
Status: advisory. Agent-maintained; Giovanni decides scheduling. IDs are never reused.
- When an item is scheduled for a release, add it to that release's spec (`.kiro/specs/vX.Y.Z-<name>/requirements.md`) with the same ID and mark it here as `Scheduled vX.Y.Z`. Remove it from this file once the release is merged.
- When a question is answered, write the decision into `decisions.md` with a new D- ID and delete the question here (the D- row names it).
- Next IDs: B-223, Q-36, E-09. (B-221 is taken by `fix/b-221-late-arrival-lineup`.)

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
| B-219 | Team Dashboard "Resume Scoring" tap was lost when the strikeout's upload finished between mouse-down and mouse-up: the "Upload pending" pill left the header, the status strip shrank 32px and the button moved out from under the pointer. Proven from CI run 50588294829's trace and a local delayed-`append_game_events` reproduction; the resume logic was not at fault. `v096-team-dashboard.spec.ts` now waits for Cloud Saved before opening the dashboard, as `cloud-visual.spec.ts` does. Remaining UI hardening: keep the header geometry stable while the pending pill appears and disappears, so a tap during sync is not lost (related to B-213) | Bug | S | Giovanni to schedule; a visual change needs baseline approval (D-58) |
| B-220 | Team Dashboard → Access: show pending invitations with recipient, role, creation and expiry times, and history with accepted, expired or revoked status and the acceptance time. Let Captains revoke or replace pending invitations under existing permissions. Replacing an invitation invalidates the previous code and reveals the new code once. Only the team's Owner can replace an invitation that grants Captain. | Finding | M | Backlog, release to be scheduled by Giovanni |
| B-222 | A downloaded copy of a teammate's game reads like a broken one. The status strip shows "● Saved on this device" (the same words as a device-only game) and Account & sync → Games in the cloud is empty once the game is Final, although the cloud holds the whole game. Observed 2026-12-20, IHT/FT @ Outcasts (`741f1e37…`): one device sent all 83 plays and handed off after Final; the Captain's phone held the downloaded copy and looked stuck. Cause: `cloudPill` returns no cloud status for a copy with `upload: false`, and the games list shows only uploading games and games in progress elsewhere. Display not chosen yet: candidates include "Following · Cloud Saved" in the status strip, a "Followed games" group in Games in the cloud, or both. Sync details (Account & sync) already explains it | Wording | S | Giovanni to choose the display; a visible change needs baseline approval (D-58) |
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
