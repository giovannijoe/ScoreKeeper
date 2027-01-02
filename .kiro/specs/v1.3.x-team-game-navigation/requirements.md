# Requirements Document: v1.3.x Team and game navigation

**Status: approved by Giovanni 2026-12-30 (D-101). Requirements, design and tasks approved.** Written directly, without Kiro's spec workflow, so the folder has no `.config.kiro` (D-101). See `design.md` and `tasks.md`.

**Wave 5 amendment: recorded 2026-12-31 (D-109 to D-114); Giovanni approves this amendment by merging the docs-only PR.** It adds WP-9, WP-10 and WP-8c in `v1.3.4` to `v1.3.6`.

## Introduction

v1.3.x carries reconciliation Waves 4 and 5 (D-83, D-85). It has three original parts plus the Wave 5 amendment:

- **WP-4:** a cloud team's games and season come from its cloud record.
- **WP-6:** one read-only Game page per game.
- **WP-7:** one team screen, predictable Back, and a reliable return to scoring.
- **Wave 5:** WP-9 and WP-10 ship in `v1.3.4`, WP-8c during a game ships in `v1.3.5`, and WP-8c at Setup ships in `v1.3.6`, in number order after `v1.3.3` (D-109).

The release lives on `feature/v1.3.x`, with versioned sub-branches (D-90). The navigation choices were decided on 2026-12-30 (D-91 to D-96), and every layout change follows the design guidelines (D-96). Screen text never says "plan" (D-97), and Last 5 follows the date played and the optional scheduled-game time (D-98, D-99).

Sources:
- `docs/audits/diamond-ledger-audit-reconciliation-2026-12-25.md`, sections 3, 5 and 8
- `docs/audits/information-architecture-audit.md`, sections 3.3, 4 and 6
- `docs/audits/pilot-feedback-2026-12-20-issue-proposal.md`, items N3, N4, N5, N15 and N18
- the issues listed below

