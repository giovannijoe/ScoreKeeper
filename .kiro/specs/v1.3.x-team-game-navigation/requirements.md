# Requirements Document: v1.3.x Team and game navigation

**Status: approved by Giovanni 2026-12-30 (D-101). Requirements, design and tasks approved.** Written directly, without Kiro's spec workflow, so the folder has no `.config.kiro` (D-101). See `design.md` and `tasks.md`.

## Introduction

v1.3.x carries reconciliation Waves 4 and 5 (D-83, D-85). It has three parts:

- **WP-4:** a cloud team's games and season come from its cloud record.
- **WP-6:** one read-only Game page per game.
- **WP-7:** one team screen, predictable Back, and a reliable return to scoring.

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

**Deferred, with the decision that defers each:**
- A member list for every role, and invitation history: WP-5b, #44 and #75, which wait for PD-7 (D-94 (3)).
- The team screen for guests: a later spec (D-94 (1)).
- Permanent deletion of discarded games: #86 (D-77, D-94 (4)).
- Removing or repointing a started scheduled game: WP-9, #125 (D-88).
- Lineup carry-forward and in-game additions: WP-8c (#57, #50, #77, #127). Player identity: WP-8b (#58, #56). Conflict authority: WP-10. All later, per D-85.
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

## D-84 compliance


| Principle | Acceptance | Design | Verification |
|---|---|---|---|
| Cloud-first, offline resilient | The cloud record is authoritative for team seasons (1.1 to 1.4, 3.1, 3.2). Local saves come first, and scoring never waits: viewing never writes the Scoring_Slot (8.1), and Return to scoring works offline (26.3). The Game_Page works offline for held games (13.2). Guest and device-only games stay local (2.1, 12.1, 25.3) | [Game page](design.md#game-page-requirements-6-to-8-10-to-13-15-16), [Team record and season](design.md#team-record-and-season-wp-4-requirements-1-to-5), [Return to scoring and Home](design.md#return-to-scoring-and-home-requirements-26-to-29) | G1, G4, G7, G8, R1; pilot check 12 (#123); tasks [B4, B5](tasks.md#b-v131-wp-6-game-page-82-55), [C2, C3, C8](tasks.md#c-v132-wp-4-team-season-68-69-121-122-123-124-132), [D7](tasks.md#d-v133-wp-7-team-screen-home-and-return-to-scoring-70-72-85-71-131) |
| One entity, one consistent experience | One Game_Page per game ID from every entry point (7.1, 7.2). One Team_Screen from every signed-in path (18.1, 21.1). One game file (15.1). The same actions for the same role from the Capability_Mirror (10.1). The same season on every device (1.3). Back returns to the origin (9.1, 20.1) | [Routes and Back](design.md#routes-and-back-requirements-6-9-17-20), [Game page](design.md#game-page-requirements-6-to-8-10-to-13-15-16), [Team screen](design.md#team-screen-requirements-18-to-25-14), [Authorization and the capability mirror](design.md#authorization-and-the-capability-mirror) | G2, G5, G10, S1, S4, R4; tasks [B2, B3, B6, B8](tasks.md#b-v131-wp-6-game-page-82-55), [C2](tasks.md#c-v132-wp-4-team-season-68-69-121-122-123-124-132), [D2, D3, D6, D9](tasks.md#d-v133-wp-7-team-screen-home-and-return-to-scoring-70-72-85-71-131) |
| Minimum user intervention | Plain screen words, with no internal terms (33.1). No prompt when viewing or returning (13.4, 26.3). Hidden sections explain themselves (19.1). A removed download stays removed (13.1). Adding a device-only game is the one meaningful decision, confirmed in plain language (4.3) | [Game page](design.md#game-page-requirements-6-to-8-10-to-13-15-16), [Team screen](design.md#team-screen-requirements-18-to-25-14), [Team record and season](design.md#team-record-and-season-wp-4-requirements-1-to-5) | G8, S2, R1, W1; tasks [A2](tasks.md#a-featurev13x-direct-commits), [B4](tasks.md#b-v131-wp-6-game-page-82-55), [C5](tasks.md#c-v132-wp-4-team-season-68-69-121-122-123-124-132), [D5, D7](tasks.md#d-v133-wp-7-team-screen-home-and-return-to-scoring-70-72-85-71-131) |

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
