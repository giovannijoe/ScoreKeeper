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
| B-205 | **Authorization model redesign.** Separate the account-level capability from team-level roles. Rename the capability "Captain account" (create new teams) to **League Admin** (ownership can be transferred; a team's creator need not stay its owner). "Captain" is only a role within a particular team. Account & sync must never say "This account is not a Captain account yet" to someone who is Captain of a team; it states two non-conflicting facts: (1) "You are Captain of TEAM A, TEAM C…", (2) "This account is not enabled to create its own teams" with the request action. Observed in v0.9.5 dev acceptance (carrgiancarlog is Captain of IHT/FT but sees the "not a Captain account" banner). Affects copy, `private.is_captain_account` naming/docs, App Admin screens and tests; no permission behaviour change intended unless approved (D-40) | Design | M–L | v0.9.6 authorization + information-architecture redesign |
| B-206 | **Information architecture: two operating contexts.** Guest/offline: Game Setup stays the landing page (score quickly). Authenticated: land on a **dashboard** (teams, upcoming scheduled games, recent results, start a game) with a persistent bottom navigation **HOME · TEAMS · STATS · ACCOUNT**, available outside a game. Today the bottom bar exists only during a game and Teams/scheduling is reachable only via the small "Manage teams & rosters" button on Setup (found in v0.9.5 dev acceptance). The in-game views (Score, Stats, Scorebook, Teams, More) must keep working; changes routing, app shell and every authenticated screen's baselines (D-40) | Design | L | v0.9.6 authorization + information-architecture redesign |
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