Acceptance criteria carry test IDs in brackets. The red-first browser tests for WP-6, WP-7 and #133 are in:
- `tests/browser/v13x-game-page.spec.ts` (WP-6)
- `tests/browser/v13x-team-screen.spec.ts` (WP-7, including G9)
- `tests/browser/v13x-return-to-scoring.spec.ts` (WP-7)
- `tests/browser/v13x-wording.spec.ts` (#133)

Each test names its requirement. WP-4 tests, unit tests and property tests are written with `design.md` and `tasks.md`, because they depend on function names the design has not chosen yet.

### Scope

| Issue | Legacy ID | Part | Scope in this release |
|---|---|---|---|
| [#68](https://github.com/giovannijoe/ScoreKeeper/issues/68) | | WP-4 | Season and team games from the team's cloud record by team ID (D-87). Requirement 1 |
| [#69](https://github.com/giovannijoe/ScoreKeeper/issues/69) | | WP-4 | "On this device only" labels and a confirmed "Add this game to <team>" (D-67, D-87, D-100). Requirement 4 |
| [#121](https://github.com/giovannijoe/ScoreKeeper/issues/121) | | WP-4 | No season statistics signed out or for a device-only team. Requirement 2 |
| [#122](https://github.com/giovannijoe/ScoreKeeper/issues/122) | | WP-4 | Offline season from the last sync, with its time. Requirement 3 |
| [#123](https://github.com/giovannijoe/ScoreKeeper/issues/123) | | WP-4 | Live pilot check 12. Requirement 5 |
| [#124](https://github.com/giovannijoe/ScoreKeeper/issues/124) | | WP-4 | Read-only listing of each pilot team's Final cloud games, reviewed before WP-4 merges. Requirement 5 |
| [#132](https://github.com/giovannijoe/ScoreKeeper/issues/132) | | WP-4 | Last 5 and the team's game order by date, then time (D-98, NEW-10), and the season CSV's scope (D-98, D-99). Requirement 1 |
| [#82](https://github.com/giovannijoe/ScoreKeeper/issues/82) | | WP-6 | Read-only Game page (D-91) and launch landing (D-93). Requirements 6 to 14, 16 and 17 |
| [#55](https://github.com/giovannijoe/ScoreKeeper/issues/55) | B-230 | WP-6 | One game file label and name (D-92). Requirement 15 |
| [#70](https://github.com/giovannijoe/ScoreKeeper/issues/70) | | WP-7 | One team screen, hidden sections explained, TEAMS chrome, Home sections, main action order, Account links (D-94, D-95). Requirements 18 to 20, 24 and 27 to 29 |
| [#72](https://github.com/giovannijoe/ScoreKeeper/issues/72) | | WP-7 | In-game Teams opens the game's team, and the Return to scoring bar (D-94, D-95). Requirements 21 and 26 |
| [#85](https://github.com/giovannijoe/ScoreKeeper/issues/85) | | WP-7 | Discarded games in the team's Games section (D-94). Requirement 22 |
| [#71](https://github.com/giovannijoe/ScoreKeeper/issues/71) | | WP-7 | Remove the duplicate Quick links panel. Requirement 23 |
| [#131](https://github.com/giovannijoe/ScoreKeeper/issues/131) | | WP-7 | A signed-in account without League Admin creates a team on this device (NEW-12). Requirement 25 |
| [#133](https://github.com/giovannijoe/ScoreKeeper/issues/133) | | Any | Screen text says "scheduled game", never "plan" (D-97). Requirement 33 |
| [#147](https://github.com/giovannijoe/ScoreKeeper/issues/147) | NEW-13 | WP-9 | Only live, unstarted scheduled games count toward the 200 limit (D-110). Requirement 35 |
| [#125](https://github.com/giovannijoe/ScoreKeeper/issues/125) | | WP-9 | Remove or repoint a started scheduled game through an audited Co-Captain+ action (D-110). Requirement 36 |
| [#86](https://github.com/giovannijoe/ScoreKeeper/issues/86) | | WP-9 | Cloud game events are never purged; Discarded games stay restorable (D-110, D-94 (4)). Requirement 37 |
| [#149](https://github.com/giovannijoe/ScoreKeeper/issues/149) | NEW-15 | WP-10 | Temporary PD-8 rule: Keep my game for Captains and Co-Captains, with automatic retry of a failed discard (D-111). Requirement 38 |
| [#148](https://github.com/giovannijoe/ScoreKeeper/issues/148) | NEW-14 | WP-10 | Every Take over confirmation says when the last play reached the team (D-111). Requirement 39 |
| [#50](https://github.com/giovannijoe/ScoreKeeper/issues/50) | B-226 | WP-8c | Charge a team-only absent auto-out as PA 1, AB 1, H 0, credit only (D-112). Requirement 40 |
| [#57](https://github.com/giovannijoe/ScoreKeeper/issues/57) | B-232 | WP-8c | Add a roster or typed player during a game, including roster-name matching and allowed batting spots (D-113). Requirement 41 |
| [#127](https://github.com/giovannijoe/ScoreKeeper/issues/127) | | WP-8c | Same-day Roll Previous Lineup source, choice and final-order carry-forward (D-114). Requirement 42 |
| [#77](https://github.com/giovannijoe/ScoreKeeper/issues/77) | | WP-8c | Saved lineups keep the batting order only; today's bench is chosen at Setup (D-114). Requirement 43 |

**Deferred, with the decision that defers each:**
- A member list for every role, and invitation history: WP-5b, #44 and #75, which wait for PD-7 (D-94 (3)).
- The team screen for guests: a later spec (D-94 (1)).
- Player identity and call-up statistics: WP-8b (#56's duplicate-ID alias action, #58 and D-73). #56's roster-name matching moves into #57 (D-113); only the alias action stays in WP-8b.
- Keep my game alternates: #150, with no milestone and Status Deferred. The temporary D-111 rule ships in v1.3.4; the later design adds at most one badge and one optional decision.
- Changing a past auto-out to a hit: #151, with no milestone and Status Deferred (D-112).
- Team-defined seasons: #88.

### Decisions implemented

| Decision | Summary |
|---|---|
| D-79, D-87 | A cloud team's season counts only Final games with an accepted log in the team's cloud record, by team ID. There are no season statistics signed out or for a device-only team. Offline, the season shows the last sync with its time. An unlinked game counts only after "Add to team" |
| D-67 | A signed-in import joins a cloud team only where the account is Scorer or higher |
| D-91 | The read-only Game page. Its part (4) also settles PD-4 as option A |
| D-92 | One game file label and name |
| D-93 | Launch landing (supersedes D-47) |
| D-94 | One team screen: in-game Teams, the explanation where Access is hidden, Discarded in Games, the TEAMS buttons moved |
| D-95 | The Return to scoring bar, Home sections, the team's main action order, and the Account and Home links |
| D-96 | Every layout change follows `.kiro/steering/design-system.md` and `docs/ux/design-system.md` |
| D-97 | Screen text and accessible names never use the word "plan"; it is a "scheduled game" |
| D-103 | Home cards: In progress (Resume only for a game this device controls), Scheduled games, Recent scores |
| D-106 | Unfinished games read "In progress" everywhere; the team's Games list is "In progress", not "Live" |
| D-98, D-99 | Last 5 and the team's game order follow the date played, newest first; only the optional scheduled-game time breaks a tie; recorded timestamps are never used |
| D-100 | #69: the "On this device only" label and the confirmed "Add this game to <team>" |
| D-109 | Wave 5 scope: WP-9 and WP-10 in v1.3.4, WP-8c in v1.3.5 and v1.3.6, in number order after v1.3.3; amends D-83's scope and the Deferred list |
| D-110 | PD-12 option A: the 200 limit counts only live, unstarted scheduled games; audited remove/repoint for a started scheduled game; no cloud event purge; no Upcoming date cut-off |
| D-111 | Temporary PD-8: Keep my game for Captains and Co-Captains, automatic discard retry, Scorer keeps Download/Use cloud; NEW-14 last-play time in every Take over confirmation |
| D-112 | #50 auto-out credit: PA 1, AB 1, H 0 only, appended and undone in order; pending credit uses `statResolve`; auto-out to a hit stays deferred |
| D-113 | #57 in-game and Setup additions, allowed spots, roster matching, same-ID Call-up, new event types; amends D-86 for additions; WP-8b keeps aliases and D-73 |
| D-114 | #127 same-day Roll Previous Lineup source, choice and final-order carry-forward; #77 saved lineups keep batting order only, replacing D-12 (F3) |
| D-25, D-27, D-40, D-61, D-77 | Unchanged unless the rows above say otherwise |

### Open points for review before approval

Settled on 2026-12-30:
- Home section names follow D-103 (In progress, Scheduled games, Recent scores), replacing the D-95 (2) names.
- The accessible names the tests use are accepted as written (design-system section 10). Renaming one later changes the tests in the same commit.
- NEW-10 is filed as #132. Games without a time follow D-99, and recorded timestamps are never used.
- #69 is approved (D-100).
- Branches: the approved spec is committed to `feature/v1.3.x`. The sub-branches are `v1.3.1` (WP-6, Game page), `v1.3.2` (WP-4, team season) and `v1.3.3` (WP-7, team screen and return to scoring). #133 is committed directly to `feature/v1.3.x`. Each red-first test file moves to the branch whose code turns it green.

- The team's main action (D-95 (3)) keeps the current reading: the next upcoming scheduled game, with the Prepare Lineup step (D-102). Requirement 28 states it.
- The spec is written directly, without Kiro's spec workflow (D-101).

No open points remain.

## Glossary

- **Scoring_Slot**: the one active game this device can score (`src/storage/`). Only Start, Resume, Claim, Take over and Restore write it.
- **Scoring_Here**: the Scoring_Slot holds an unfinished game that this device scores. That is either a team game this device holds scoring authority for, or an unfinished guest or device-only game.
- **Followed game**: a team game another device is scoring, or a Final, held here as a read-only copy.
- **Game_Page**: the read-only page for one game ID (D-91).
- **Team_Screen**: the team dashboard (`TeamDashboard.tsx`), the only signed-in team screen (D-94).
- **Return_Bar**: the Return to scoring bar (D-95 (1)).
- **App_Nav, Game_Nav**: the bottom navigation bars (D-40, D-61): HOME, TEAMS, STATS and ACCOUNT, then Score, Box Score, Scorebook, Teams and More.
- **Scheduled game**: a team game a Co-Captain or above schedules ahead, with its opponent, date, optional time, side and lineup. The code and the audits call it a plan (`ScheduledPlan`, `scheduled_games`); screen text never does (D-97).
- **Game_Index**: the per-game read model from WP-3a (`src/sync/gameIndex.ts`).
- **Capability_Mirror**: `src/sync/permissions.ts`, which mirrors Server permissions to show or explain controls. It is never security.
- Captain means the database role `owner`. Owner means `teams.owned_by` (`authorization.md`).

## Requirements

### Part A. Team record and season (WP-4)

### Requirement 1: Season from the team's cloud record

**User Story:** As a team member, I want every device to show the same season, so that we agree on what counts.

Source: #68, #132; D-79, D-87 (1), D-98; reconciliation WP-4 and NEW-10; `domain-rules.md` "Season and season player" and "Last 5 games".

#### Acceptance Criteria

1. THE Season view, leaders, Clutch, games played, Last 5 and season CSV of a cloud team SHALL count exactly the games in that team's cloud record, by team ID and calendar year, that are not discarded and are Final with their complete log accepted by the Server.
2. THE app SHALL never count a game for a cloud team because its team name matches, on any device.
3. WHEN two devices signed in to the same team have synced, THEY SHALL show the same record, game count and season lines, including when one of them holds a same-name device game.
4. Live games and unsent plays SHALL show on the game itself, never in the season.
5. Roll Previous Lineup SHALL take its source game from the team's record by team ID, never from a same-name device game.
6. Last 5 and the team's game order SHALL follow the date each game was played, newest first. On one date, only the optional time of the scheduled game it was started from SHALL break the tie, a game without a time SHALL sort after the timed games, and games that still tie SHALL be ordered by game ID (D-98, D-99).
7. THE order SHALL never use a recorded timestamp: when plays were recorded, saved, uploaded or imported (D-99).
8. THE season CSV SHALL state the team, the season year, any filter applied (for example Last 5 games) and the number of games it covers (#132).
9. THE WP-3a parity report (`src/sync/gameParity.ts`) SHALL be removed (#124).
10. Statistics SHALL stay derived from plays, and no stored format SHALL change.

### Requirement 2: No season statistics signed out or for a device-only team

Source: #121; D-87 (2).

#### Acceptance Criteria

1. WHEN signed out, Stats SHALL show the games, each with its Box Score and Scorebook, and no season batting, leaders, Clutch or season CSV.
2. A device-only team's dashboard and Stats SHALL show no season totals, and SHALL say why in one sentence.
3. Game records, exports and imports SHALL be unchanged, and no stored data SHALL be removed.

### Requirement 3: Offline season

Source: #122; D-87 (3); D-84 principle 1.

#### Acceptance Criteria

1. WHEN signed in and offline, a cloud team's season SHALL equal what the last successful sync showed, labelled with that sync's time.
2. WHEN back online, the label SHALL clear after the next sync, and the figures SHALL follow the cloud.

### Requirement 4: Where each team and game is saved, and Add to team

Source: #69; D-67, D-87 (4), D-100.

#### Acceptance Criteria

1. A device-only team or game with a cloud team's name SHALL be labelled "On this device only" in every list, including "Playing for", and the label SHALL stay correct when switching from signed out to signed in.
2. A downloaded copy of a teammate's game SHALL keep its team copy state (#46) and SHALL never read "On this device only".
3. WHEN a device-only game matches a cloud team the account can score for, THE app SHALL offer "Add this game to <team>", including for the open game. The confirmation SHALL name who will see the game, and nothing SHALL be added without it.
4. An added game SHALL count for the team only once it is Final and accepted by the Server.

### Requirement 5: WP-4 release gates

Source: #123, #124, #61, #47; D-87.

#### Acceptance Criteria

1. Live pilot check 12 SHALL pass on the WP-4 build, and SHALL fail on a build that still groups seasons by team name.
2. Giovanni SHALL have reviewed the read-only listing of each pilot team's Final cloud games (#124) and decided #61 before WP-4 merges.
3. WP-4 and #69 SHALL ship in the same build (reconciliation section 4).

### Part B. Game page (WP-6)

### Requirement 6: Address and views

**User Story:** As a teammate, I want one page per game, so that I can read any game's box score and play-by-play without touching today's scoring.

Source: #82; D-91 (1); D-61.

#### Acceptance Criteria

1. THE Game_Page SHALL be addressed `#/games/<encoded game ID>/<view>`, where the view is `summary`, `plays` or `file`. A missing or unknown view SHALL open `summary`. Changing the view SHALL replace the address without adding a history entry, so Back leaves the page. [G1, G2]
2. THE Game_Page SHALL show the matchup heading the way Stats does today ("vs Harbour Hawks", "@ Lakeview Lumber"), and a group named "Game page views" with the buttons Summary, Play-by-play and Game file, the current one pressed. [G1]
3. Summary SHALL show the line score and box score. Play-by-play SHALL show the Scorebook's entries read-only, one list item per entry as the Scorebook lists them, in a region named "Play-by-play", with no Undo or scoring controls. Game file SHALL offer "Save game file" (Requirement 15) and the game's CSV exports. [G1, G3, G7, G10]
4. THE Game_Nav tabs SHALL be unchanged, and the in-game Box Score tab SHALL still show the current game. [G1]

### Requirement 7: One Game page from every entry point

Source: #82; D-91 (1); IA-05.

#### Acceptance Criteria

1. Each of these SHALL open the same Game_Page address for the same game:
   - Home Recent scores ("View game")
   - Home In progress ("Follow", for a game this device does not control)
   - the team's Games, Final ("View game") and In progress ("Follow", D-106)
   - Stats → Games
   - the Started card
   - the team's "View Game Summary" [G2]
2. For the same account, role and copy state, each entry SHALL show the same matchup, score, date and actions. [G2]

### Requirement 8: Viewing never writes the Scoring_Slot

Source: D-91 (1); reconciliation section 3.1, principle 3.

#### Acceptance Criteria

1. Opening the Game_Page, changing its view and leaving it SHALL NOT change the Scoring_Slot's game ID, events or stored state, and SHALL install no game in it. [G1, G3, G4]
2. A Viewer SHALL read a teammate's Final play-by-play without a Score view opening. [G3]
3. A property test SHALL show that any sequence of open, view and Back across entry points leaves the Scoring_Slot unchanged. This is written with the design. [G4]

### Requirement 9: Back from the Game page

Source: IA audit section 3.3; D-91.

#### Acceptance Criteria

1. WHEN the Game_Page was opened from a screen in the app, its "← Back" SHALL return to that screen, in the same bottom navigation and view. For example, it returns to Stats → Games with Game_Nav during a game. Browser Back SHALL return to the same screen. [G1]
2. WHEN the Game_Page was opened from a link with no in-app origin, "← Back" SHALL open the team's Games section for a team game, and Stats → Games otherwise. [G11]
3. WHEN the person returns to Score after Back, it SHALL show the same batter, runners, outs and play count. [G1]

### Requirement 10: Actions by role and copy state

Source: D-91 (1); D-25, D-27; domain-rules "Take-over"; `authorization.md`.

The Game_Page reuses today's labels: "Reopen this game", "Take over scoring", "Score this game", "Restore" and "Resume". Its team-wide discard is labelled "Discard for the team".

#### Acceptance Criteria

1. THE Game_Page SHALL take every action and every unavailable reason from the Capability_Mirror. Components SHALL add no permission rule. [G5]
2. A Viewer SHALL get no game action, and each hidden or disabled action SHALL say why. [G3, G5]
3. The game's scorer SHALL get "Discard for the team" (D-25). [G5]
4. A Co-Captain SHALL get Reopen on a Final and "Discard for the team" (D-25, D-27). [G5]
5. A Captain SHALL also get Take over on a live game, per the existing take-over rule, and Restore on a team-discarded game (D-25). [G5, G6, G9]
6. WHEN Scoring_Here for that game, THE Game_Page SHALL offer Resume. [G5]
7. A guest or device-only game SHALL get its device actions (Save game file, Discard from this device). [G7]
8. "Take over scoring" SHALL ask the same confirmation as Score, and "Score this game" SHALL be offered to a Scorer when nobody scores a live team game. Either one SHALL then open the game in Score, so a reopened Final can be corrected and ended again (D-27; found in device acceptance, #82). Reopen SHALL ask the same confirmation as Game info (D-104). [G14]
9. WHEN a team has reopened a Final game and the cloud holds every play this device has, Home, the team's Games and Recent results SHALL list it as in progress only, and the Game_Page badge SHALL read "Reopened", until the game is Final again (D-104). Stats → Games and the season follow D-79 with #68. [G14]

### Requirement 11: Followed live games

Source: D-91 (2); IA-06.

#### Acceptance Criteria

1. WHEN another device scores a team game, THE app SHALL open it on the Game_Page as a followed game, and SHALL never offer Resume for it. [G6]
2. THE followed Game_Page SHALL show the scorer's accepted plays within one sync, and SHALL show Final within one sync of the game ending. [G6]
3. Take over SHALL be offered only to roles that may take over (Requirement 10.5). [G6]

### Requirement 12: Guest and device-only games

Source: D-91 (3); D-87 (2).

#### Acceptance Criteria

1. Signed out, Stats → Games SHALL open the same Game_Page for a device game, reading the device copy, with box score and play-by-play and no cloud prompt. [G7]
2. THE signed-out landing SHALL be unchanged (Game Setup). [G12]

### Requirement 13: A team game that is not on this device

Source: D-91 (4); reconciliation PD-4, option A.

#### Acceptance Criteria

1. WHEN online, THE Game_Page SHALL show a listed team game from the cloud without saving a copy, so a device's choice to remove a download stands. [unit test, with the design]
2. WHEN offline, a downloaded Final SHALL open with box score and play-by-play. A listed game that is not on the device SHALL show its date and opponent and the line "Play-by-play loads when you're online." [G8]
3. "Remove from this device" for a team game SHALL free storage only. The game SHALL stay in the team's Games and, under D-87, in its season. [unit test, with the design]
4. No prompt SHALL appear on any of these paths. [G8]

### Requirement 14: Captain preview of a discarded game

Source: D-91 (5); D-77.

#### Acceptance Criteria

1. A Captain SHALL open a team-discarded game read-only from the team's Discarded games, with box score and play-by-play. [G9]
2. Restore SHALL be its only action. Nothing SHALL be saved on the device, and the library SHALL be unchanged afterward. [G9]

### Requirement 15: One game file

Source: #55 (B-230); D-92.

#### Acceptance Criteria

1. The action SHALL be labelled "Save game file" on every path: the Game_Page's Game file view and Game ⋯. [G10]
2. The file SHALL be named `diamond-ledger-<date>-<opponent>.json`, with the opponent's spaces replaced by hyphens as Stats does today. [G10]
3. Importing the file on a fresh profile SHALL restore the same game ID and plays. The file format SHALL be unchanged. [G10]

### Requirement 16: Links and privacy

Source: D-91; D-76, #90; `authorization.md`.

#### Acceptance Criteria

1. A team member who opens a Game_Page link in a fresh tab SHALL see the page. [G11]
2. An account that cannot read the game SHALL see "This game isn't available to this account." and no field of the game, including its opponent, score and date. [G11]

### Requirement 17: Launch landing

Source: D-93 (supersedes D-47); reconciliation PD-9.

#### Acceptance Criteria

1. A bare-address launch SHALL open Score only when Scoring_Here. [G12]
2. Otherwise a signed-in account SHALL land on Home and a guest on Game Setup. A Final game or a followed copy SHALL never take the launch. [G12]

### Part C. Team screen, Home and return to scoring (WP-7)

### Requirement 18: One team screen for every signed-in path

**User Story:** As a Captain, I want the same team screen however I open my team, so that I always find the same sections and actions.

Source: #70; D-94 (1); IA-07; D-84 principle 2.

#### Acceptance Criteria

1. Signed in, every path SHALL open the Team_Screen for the same team, with the same sections and main action for the same role. On Home and TEAMS, the team's name is a button named "Open <team>". The paths are:
   - Home My teams
   - TEAMS
   - Account
   - League Admin "Open team"
   - in-game Teams
   - a link [S1]
2. THE older team editor SHALL NOT be reachable from any signed-in path, including TEAMS → Create team and in-game Teams. [S1, S4]
3. Guests SHALL keep the current flow. [S1]

### Requirement 19: Hidden Access explained

Source: #70; D-94 (3).

#### Acceptance Criteria

1. WHERE Access is hidden for a Co-Captain, Scorer or Viewer, THE Team_Screen SHALL show "Captains manage members and invitations." [S2]
2. A link to `#/teams/<id>/access` for such a role SHALL open Overview with that line, never a silent fallback. [S2]
3. A Device_Team SHALL have no Access section and no such line. [existing `v096-team-dashboard.spec.ts:268`, extended with the line's absence]

### Requirement 20: Back from the team screen

Source: #70; IA audit section 3.3.

#### Acceptance Criteria

1. "← Back" on the Team_Screen SHALL return to the screen it was opened from: Home, TEAMS or Account. [S3]
2. Opened from a link with no in-app origin, "← Back" SHALL open the TEAMS list (`#/teams`). [S3]
3. Browser Back SHALL keep following history. [S3]

### Requirement 21: In-game Teams opens the game's team

Source: #72; D-94 (2) (changes D-61's Teams tab).

#### Acceptance Criteria

1. During a team game, the Game_Nav Teams tab SHALL show the game's team on the Team_Screen, inside the game shell with Game_Nav. [S4]
2. A Co-Captain SHALL edit the roster there, and Score SHALL then show the same batter and runners. [S4]
3. A game with no saved team SHALL keep today's team list. [S4]

### Requirement 22: Discarded games in the team's Games

Source: #85; D-94 (4); D-25, D-77.

#### Acceptance Criteria

1. THE team's Games section SHALL show a "Discarded games" region only to roles that may restore (Captain). Each item has "View game" (Requirement 14) and "Restore". The region carries the line "Discarded games are kept until a Captain restores them. Nothing is deleted automatically." [S5]
2. A Captain SHALL restore a game there. [S5]
3. Access SHALL no longer list discarded games. Co-Captains, Scorers and Viewers SHALL see no Discarded group. [S5]

### Requirement 23: No duplicate Quick links

Source: #71.

#### Acceptance Criteria

1. THE Team_Screen SHALL have no Quick links panel. [S6]
2. Every action that was on the Team_Screen before SHALL stay reachable for each role. Schedule Game SHALL stay one tap away for Co-Captains and above, through the Capability_Mirror. [S6]

### Requirement 24: Signed-in TEAMS

Source: #70; D-94 (5); IA-14.

#### Acceptance Criteria

1. Signed in, TEAMS SHALL show no "← Back to setup" and no "Restore / open JSON backup". [S7]
2. Stats → Games SHALL offer "Open a game file", which restores a game file as Restore does today. [S7]
3. Account SHALL offer "Export teams (JSON)" and "Import teams (JSON)". [S7]
4. Guest Setup and the guest teams screen SHALL be unchanged. [S7]

### Requirement 25: A Standard User creates a team on this device

Source: #131 (NEW-12); `authorization.md` (Standard User).

#### Acceptance Criteria

1. Signed in without League Admin, TEAMS SHALL offer "New team name" and "Create team" for a team on this device. [S8]
2. The new team SHALL be listed under "On this device only", and SHALL open on the Team_Screen with every Device_Team action and no Access section. [S8]
3. Nothing SHALL be written to the cloud. Creating a cloud team SHALL still need League Admin. [S8]

### Requirement 26: Return to scoring

**User Story:** As a scorer, I want one control that takes me back to the same batter and runners, so that errands never cost me the game.

Source: #72; D-95 (1); IA-08; D-96.

#### Acceptance Criteria

1. WHEN Scoring_Here, every screen without Game_Nav SHALL show one Return_Bar. That includes the app screens, the guest screens (including the guest Home, which also keeps "Resume game") and Account opened during a game. [R1]
2. THE Return_Bar SHALL be a button named "Return to scoring · <team> vs <opponent> · <Top|Bottom> <inning>", placed above the bottom navigation where there is one. [R1]
3. One tap on it SHALL open Score with the same batter, runners, outs, inning and play count, online and offline, with no prompt. [R1]
4. On screens with Game_Nav, the Score tab SHALL be the return control, and no Return_Bar SHALL show. [R2]
5. THE Return_Bar SHALL NOT show for a followed game or a Final [R2], or after a handoff, and it SHALL come back after a claim [browser test, with the design].

### Requirement 27: Home sections

Source: #70; D-95 (2), D-103; IA-06.

#### Acceptance Criteria

1. Signed-in Home SHALL show these sections in order, each a card with a heading and a list of the same name where it lists items: In progress, Scheduled games, Recent scores, My teams, Join a team, Quick game (D-103). [R3, R5]
2. "In progress" SHALL be the only section with Resume, and Resume SHALL appear only beside a game this device controls: the game it scores, a team game it still holds, or a game that exists only on this device (D-103). [R3]
3. A game another device scores SHALL appear in "In progress" with "Follow", which opens its Game_Page. [R3]
4. A scheduled game whose date has passed SHALL show "Not started · <date>", listed after today's and future scheduled games. It SHALL stay startable by a Scorer or above, and SHALL never be removed automatically. [R5]

### Requirement 28: The team's main action

Source: #70; D-95 (3), D-102; IA-06.

#### Acceptance Criteria

1. THE Team_Screen's main action SHALL be the first of these that applies:
   - "Resume Scoring" when Scoring_Here for the team's game
   - "Start Scoring" for the next upcoming scheduled game (Scorer and above), or "Prepare Lineup" when its lineup is empty (Co-Captain and above)
   - "Follow Live Game" when another device scores the team's game, which opens its Game_Page
   - "Schedule Game" (Co-Captain and above)
   - "View Game Summary" for the latest Final, which opens its Game_Page [R4]
2. A same-name device game SHALL never make the main action "Resume Scoring". [R4]
3. The rule SHALL stay a pure function with unit tests (`src/domain/teamActions.ts`). [R4]

### Requirement 29: Account and Home links

Source: #70; D-95 (4); IA-14.

#### Acceptance Criteria

1. Account SHALL offer "Rule profiles", which opens the existing rule profiles screen. [R6]
2. Home SHALL offer "Join a team" with the invitation code field. Account's Join a team SHALL stay. [R6]
3. No other Account change SHALL be made.

### Part D. Across the release

### Requirement 30: Layout and accessibility

Source: D-96; D-56, D-58 (validation priority); `.kiro/steering/design-system.md`.

#### Acceptance Criteria

1. Every new or changed screen and control SHALL reuse existing components and `src/tokens.css` tokens, and SHALL be laid out mobile first and checked at 360x800 and 390x844 at normal text size.
2. Touch targets SHALL be 48px by default and 44px at minimum, with 8px between scoring targets. Nothing SHALL overlap or clip a control. The Return_Bar SHALL never cover content or the bottom navigation.
3. Controls SHALL have accessible names, keyboard operation and a logical focus order that returns predictably.
4. Contrast SHALL meet WCAG 2.1 AA, and colour SHALL never be the only signal.
5. Text at 200% SHALL reflow without page-level sideways scroll.
6. Hover and motion SHALL appear only inside their media queries.
7. The existing accessibility, touch-target and 200% suites SHALL keep passing. The normal-size scoring interface SHALL be unchanged.
8. Each change SHALL update `docs/ux/design-system.md` and have its visual differences approved under `release-process.md`. Baselines SHALL never be self-approved.

### Requirement 31: Behaviour kept, and tests that change only with a decision

Source: reconciliation section 1.8; `agents.md` "Every change".

#### Acceptance Criteria

1. These SHALL pass unchanged:
   - guest launch to Game Setup (`v096-navigation.spec.ts:52`)
   - the signed-in landing (`:67`)
   - App_Nav and browser Back (`:139`)
   - offline Home (`:209`)
   - browser history (`navigation.spec.ts:9`, `:34`, `:75`)
   - Account Back (`v126-wave1-join-navigation.spec.ts:67`)
   - signing in during a game keeps it open and scorable
   - local save first, then upload
2. These SHALL change only with their decision or issue, in the same commit as the code, and SHALL never be weakened:
   - `v096-navigation.spec.ts:81` (D-93)
   - `stats-library.spec.ts:171` (D-91)
   - `setup-layout.spec.ts:153` (D-94 (2))
   - the main-action expectations in `v096-team-dashboard.spec.ts:134` (D-95 (3)), and its Co-Captain "Quick links" assertion (#71)
3. Shared helpers that pass through a moved control change with it and keep every assertion (`tests/browser/README.md`). For example, `makeTeam` and `openTeams` in `cloud-support.ts` tap "← Back to setup" (Requirement 24).

### Requirement 32: Branch, CI and release

Source: D-90; `release-process.md`.

#### Acceptance Criteria

1. The approved spec SHALL be committed directly to `feature/v1.3.x`. Each part SHALL be built on a versioned sub-branch of `feature/v1.3.x`, named with Giovanni first, that carries that part's red-first test files. Its tests SHALL turn green with its code, and no sub-branch SHALL merge with a failing test.
2. CI SHALL be run by hand on each sub-branch before its merge. Release steps SHALL follow `release-process.md`, with the typed approvals.

### Requirement 33: No "plan" on screen

Source: #133; D-97.

#### Acceptance Criteria

1. User-visible text and accessible names SHALL say "scheduled game" and never use the word "plan". Setup's button SHALL read "Edit the scheduled game", and the mismatch message SHALL end "or edit the scheduled game." [W1]
2. New text in this release SHALL follow the same rule. Internal names in code, decisions and audits SHALL be unchanged.

### Part E. Wave 5: schedule lifecycle, conflict authority and participation (WP-9, WP-10, WP-8c)

### Requirement 34: Wave 5 scope, order and release gates

Source: D-109, D-90, D-85, D-83, D-108; NEW-16; `release-process.md`.

#### Acceptance Criteria

1. `v1.3.4` SHALL contain WP-9 and WP-10; `v1.3.5` SHALL contain WP-8c's during-game work; `v1.3.6` SHALL contain WP-8c's Setup work. Each SHALL merge into `feature/v1.3.x` in number order after `v1.3.3` (D-90). [REL1]
2. Tasks that touch the team screen (Games → Started card, Roster) SHALL wait until `v1.3.3` has merged into `feature/v1.3.x`. That merge SHALL be brought in by a merge commit, never by rebase. [REL2]
3. Every server rule SHALL ship in one task with its pgTAP tests, fake gateway, contract cases and `permissions.ts` mirror, with tests first, and SHALL pass `scripts/ops/local-db-test.sh --reset --contract` before review. In Kiro Web, the CI `database` job is that gate (D-108). [REL3]
4. Each sub-release SHALL close with CI through `scripts/ops`, an independent review of at most two rounds, Giovanni's typed visual approval (D-58, D-96), `deploy-dev.sh`, `project-state.md` and issue handoffs. [REL4]
5. New event types SHALL be added to `append_game_events` and SHALL have an older-build refusal test (NEW-16). No task in this amendment starts before the amended spec is approved by merge. [REL5]

### Requirement 35: The schedule limit counts only live, unstarted scheduled games

Source: #147 (NEW-13); D-110 (PD-12 option A).

#### Acceptance Criteria

1. The 200-per-team count in `save_scheduled_game` SHALL include only rows with `status = 'scheduled'` and `deleted_at is null`. The function signature and all other behaviour SHALL stay unchanged. [QUOTA1]
2. 200 started or soft-deleted rows SHALL still allow a new scheduled game. [QUOTA2]
3. 200 live, unstarted rows SHALL refuse a 201st with `QUOTA`. [QUOTA3]
4. Editing an existing scheduled game SHALL remain unaffected by the count. [QUOTA4]
5. The fake gateway SHALL apply the same rule, with pgTAP and contract cases run against the real stack or the Web CI database job. [QUOTA5]
6. Upcoming SHALL get no date cut-off: D-95 (2) already marks past-dated scheduled games "Not started". [QUOTA6]

### Requirement 36: Remove or repoint a started scheduled game through an audited action

Source: #125; D-110; `authorization.md`.

#### Acceptance Criteria

1. The RPC SHALL require Co-Captain or above, the expected scheduled-game row version and a retry-safe mutation ID. A retry of the same mutation SHALL return its original result without a second write. [SCHED1]
2. "Remove" SHALL soft-delete only the started scheduled-game row. The linked game, its plays and every other scheduled game SHALL remain untouched. [SCHED2]
3. "Repoint" SHALL require a target game of the same team that is not discarded and is not the started game of another live scheduled game. The old and new game IDs SHALL be written to `private.audit`. [SCHED3]
4. Scorer, Viewer and non-member calls SHALL be refused. pgTAP SHALL cover role refusals, invalid targets, the audit row and unchanged games and events. [SCHED4]
5. The gateway method, fake gateway rule, contract cases, engine method and `permissions.ts` capability SHALL mirror the Server. Offline, both actions SHALL be unavailable with a plain reason because the audited Server action is required. [SCHED5]
6. For Co-Captains and above, the Started card SHALL offer a ⋯ menu with "Remove from schedule" and "Link to a different game". Remove SHALL confirm "The game and its plays stay in the team's games." Link SHALL list that date's games first. All wording SHALL follow D-97, and `docs/ux/design-system.md` SHALL be updated. [SCHED6]

### Requirement 37: Cloud game events are never purged

Source: #86; D-110; D-94 (4); D-77.

#### Acceptance Criteria

1. No Wave 5 task SHALL add a purge or automatic deletion of cloud games or game events. Append-only event rows and hash chains SHALL remain unchanged. [RET1]
2. Discarded games SHALL stay retained and restorable by a Captain under the team's Games, as D-94 (4) requires. #86 SHALL close with the v1.3.x release rather than introduce a delete path. [RET2]

### Requirement 38: Temporary Keep my game authority and automatic retry

Source: #149 (NEW-15); D-111 (PD-8, temporary), changing D-36 for Scorers.

#### Acceptance Criteria

1. `permissions.ts` SHALL expose a Keep my game capability that is true only for a Captain (role `owner`) or Co-Captain. Cloud.tsx SHALL use it for both the action and the C7 explanation. This is an app rule, not a Server permission boundary. [KEEP1]
2. A Scorer SHALL keep Download my version and Use the cloud game where a usable cloud game exists, and SHALL see: "Only a Captain or Co-Captain can keep this version as a separate game. Your version stays on this device, and you can download it." The C7 discarded-game exception in D-77 remains. [KEEP2]
3. `engine.keepMyGame` SHALL refuse without the capability. For an allowed caller it SHALL discard the original game for the team. A failed discard SHALL write an account-scoped local retry record; each sync SHALL retry and clear it when the original is discarded or the role is lost. [KEEP3]
4. No account SHALL retry another account's record. The "season totals can count both" message SHALL be removed. [KEEP4]
5. Tests SHALL prove a Scorer gets no Keep my game, a Co-Captain does, a failed discard succeeds at the next sync without user action, and retry records are account-scoped. [KEEP5]
6. The deferred alternate design (#150) SHALL add at most one badge and one optional decision, with no approval queues, push notifications, automatic merging or comparison screens. [KEEP6]

### Requirement 39: Every Take over confirmation names the last play the team received

Source: #148 (NEW-14); D-111.

#### Acceptance Criteria

1. Every Take over confirmation SHALL use one shared helper and include: "The scoring device's last play reached the team at <time>. Plays it recorded after that will not be added. They stay on that device, where they can be downloaded." [TAKE1]
2. The time SHALL be the last accepted event's `game_events.received_at`. `games.updated_at` SHALL NOT be used unless it changes only when plays are accepted; authority changes, discard and reopen currently change it too. [TAKE2]
3. When the time is unknown, including offline without the fact, the time sentence SHALL be omitted without inventing a time. [TAKE3]
4. Tests SHALL cover the Score/Scoring elsewhere, Account & sync and Game page confirmation paths, known and unknown times, and an authority change that must not alter the displayed play time. [TAKE4]

### Requirement 40: Charge a past team-only absent auto-out to the player

Source: #50; D-112; D-72; D-57; `domain-rules.md`.

#### Acceptance Criteria

1. The league's auto-out SHALL remain the default with no prompt, and "He's here · bat now" SHALL override it before the out. [AO1]
2. After later plays, the auto-out's Scorebook line SHALL offer one confirmed action, with an optional note, that appends a correction charging that player PA 1, AB 1, H 0. Outs, bases, score, fence counts and every other player's line SHALL remain unchanged. [AO2]
3. The correction SHALL be available only through the scoring holder's scoring path. A Final cloud game SHALL be reopened first, as in D-72. The new event type SHALL be refused by an older build. [AO3]
4. The correction SHALL be undone in order through the existing LIFO `undo`, and the game SHALL remain Final when it was Final. [AO4]
5. For an auto-out with pending credit, the same Scorebook action SHALL resolve the existing pending fields through `statResolve`; it SHALL NOT append a second credit. [AO5]
6. Changing an auto-out to a hit SHALL remain deferred to #151. [AO6]
7. `docs/project/domain-rules.md` SHALL state the credit rule with D-112. [AO7]
8. Tests SHALL include a team-only auto-out followed by 54 plays where only the player's line changes, undo, a pending auto-out resolved through `statResolve`, and an older build refusing the game. [AO8]

### Requirement 41: Add a player during a game or at Setup

Source: #57; D-113, amending D-86 for additions; #56's matching; SK-08, D-70; NEW-16.

#### Acceptance Criteria

1. "Add a player" during a game SHALL accept a roster player not in today's game or a typed name. A typed name SHALL offer a roster match first, ignoring case and then using a first-name match. A roster match SHALL keep that roster player ID. [ADD1]
2. The default insertion spot SHALL be the bottom. Before every slot has had a turn, the scorer MAY instead insert at any position from the due batter through the bottom, so no slot that has batted changes place. With slots 1 to 4 batted and slot 5 due in a 10-slot order, positions before slots 5 through 10, or last, SHALL be offered; a position between slots 2 and 3 SHALL NOT. [ADD2]
3. Once every slot has actually had a turn, only the bottom SHALL be offered, with one line: "This depends on the league rule; the umpire decides." A plate appearance, a skip or an auto-out counts as a turn (D-86). The addition SHALL be recorded, never blocked, and the note SHALL NOT appear before every current slot has had a turn. [ADD3]
4. The added player SHALL NOT be added to the team roster automatically. Roster → Add player SHALL later let a Co-Captain or above add that same player ID as a Call-up (SK-08, D-70). [ADD4]
5. At Setup, before the game starts, a new player SHALL be placeable anywhere, including leadoff. Setup SHALL use the same roster-name matching for typed players. [ADD5]
6. A late arrival already in the order SHALL still move only as D-86 allows: down one spot, or to the bottom. [ADD6]
7. New event types SHALL add a player to the game's bench and insert a batting slot at a position. The game roster, box score, game files and season SHALL include added players, grouped by player ID per D-70. Older builds SHALL refuse games containing the new events. [ADD7]
8. Tests SHALL cover the slot example, after-turnover bottom-only behaviour and note, an unfinished plate appearance, coed category, undo and identical replay. [ADD8]
9. Duplicate-ID merging (#56's alias action) and call-up statistics (#58, D-73) SHALL stay in WP-8b. [ADD9]
10. Manage lineup, Setup and Roster changes SHALL follow the touch-target and accessibility rules and update `docs/ux/design-system.md`. [ADD10]

### Requirement 42: Roll Previous Lineup uses only an earlier same-day game

Source: #127; D-114, a same-day exception to D-99; D-105; D-70; `domain-rules.md`.

#### Acceptance Criteria

1. The source candidates SHALL be Final games on the target game's date only, from the team's record by team ID, whether this device or another device scored them, using the D-105 sync cache plus this device's games. A previous day's game SHALL never be offered. [ROLL1]
2. The default source SHALL be the most recently finished eligible game. For two candidates that both have a scheduled time, the later scheduled time SHALL win. Otherwise the later game-end time SHALL win, with game ID breaking a tie. The end time SHALL come from the accepted log's final active event timestamp. For three or more candidates, scheduled time SHALL be primary only when every candidate has one; otherwise end time SHALL be primary, giving a deterministic order. [ROLL2]
3. The preview SHALL name the source game's opponent and score. With two or more eligible finished games that day, it SHALL offer "Use a different game from today". With no finished game earlier that day, Roll SHALL not be offered and the screen SHALL say why. [ROLL3]
4. The source's final order SHALL carry forward substitutes who finished in a slot and late arrivals and call-ups who batted. Bench players who never played SHALL be dropped. A call-up SHALL keep the same player ID (#56). [ROLL4]
5. Tests SHALL cover a doubleheader with and without times, a tripleheader, a previous-day game never offered, game 1 scored on another device, and an unfinished game 1. [ROLL5]
6. `docs/project/domain-rules.md` SHALL state the same-day source and carry-forward rule with D-114. [ROLL6]

### Requirement 43: Saved lineups keep the batting order only

Source: #77; D-114, replacing D-12 (F3) for saved lineups.

#### Acceptance Criteria

1. Saving a default or named lineup SHALL save its batting order and an empty bench. Existing saved lineups SHALL load without their old bench. [SAVE1]
2. Applying a saved lineup SHALL put roster players who are not in that order under "Not attending today"; they SHALL NOT be added to the bench automatically. Setup SHALL offer "Add to bench" for them. [SAVE2]
3. A scheduled game SHALL keep its prepared bench from the scheduled game, unchanged by this rule. [SAVE3]
4. No server change SHALL be needed: `lineup_presets` keeps its `bench` column, `teams.default_lineup` keeps its JSON shape, and the client saves both benches empty. [SAVE4]
5. Existing D-12 (F3) tests SHALL be updated with this issue and cite D-114, keeping every unrelated assertion. [SAVE5]

## D-84 compliance


| Principle | Acceptance | Design | Verification |
|---|---|---|---|
| Cloud-first, offline resilient | The cloud record is authoritative for team seasons (1.1 to 1.4, 3.1, 3.2). Local saves come first, and scoring never waits: viewing never writes the Scoring_Slot (8.1), and Return to scoring works offline (26.3). The Game_Page works offline for held games (13.2). Guest and device-only games stay local (2.1, 12.1, 25.3) | [Game page](design.md#game-page-requirements-6-to-8-10-to-13-15-16), [Team record and season](design.md#team-record-and-season-wp-4-requirements-1-to-5), [Return to scoring and Home](design.md#return-to-scoring-and-home-requirements-26-to-29) | G1, G4, G7, G8, R1; pilot check 12 (#123); tasks [B4, B5](tasks.md#b-v131-wp-6-game-page-82-55), [C2, C3, C8](tasks.md#c-v132-wp-4-team-season-68-69-121-122-123-124-132), [D7](tasks.md#d-v133-wp-7-team-screen-home-and-return-to-scoring-70-72-85-71-131) |
| One entity, one consistent experience | One Game_Page per game ID from every entry point (7.1, 7.2). One Team_Screen from every signed-in path (18.1, 21.1). One game file (15.1). The same actions for the same role from the Capability_Mirror (10.1). The same season on every device (1.3). Back returns to the origin (9.1, 20.1) | [Routes and Back](design.md#routes-and-back-requirements-6-9-17-20), [Game page](design.md#game-page-requirements-6-to-8-10-to-13-15-16), [Team screen](design.md#team-screen-requirements-18-to-25-14), [Authorization and the capability mirror](design.md#authorization-and-the-capability-mirror) | G2, G5, G10, S1, S4, R4; tasks [B2, B3, B6, B8](tasks.md#b-v131-wp-6-game-page-82-55), [C2](tasks.md#c-v132-wp-4-team-season-68-69-121-122-123-124-132), [D2, D3, D6, D9](tasks.md#d-v133-wp-7-team-screen-home-and-return-to-scoring-70-72-85-71-131) |
| Minimum user intervention | Plain screen words, with no internal terms (33.1). No prompt when viewing or returning (13.4, 26.3). Hidden sections explain themselves (19.1). A removed download stays removed (13.1). Adding a device-only game is the one meaningful decision, confirmed in plain language (4.3) | [Game page](design.md#game-page-requirements-6-to-8-10-to-13-15-16), [Team screen](design.md#team-screen-requirements-18-to-25-14), [Team record and season](design.md#team-record-and-season-wp-4-requirements-1-to-5) | G8, S2, R1, W1; tasks [A2](tasks.md#a-featurev13x-direct-commits), [B4](tasks.md#b-v131-wp-6-game-page-82-55), [C5](tasks.md#c-v132-wp-4-team-season-68-69-121-122-123-124-132), [D5, D7](tasks.md#d-v133-wp-7-team-screen-home-and-return-to-scoring-70-72-85-71-131) |

### Wave 5 amendment (D-109 to D-114)

| Principle | Acceptance | Design | Verification |
|---|---|---|---|
| Cloud-first, offline resilient | The Server owns schedule writes, acceptance and permissions (35.1, 36.1 to 36.5, 38.3). Local scoring still saves first and works offline; schedule lifecycle actions explain why they need the Server (36.5), and a failed discard retries without asking (38.3). Device-only and guest games are unchanged | [Wave 5 design](design.md#wave-5--wp-9-wp-10-wp-8c) | QUOTA1 to QUOTA5, SCHED1 to SCHED5, KEEP2 to KEEP5, TAKE2 to TAKE4; tasks 2 to 5 |
| One entity, one consistent experience | The schedule and Roll source use the team ID and the team's record (36.3, 42.1). Keep my game, Take over and the Started card use the same capabilities and text from every entry point (36.6, 38.1, 39.1). Player IDs stay stable across game, roster and season (41.4, 41.7) | [Wave 5 design](design.md#wave-5--wp-9-wp-10-wp-8c) | SCHED3, SCHED6, KEEP1, TAKE1, ADD1, ADD4, ROLL1, ROLL4; tasks 3 to 6, 8 to 11 |
| Minimum user intervention | A failed discard retries at each sync (38.3). Additions are recorded rather than blocked (41.3), and only meaningful choices ask: remove/repoint confirmation, Keep my game, auto-out credit, spot choice and same-day source choice | [Wave 5 design](design.md#wave-5--wp-9-wp-10-wp-8c) | KEEP3, KEEP4, ADD2, ADD3, AO2, ROLL3; tasks 4, 6 to 12 |

## Verification map: red-first browser tests

"Red today" gives the reason each test fails on `feature/v1.3.x` at `36e238e`. It was confirmed on 2026-12-30 by running only the three new spec files locally (`--project=functional`, about 100 seconds). All 27 tests failed, each at its first new step, with its setup steps passing.

| Test | Requirement | File | Red today because |
|---|---|---|---|
| G1 | 6, 8, 9 | `v13x-game-page.spec.ts` | Stats → Games opens an inline box score, not the Game page; there is no play-by-play outside the Scoring_Slot |
| G2 | 7 | `v13x-game-page.spec.ts` | Home Recent scores and the team's Saved games cannot be tapped (IA-05) |
| G3, G5 | 8, 10 | `v13x-game-page.spec.ts` (one test) | A Viewer's View Game Summary loads the game into the Scoring_Slot |
| G6 | 11 | `v13x-game-page.spec.ts` | Home lists a teammate's live game under Unfinished games with Resume (IA-06) |
| G7 | 12 | `v13x-game-page.spec.ts` | No play-by-play for a guest's past game |
| G8 | 13 | `v13x-game-page.spec.ts` | Offline, Home's Recent scores cannot be tapped and there is no Game page |
| G9 | 14 | `v13x-team-screen.spec.ts` (with #85, WP-7) | Discarded games are only in Access, without a preview |
| G10 | 15 | `v13x-game-page.spec.ts` | Game ⋯ saves "Save game file (JSON)" as `diamond-ledger-v0.5-backup.json` |
| G11 | 16, 9 | `v13x-game-page.spec.ts` | `#/games/...` is not a route |
| G12 (guest, signed in) | 17 | `v13x-game-page.spec.ts` (two tests) | A bare launch opens Score for any game in the slot, including a Final (D-47) |
| S1 | 18 | `v13x-team-screen.spec.ts` | In-game Teams opens the device-wide list and the older editor |
| S2 | 19 | `v13x-team-screen.spec.ts` | A Scorer's Access link shows Overview with no explanation |
| S3 | 20 | `v13x-team-screen.spec.ts` | The Team_Screen has no Back to its origin |
| S4 | 21 | `v13x-team-screen.spec.ts` | In-game Teams shows "Teams & rosters" |
| S5 | 22 | `v13x-team-screen.spec.ts` | Discarded games are listed in Access |
| S6 | 23 | `v13x-team-screen.spec.ts` | The Quick links panel is shown |
| S7 | 24 | `v13x-team-screen.spec.ts` | Signed-in TEAMS shows "← Back to setup" and the restore picker |
| S8 | 25 | `v13x-team-screen.spec.ts` | "League Admins create cloud teams, and your teams on this device still work." and no form |
| R1 (guest, signed in) | 26 | `v13x-return-to-scoring.spec.ts` (two tests) | No Return_Bar |
| R2 | 26 | `v13x-return-to-scoring.spec.ts` | No Return_Bar, so it cannot appear for a held game |
| R3 | 27 | `v13x-return-to-scoring.spec.ts` | Home has "Unfinished games" with Resume for any game |
| R4 | 28 | `v13x-return-to-scoring.spec.ts` | The following device's main action is "Resume Scoring" (the scoring device's guard passes) |
| R5 | 27 | `v13x-return-to-scoring.spec.ts` | Past-dated scheduled games are not marked |
| W1 | 33 | `v13x-wording.spec.ts` | Setup of a scheduled game shows "Edit the plan" |
| R6 | 29 | `v13x-return-to-scoring.spec.ts` | Rule profiles is reachable only from Setup; Join a team only on Account |

G4 (property test), the criteria marked "with the design", and the WP-4 tests are written with `design.md` and `tasks.md`.

## Wave 5 verification map

Tests are written first in the named task. Unit and property tests are local; browser and visual suites run in CI.

| Test IDs | Requirement | Tests and task |
|---|---|---|
| REL1 to REL5 | 34 | Task prerequisites and release gates; `scripts/ops/local-db-test.sh --reset --contract` or the Web CI `database` job |
| QUOTA1 to QUOTA6 | 35 | `supabase/tests/database/15_v134_schedule_lifecycle.test.sql`, fake gateway and `tests/v09/contract.ts`; task 2 |
| SCHED1 to SCHED6 | 36 | The same pgTAP/contract files, `tests/v09/permissions.test.ts`, `properties-permissions.test.ts`, and the Started-card browser cases; tasks 3 and 6 |
| RET1, RET2 | 37 | Migration review and Discarded-games regression cases; tasks 2, 3 and 6 |
| KEEP1 to KEEP6 | 38 | `tests/v09/permissions.test.ts`, `properties-permissions.test.ts`, `sync-engine.test.ts`, and `cloud-conflict.spec.ts`; task 4 |
| TAKE1 to TAKE4 | 39 | Shared confirmation helper unit tests and `cloud-conflict.spec.ts` / Game page browser cases; task 5 |
| AO1 to AO8 | 40 | `tests/v09/b221-lineup-changes.test.ts` or a new auto-out credit test, pgTAP/contract cases, Scorebook browser cases and an older-build replay check; task 7 |
| ADD1 to ADD10 | 41 | Lineup engine tests, pgTAP/contract cases, Manage lineup/Setup/Roster browser cases; tasks 8 to 10 |
| ROLL1 to ROLL6 | 42 | `tests/v09/rolling-lineup.test.ts` and `rolling-lineup.spec.ts`; task 11 |
| SAVE1 to SAVE5 | 43 | Saved-lineup unit and Setup browser cases, including the cloud `save_preset` payload with an empty bench; task 12 |
