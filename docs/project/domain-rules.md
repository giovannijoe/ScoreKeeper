# Slowpitch domain rules
Status: normative. Confirmed by Giovanni. Change only with him, and record each change in `decisions.md`.

**Before you build or change any scoring, credit or statistic behaviour that this table does not cover, confirm the rule
with Giovanni.** (In v0.9.3 the courtesy runner was credited with the run, which is MLB pinch-runner logic; it cost a fix
patch before merge.)

| Topic | Rule |
|---|---|
| Courtesy runner (CR): run credit | The **original batter (the player who reached)** is credited with the run. The courtesy runner is not |
| CR: statistic | CR is a **tracked count**, so leaderboards can show who courtesy-runs most |
| CR: display | A "CR" tag on the runner's base; a crude look is fine, the modern look comes with the redesign |
| CR: limits | League-configurable ("none", "unlimited", "once", "last-out", same-runner-once). Unlimited means no friction. Limits are tracked and noted, never enforced (the umpire decides) |
| CR vs substitution | Separate concepts. A CR is not a substitution; the player keeps the batting slot |
| Key derived statistics | **OBP** is the most important, **OPS** second. Game and season stats lead with them |
| ROE (reached on error) | Off by default (slowpitch rarely keeps error stats); a team may turn it on for itself |
| RBI when a runner scores on a throw, error or defensive indifference after a hit | Typically allowed globally |
| Batter credited with a single who advances on a missed cutoff | Team discretion |
| Rule states | Templates start with every rule **proposed**; one toggle confirms all; editing one or more uses multi-select. Unconfirmed items are usually umpire rulings (field) as opposed to stat-keeping rules (ROE, SAC fly) |
| Who confirms rules | The **Captain confirms the team's copy**. League-level ownership comes later (B-201) |
| Finished games | A finished game never appears as in progress and cannot be taken over or handed off; viewing it again is fine |
| Take-over | A Captain can take over any game; a scorer only games they started; handoff works for everyone |
| Coed | M/F categories; walk options per association; a last-out CR uses the same category |

Invariants that make rule fixes safe: scoring history is immutable, frozen game formats replay exactly, and statistics
come from replay, so a corrected engine rule fixes old games without any data change.
