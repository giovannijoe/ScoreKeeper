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
| Late-arrival batting order (B-221) | A slot that has not had a turn may move down one place or to the bottom, and the slots between shift up. A plate appearance, a skip or an auto-out counts as a turn; no slot moves after the lineup turns over. A bench player may join as a new bottom slot until the last slot has had its first turn. A substituted-out player re-entering this way follows the game's re-entry rule. The in-game order is `view.order`; `config.lineup` stays frozen. Statistics and credit do not change, only which slot is due |
| Roll Previous Lineup source and carry-forward (D-114) | The source is a Final game on the same date, from the team's record by team ID, whichever device scored it. When both candidates have a scheduled time, the later one wins; otherwise the later game-end time wins, with game ID breaking ties. End time is the accepted log's final active event time. This is the same-day exception to D-99's "no recorded timestamps". The preview names opponent and score and, with two or more candidates, offers "Use a different game from today". With no game finished earlier that day, Roll is not offered and says why. The final order carries substitutes who finished in a slot and late arrivals and call-ups who batted; bench players who never played are dropped |
| Absent batter who arrives | The due-slot card offers “He's here · bat now”, which uses the existing availability event to mark the slot available with no PA, AB or out. The profile's auto-out or skip stays available as the alternative |
| Absent auto-out credit (D-112) | The league's auto-out stays the default with no prompt, and “He's here · bat now” overrides it before the out. After later plays, a team-only absent auto-out can be charged to the player as PA 1, AB 1, H 0 through one confirmation and an optional note. The appended event changes only that player's credit: outs, bases, score and fence counts stay unchanged. It is undone in order through LIFO undo. An auto-out with pending credit uses the same Scorebook action to resolve through `statResolve`, never a second credit. Only the scoring holder's path may append it; a Final cloud game is reopened first (D-72, D-27). Changing an auto-out to a hit is deferred (#151) |
| SNL (Sunday Night Lights) | A player who misses a turn and returns takes an auto-out for the missed turn. Skip the remaining turns of a player who leaves the game early. The built-in profile uses the umpire ruling at each due turn to distinguish these cases. |
| Key derived statistics | **OBP** and **OPS** are the default season rates. This game shows counts only (D-60). SO counts official strikeout plays (K) for the batter. HR combines fence and inside-the-park credits. GP uses the existing games-played count, including games with a plate appearance, a run or pending credit. Courtesy running alone does not count toward GP. |
| ROE (reached on error) | Off by default (slowpitch rarely keeps error stats); a team may turn it on for itself |
| RBI when a runner scores on a throw, error or defensive indifference after a hit | Typically allowed globally |
| Batter credited with a single who advances on a missed cutoff | Team discretion |
| Fence HR limit | The limit never removes HR(F). Over the limit, a tap records what the league says: an automatic batter out (dead ball, runners stay) or the umpire's ruling (`fenceTap`, `overLimitOut` in `src/domain/overLimit.ts`). With no fence, or when it is not our turn, HR(F) is unavailable |
| Association templates | A league profile may name the association it is based on (NSA, SPN, USSSA). Applying one sets only the coed walk option, the over-limit penalty and the sacrifice-fly rule, and keeps the league's own fence mode and limits (`applyAssociation` in `src/domain/profiles.ts`). A game saved without a sacrifice-fly rule keeps the outfield-only rule |
| Rule states | Templates start with every rule **proposed**; one toggle confirms all; editing one or more uses multi-select. Unconfirmed items are usually umpire rulings (field) as opposed to stat-keeping rules (ROE, SAC fly) |
| Who confirms rules | The **Captain confirms the team's copy**. League-level ownership comes later (B-201) |
| Statistics source | Game and season figures are recomputed by replaying the plays (`officialProjection` in `src/domain/export.ts`, `seasonView` in `src/domain/library.ts`). They are never stored and never computed in screen code |
| Season and season player | **Season (D-87, WP-4, #68, v1.3.2):** a season is one cloud team, by team ID, in one calendar year. It counts only the games in that team's cloud record that are not discarded and are Final with their complete log accepted by the server (D-79); a game is never counted because its team name matches. Signed out, and for a team that exists only on this device, there are no season statistics; each game keeps its Box Score and Scorebook. Offline, a signed-in member sees the team's season as of the last cloud sync, labelled with that time. A game not linked to the team counts only after it is added to the team and accepted. A season player uses the player ID within a verified team when the ID matches its roster. Season batting, leaders, Clutch and CSV use the current roster name and number, including a cleared number. Games or players without a verified roster match retain name-plus-number grouping. Individual game records retain their original roster snapshot |
| Last 5 games (D-98, D-99, WP-4, #132, v1.3.2) | Last 5 and the order of a team's games follow the date each game was played, newest first. Only the optional game time (the time of the scheduled game it was started from, when entered) breaks a tie on one date; a game without a time sorts after the timed games of that date, and remaining ties go by game ID. Recorded timestamps (when plays were recorded, saved, uploaded or imported) are never used (`orderGames` in `src/domain/library.ts`) |
| RISP statistics | A plate appearance is RISP when a runner was on second or third immediately before it, with 0, 1 or 2 outs; it counts once however many runners were in scoring position. RISP PA, AB, H, 2B, 3B, HR (HR(F) + HR(I)), TB, BB, SF, RBI and GIDP are the player's normal credit summed over RISP plate appearances only. AVG/RISP = H/AB, OBP/RISP = (H+BB)/(AB+BB+SF), SLG/RISP = TB/AB, OPS/RISP = OBP/RISP + SLG/RISP; a zero denominator shows a dash, and OPS/RISP shows a dash when RISP AB is 0 (D-59). Rates come from counters summed over all included games, never averaged per game. Derived from replay, never stored |
| SR3B | A third-base opportunity (3B OPP) is a play plate appearance with a runner on third and 0 or 1 out before it. SR3B (stranded runner on third) is a 3B OPP where the batter is credited no hit, the original third-base runner's run does not count on that play, and either the batter is out or the play is a fielder's choice or reached on error (D-59, Q-27). "Scores" means the run counted for the team. SR3B% = SR3B / 3B OPP × 100. Treatments are in the edge-case table below |
| Finished games | A finished game never appears as in progress and cannot be taken over or handed off; viewing it again is fine |
| Opponent run correction (D-72) | A completed opponent half can be set to its correct run total, higher or lower, with a reason, in an active or Final game. The correction is appended; the original entries stay. That inning's line score, the total, the official score (up to a reverted ending's cutoff) and the W/L/T result follow it. Limits: at least the half's credited fence HRs; at most its run cap and, in their final-inning home half, the winning run (a fence-HR exemption applies only if the half had one). Earlier stops, mercy offers and endings stand. Our own runs change only by correcting plays |
| Take-over | A Captain can take over any game; a scorer only games they started; handoff works for everyone |
| Coed | M/F categories; walk options per association; a last-out CR uses the same category |
| Saved lineups (D-114) | A default or named saved lineup keeps only the batting order; its saved bench is empty. Applying one puts every other active roster player under "Not attending today", with "Add to bench" offered, and never fills the bench automatically. Existing saved lineups load without their old bench. A scheduled game keeps its own prepared bench. `lineup_presets` keeps its `bench` column, `teams.default_lineup` keeps its JSON shape, and the client saves both benches empty; this replaces D-12 (F3) for saved lineups |

SR3B and RISP edge cases (D-59; runner on third and 0 or 1 out before, unless the row says otherwise):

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

Invariants that make rule fixes safe: scoring history is immutable, frozen game formats replay exactly, and statistics
come from replay, so a corrected engine rule fixes old games without any data change.

The game copies that statistics replay are written and deleted only through `src/storage/persistence.ts`: `saveGame` (in the
same transaction as the active slot), `importLibrary` and `replaceLibraryGame` (never the active slot), `removeFromLibrary`
(never the open game), `discardGame`, `removeDiscardedCopy` and `closeDiscardedSlot` (D-77: sync removes a copy of a game the team
discarded; the open game only in one checked transaction). Who may discard is the permission matrix in `.kiro/steering/authorization.md`, not
the storage function. Tests: `tests/v08/over-limit.test.ts`, `associations.test.ts`, `library.test.ts`, `library-v081.test.ts`.
