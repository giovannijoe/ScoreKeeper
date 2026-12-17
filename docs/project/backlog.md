# Backlog, open questions and evidence
Status: advisory. Agent-maintained; Giovanni decides scheduling. IDs are never reused.
- When an item is scheduled for a release, add it to that release's spec (`.kiro/specs/vX.Y.Z-<name>/requirements.md`) with the same ID and mark it here as `Scheduled vX.Y.Z`. Remove it from this file once the release is merged.
- When a question is answered, write the decision into `decisions.md` with a new D- ID and delete the question here (the D- row names it).
- Next IDs: B-207, Q-26, E-09.

Types: Bug (observed wrong behaviour), Finding (new need), Design, Wording, Hardening, Planned, Investigation. Sizes: S / M / L.

## Backlog

| ID | Item | Type | Size | Schedule when |
|---|---|---|---|---|
| B-201 | League-level rule ownership (a league and its admin publish confirmed profiles that teams adopt) | Planned | L | After v1.0 with SK-15, unless Giovanni approves earlier (D-19) |
| B-202 | Modern look for the CR tag on the base | Design | S | Redesign (v0.9.6+) |
| B-203 | Why the `stats-season` baseline shows no About line (CI shows it stable) | Investigation | S | Any time; curiosity only |
| B-204 | Dropped with the handover kit (D-41): the kit `sk fix` step no longer applies. Kept only so the ID is not reused | — | — | — |
| JF-2 | Joint finding 2: "Use the cloud game → The cloud cannot be reached" while Sync works. Likely the fetch-verify-then-download order in `Cloud.tsx` `resolveGame` (unproven) | Bug | S–M | After evidence E-02 |
| JF-4 | Joint finding 4 hardening: H1 keep an in-progress setup lineup across reconnect; H2 name lost lineups before "Keep my team" | Hardening | M | After evidence E-03 |

## Open questions for Giovanni

| ID | Item | Question |
|---|---|---|
| Q-10 | B-101 | Now that team-wide discard has shipped, should the empty IHT/FT vs Buffaloes duplicate (`f8835d11-602e-4675-8363-cb805e1e9ecb`) and the H8 Us vs PGM game be discarded? Data change only through the app's discard, with his OK |
Answered questions Q-01 to Q-09 and Q-11 to Q-25 are recorded as D-22 to D-36 and D-42 to D-51.

## Evidence requested from Giovanni

| ID | Requested | Evidence needed | Purpose |
|---|---|---|---|
| E-02 | 2026-12-11 | Joint finding 2 reproduction on iPad Safari, MacBook and S24: the exact message, and whether it shows "(HTTP …)" | Diagnose JF-2 before fixing |
| E-03 | 2026-12-11 | Appendix B read-only SQL of the v0.9.3 assessment (removed presets, `default_lineup_cleared` audit rows) | JF-4 |
| E-04 | 2026-12-11 | The About-box developer attribution text | Observation 11 |
| E-05 | 2026-12-11 | Observation 12 screenshot (serif text, Custom Stats / ROVR badges) | Redesign |
