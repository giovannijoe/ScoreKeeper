# Slowpitch domain rules
Status: normative; the single source for scoring, credit and statistic rules (D-57). Loaded automatically through `.kiro/steering/domain-rules.md`.
- **Changing what the app scores, credits or counts** needs Giovanni's approval and a D- entry in `decisions.md`.
- **Wording, clarification, or writing down behaviour that already exists and is tested** needs no approval; say so in the commit message.

**Before you build or change any scoring, credit or statistic behaviour that this table does not cover, confirm the rule
with Giovanni.** (In v0.9.3 the courtesy runner was credited with the run, which is MLB pinch-runner logic; it cost a fix
patch before merge.)

| Topic | Rule |
|---|---|
| Courtesy runner (CR): run credit | The **original batter (the player who reached)** is credited with the run. The courtesy runner is not |
| CR: statistic | CR is a **tracked count**, so leaderboards can show who courtesy-runs most |
| CR: display | While a courtesy runner is on base, the base shows a "CR" tag and still names the player who reached. The tag's look may change (B-202); its meaning may not |
| CR: limits | League-configurable ("none", "unlimited", "once", "last-out", same-runner-once). Unlimited means no friction. Limits are tracked and noted, never enforced (the umpire decides) |
| CR vs substitution | Separate concepts. A CR is not a substitution; the player keeps the batting slot |
| Key derived statistics | **OBP** is the most important, **OPS** second. Game and season stats lead with them |
| ROE (reached on error) | Off by default (slowpitch rarely keeps error stats); a team may turn it on for itself |
| RBI when a runner scores on a throw, error or defensive indifference after a hit | Typically allowed globally |
| Batter credited with a single who advances on a missed cutoff | Team discretion |
| Fence HR limit | The limit never removes HR(F). Over the limit, a tap records what the league says: an automatic batter out (dead ball, runners stay) or the umpire's ruling (`fenceTap`, `overLimitOut` in `src/domain/overLimit.ts`). With no fence, or when it is not our turn, HR(F) is unavailable |
| Association templates | A league profile may name the association it is based on (NSA, SPN, USSSA). Applying one sets only the coed walk option, the over-limit penalty and the sacrifice-fly rule, and keeps the league's own fence mode and limits (`applyAssociation` in `src/domain/profiles.ts`). A game saved without a sacrifice-fly rule keeps the outfield-only rule |
| Rule states | Templates start with every rule **proposed**; one toggle confirms all; editing one or more uses multi-select. Unconfirmed items are usually umpire rulings (field) as opposed to stat-keeping rules (ROE, SAC fly) |
| Who confirms rules | The **Captain confirms the team's copy**. League-level ownership comes later (B-201) |
| Statistics source | Game and season figures are recomputed by replaying the plays (`officialProjection` in `src/domain/export.ts`, `seasonView` in `src/domain/library.ts`). They are never stored and never computed in screen code |
| Season and season player | A season is one team name in one calendar year. A season player is one name plus jersey number, because player ids are reused by Setup's sample rows; a renamed or renumbered player starts a new season line |
| Finished games | A finished game never appears as in progress and cannot be taken over or handed off; viewing it again is fine |
| Take-over | A Captain can take over any game; a scorer only games they started; handoff works for everyone |
| Coed | M/F categories; walk options per association; a last-out CR uses the same category |

Invariants that make rule fixes safe: scoring history is immutable, frozen game formats replay exactly, and statistics
come from replay, so a corrected engine rule fixes old games without any data change.

The game copies that statistics replay are written and deleted only through `src/storage/persistence.ts`: `saveGame` (in the
same transaction as the active slot), `importLibrary` and `replaceLibraryGame` (never the active slot), `removeFromLibrary`
(never the open game) and `discardGame`. Who may discard is the permission matrix in `.kiro/steering/authorization.md`, not
the storage function. Tests: `tests/v08/over-limit.test.ts`, `associations.test.ts`, `library.test.ts`, `library-v081.test.ts`.
