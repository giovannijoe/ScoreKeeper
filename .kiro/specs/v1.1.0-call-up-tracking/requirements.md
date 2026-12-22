# Requirements Document

## Introduction

Captains report that a player known to have played as a call-up can still appear in batting leaders while **Exclude Call-ups** is on. One case (Jonathon) was fixed by an operator adding an imported player ID to `team_players.imported_player_ids` in SQL (commit `877465b`). This release replaces that SQL step with automatic matching plus an in-app override, and lets the Scorer record a call-up while setting the lineup.

Giovanni chose the simplest automatic behaviour with a reconcile override (chat, 2026-12-21):

- The game file records who played as a call-up in that game, and that record is never changed afterwards.
- Season statistics never split one person into a call-up line and a regular line. Once a scorebook entry matches a saved roster player, that player's **current** roster status decides the Exclude Call-ups filter for the whole season line. When Oso becomes a Regular, all of his games appear, including the two he played as a call-up.
- The game-time call-up mark decides the filter only for a person who matches no roster player (Salmon).
- Matching runs automatically. The captain does not have to answer a prompt during normal scorekeeping. The player's Stats dialog offers a reconcile override for wrong or missing matches.

This supersedes the appearance-level filter described in the product brief. Decision D-73 records the change, which updates D-70's rule for players without a verified roster ID.

### Scope

| ID | Item | In scope |
|---|---|---|
| B-233 | Call-up tracking across lineups, rosters and imports (new backlog item) | Yes |
| D-73 | Season identity by name match and per-line call-up filter (new decision; updates D-70) | Recorded in this release |
| D-07 | A today-only player promoted to the roster keeps the same ID as a Call-up | Unchanged; reused |
| D-24 | Scorer may make game-only lineup changes at setup | Unchanged; covers the call-up mark |
| D-57, D-70 | Season player rules in `docs/project/domain-rules.md` | Updated by D-73 |
| Deferred | Appearance-level filtering (hide only the games played as a call-up) | Not built (Giovanni, 2026-12-21) |
| Deferred | Fuzzy or phonetic name matching for spelling differences | Not built; the manual "Same player as…" override covers it |
| Deferred | Call-up marks on prepared scheduled-game lineups before Setup | Not built; the mark is set in Setup, which every scheduled start opens |

### The three evaluation cases

| Case | Before | After this release |
|---|---|---|
| Jonathon | Imported games used another ID; fixed by SQL | Same name, no conflicting jersey: matched automatically; filter follows his roster status |
| Oso | Typed into the Outcasts lineup, later added to the roster as a Call-up under a new ID | Matched by name; excluded while a Call-up; fully included once Regular |
| Salmon | Filled in with no roster record and no call-up record | New games: typed-in player starts marked Call-up. Past game: "Add to roster as Call-up" from his Stats dialog |

## Glossary

- **Engine**: the game engine in `src/domain/engine.ts` that validates a game configuration and replays its events.
- **Setup_Screen**: the game setup screen (`src/components/Setup.tsx`) where the lineup and bench are set before a game starts.
- **Stats_Engine**: the season aggregation in `src/domain/library.ts` (`libraryGames`, `seasonPlayer`, `seasonView`, `opponentViews`) and its consumers `seasonBatting` (`src/domain/boxScore.ts`) and `clutchView` (`src/domain/clutch.ts`).
- **Stats_Screen**: the Season view in `src/components/StatsViews.tsx`, including Leaders, the batting table, the Clutch table and the season CSV download.
- **Player_Dialog**: the dialog opened by tapping a season player on the Stats_Screen, which shows batting splits by opponent.
- **Server**: the Supabase database functions, RLS policies and triggers; the only permission authority.
- **Sync_Engine**: the client team synchronisation in `src/sync/operations.ts` and `src/sync/model.ts`, with its gateways (`supabaseGateway.ts`, `fakeGateway.ts`).
- **Team_Store**: the local saved-team storage reached through `src/storage/persistence.ts`.
- **Saved_Team**: a cloud team or Device_Team whose roster is stored in the Team_Store.
- **Device_Team**: a Saved_Team that lives only on this device and has no Access section.
- **Roster_Player**: a current (not removed) player on a Saved_Team's roster.
- **Roster_Status**: a Roster_Player's status: Regular, Call-up or Inactive.
- **Lineup_Card**: the player list fixed in a game's configuration at start (`GameConfig.roster`), covering the batting order and the bench.
- **Scorebook_Entry**: one player on one game's Lineup_Card, identified by its scorebook player ID.
- **Today_Only_Player**: a Lineup_Card player typed in at Setup whose ID is not a Roster_Player ID.
- **Call_Up_Mark**: the optional `callUp: true` value on a Lineup_Card player, meaning the player played that game as a call-up.
- **Verified_Team_Game**: a library game whose Saved_Team is known (cloud binding or device team ID), so its entries can be matched to that team's roster.
- **Confirmed_Link**: a scorebook player ID stored in a Roster_Player's linked IDs (`importedPlayerIds`, column `imported_player_ids`), meaning a captain confirmed it is that player.
- **Distinct_ID**: a scorebook player ID stored in a Roster_Player's distinct IDs (`distinctPlayerIds`, column `distinct_player_ids`), meaning a captain confirmed it is a different person.
- **Normalized_Name**: a name trimmed, with inner whitespace collapsed to one space and compared case-insensitively.
- **Name_Match**: the automatic resolution of a Scorebook_Entry to a Roster_Player by Normalized_Name under the conditions in Requirement 3.
- **Resolved_Entry**: a Scorebook_Entry in a Verified_Team_Game that resolves to a Roster_Player by ID, Confirmed_Link or Name_Match.
- **Unmatched_Entry**: a Scorebook_Entry that is not a Resolved_Entry.
- **Season_Player**: one line of season statistics, keyed by the Roster_Player for Resolved_Entries and by Normalized_Name plus jersey number for Unmatched_Entries.
- **Appearance**: a Scorebook_Entry in an included game with a plate appearance, a run, pending credit or a courtesy run. A bench listing alone is not an Appearance.
- **Edit_Roster capability**: `teamCapabilities(...).editRoster` in `src/sync/permissions.ts`, true for Co-Captain and above on a cloud team and for everyone on a Device_Team.

## Requirements

### Requirement 1: Record a call-up while setting the lineup

**User Story:** As a Scorer, I want to mark someone as a call-up while I set the lineup, so that a fill-in is recorded even if they never join the saved roster. (B-233, D-24)

#### Acceptance Criteria

1. WHEN a Today_Only_Player is added to the batting order or bench of a game for a Saved_Team, THE Setup_Screen SHALL mark that player as a call-up.
2. WHERE the game has no Saved_Team, THE Setup_Screen SHALL leave a newly added Today_Only_Player unmarked.
3. WHEN the scorer chooses "Mark as regular" in a marked Today_Only_Player's row menu, THE Setup_Screen SHALL remove the call-up mark from that player.
4. WHEN the scorer chooses "Mark as call-up" in an unmarked Today_Only_Player's row menu, THE Setup_Screen SHALL mark that player as a call-up.
5. THE Setup_Screen SHALL give each "Mark as call-up" and "Mark as regular" menu item an accessible name that includes the player's name.
6. WHILE a Lineup_Card row is marked as a call-up, THE Setup_Screen SHALL show the existing Call-up badge on that row with the accessible name "<name> is a call-up".
7. WHEN a game starts with a Roster_Player whose Roster_Status is Call-up on its Lineup_Card, THE Setup_Screen SHALL write a Call_Up_Mark for that player.
8. WHEN a game starts with a marked Today_Only_Player on its Lineup_Card, THE Setup_Screen SHALL write a Call_Up_Mark for that player.
9. WHEN a game starts, THE Setup_Screen SHALL write no Call_Up_Mark for a Lineup_Card player who is neither a Call-up Roster_Player nor a marked Today_Only_Player.
10. WHEN a marked Today_Only_Player is added to the roster with the existing "Add to roster" action, THE Setup_Screen SHALL add that player with the same ID and the Call-up Roster_Status (D-07).

### Requirement 2: Game file format

**User Story:** As a captain, I want the game file to keep who played as a call-up, so that the record stays true however the roster changes later. (B-233, invariant 3)

#### Acceptance Criteria

1. THE Engine SHALL accept a Lineup_Card player whose Call_Up_Mark is absent or `true`.
2. IF a Lineup_Card player has a `callUp` value other than `true`, THEN THE Engine SHALL reject the game configuration with a validation error.
3. THE Engine SHALL replay every game saved without a Call_Up_Mark with the same state and the same chain hashes as before this release.
4. WHEN a game with a Call_Up_Mark is exported and imported, THE Engine SHALL replay it with the same Call_Up_Mark values and the same configuration hash.
5. WHEN a game with a Call_Up_Mark is uploaded to and downloaded from the Server, THE Sync_Engine SHALL keep the Call_Up_Mark values and the configuration hash unchanged.
6. THE Stats_Engine SHALL read the Call_Up_Mark without modifying the game configuration, its events or its stored copy.

### Requirement 3: Match scorebook entries to roster players

**User Story:** As a captain, I want earlier appearances to join a player's roster record automatically when the match is reliable, so that I never need player IDs or SQL. (B-233, D-70, D-73)

#### Acceptance Criteria

1. WHEN a Scorebook_Entry in a Verified_Team_Game has the same ID as a Roster_Player of that team, THE Stats_Engine SHALL resolve the entry to that Roster_Player.
2. WHEN a Scorebook_Entry in a Verified_Team_Game is not an ID match and its ID is a Confirmed_Link of exactly one Roster_Player of that team, THE Stats_Engine SHALL resolve the entry to that Roster_Player.
3. IF a Scorebook_Entry's ID is a Confirmed_Link of more than one Roster_Player of the team, THEN THE Stats_Engine SHALL leave the entry unresolved by Confirmed_Link.
4. WHEN a Scorebook_Entry in a Verified_Team_Game is not resolved by ID or Confirmed_Link and exactly one Roster_Player of that team has the same Normalized_Name, THE Stats_Engine SHALL resolve the entry to that Roster_Player by Name_Match, subject to criteria 5 to 8.
5. IF the Scorebook_Entry and the Roster_Player both have a non-blank jersey number and the numbers differ, THEN THE Stats_Engine SHALL not resolve the entry by Name_Match.
6. IF the Scorebook_Entry's ID is a Distinct_ID of the Roster_Player, THEN THE Stats_Engine SHALL not resolve the entry to that Roster_Player by Name_Match.
7. IF the same game's Lineup_Card also lists that Roster_Player's own ID or one of its Confirmed_Links, THEN THE Stats_Engine SHALL not resolve the entry to that Roster_Player by Name_Match.
8. IF the same game's Lineup_Card lists another unresolved entry with the same Normalized_Name, THEN THE Stats_Engine SHALL resolve neither entry by Name_Match.
9. IF a Scorebook_Entry is not a Resolved_Entry, THEN THE Stats_Engine SHALL group it by Normalized_Name and jersey number, as before this release.
10. THE Stats_Engine SHALL show a Resolved_Entry's statistics under the Roster_Player's current name and jersey number.
11. THE Stats_Engine SHALL count at most one game played per Season_Player per game.
12. THE Stats_Engine SHALL count a game played only for an Appearance with a plate appearance, a run or pending credit, as before this release.
13. THE Stats_Engine SHALL credit every Appearance with the original scorebook credit recorded for its Scorebook_Entry.

### Requirement 4: Exclude Call-ups follows the season player

**User Story:** As a captain, I want Exclude Call-ups to hide exactly the people who are call-ups, so that leaders, the batting table and splits agree and one person is never split into two lines. (B-233, D-73)

#### Acceptance Criteria

1. WHEN a Season_Player is keyed by a Roster_Player, THE Stats_Engine SHALL classify the Season_Player as a call-up if and only if that Roster_Player's current Roster_Status is Call-up.
2. WHEN a Season_Player is keyed by Normalized_Name and jersey number, THE Stats_Engine SHALL classify the Season_Player as a call-up if and only if at least one of its Appearances carries a Call_Up_Mark.
3. WHILE Exclude Call-ups is on, THE Stats_Screen SHALL omit every call-up Season_Player from Leaders, the batting table, the Clutch table and the season CSV.
4. WHILE Exclude Call-ups is on, THE Stats_Screen SHALL include every Appearance of a non-call-up Season_Player, including Appearances that carry a Call_Up_Mark.
5. WHILE All players is selected, THE Stats_Screen SHALL include every Season_Player with all of their Appearances.
6. THE Stats_Engine SHALL produce exactly one Season_Player per Roster_Player in a season.
7. THE Player_Dialog SHALL compute a Season_Player's batting splits by opponent with the same resolution as the season line, so the opponent splits sum to the season line's counting statistics.
8. THE Stats_Engine SHALL keep the season team totals and record independent of the Exclude Call-ups filter, as before this release.

### Requirement 5: Reconcile a matched player

**User Story:** As a captain, I want to see which games were matched to a roster player and undo a wrong match, so that two different people are never silently combined. (B-233)

#### Acceptance Criteria

1. WHEN a Season_Player keyed by a Roster_Player is opened, THE Player_Dialog SHALL list each game in which an entry resolved to that Roster_Player by Confirmed_Link or Name_Match, with the game date, the opponent and the scorebook name and number.
2. THE Player_Dialog SHALL label each listed game as "Matched by name" or "Confirmed".
3. WHERE the viewer has the Edit_Roster capability, THE Player_Dialog SHALL offer "No, different player" for each listed game.
4. WHEN the viewer chooses "No, different player" for a listed game, THE Team_Store SHALL add that entry's ID to the Roster_Player's Distinct_IDs and remove it from the Roster_Player's Confirmed_Links.
5. WHEN the viewer chooses "No, different player", THE Stats_Screen SHALL recompute the season so the entry appears as an Unmatched_Entry without reloading the screen.

### Requirement 6: Reconcile an unmatched player

**User Story:** As a captain, I want to connect or classify someone who matches no roster player, so that Salmon and misspelled entries end up where they belong. (B-233, D-07)

#### Acceptance Criteria

1. WHEN a Season_Player keyed by Normalized_Name and jersey number is opened in a season of Verified_Team_Games, THE Player_Dialog SHALL state that the player is not on the team's roster.
2. WHERE the viewer has the Edit_Roster capability, WHEN a Roster_Player has the same Normalized_Name as the unmatched Season_Player and does not hold all of its scorebook IDs as Distinct_IDs, THE Player_Dialog SHALL ask "Is this the <roster name> on the roster?" with the choices "Yes, same player" and "No, different player".
3. WHEN the viewer chooses "Yes, same player", THE Team_Store SHALL add every scorebook ID of that Season_Player's Appearances to the Roster_Player's Confirmed_Links and remove those IDs from its Distinct_IDs.
4. WHEN the viewer chooses "No, different player", THE Team_Store SHALL add every scorebook ID of that Season_Player's Appearances to the Roster_Player's Distinct_IDs.
5. WHERE the viewer has the Edit_Roster capability, THE Player_Dialog SHALL offer "Same player as…" with a choice of every Roster_Player of the team.
6. WHEN the viewer confirms a Roster_Player in "Same player as…", THE Team_Store SHALL add every scorebook ID of that Season_Player's Appearances to the chosen Roster_Player's Confirmed_Links and remove those IDs from its Distinct_IDs.
7. WHERE the viewer has the Edit_Roster capability, THE Player_Dialog SHALL offer "Add to roster as Call-up".
8. WHEN the viewer chooses "Add to roster as Call-up", THE Team_Store SHALL add a Roster_Player with the Season_Player's most recent scorebook ID, name and jersey number and the Call-up Roster_Status.
9. IF adding the Roster_Player would exceed the roster limit, THEN THE Player_Dialog SHALL show the existing roster-limit message and leave the roster unchanged.
10. WHERE the viewer lacks the Edit_Roster capability, THE Player_Dialog SHALL show the match information without any reconcile action.

### Requirement 7: Save and synchronise reconcile answers

**User Story:** As a captain, I want my answers to work offline and reach every device, so that the filter agrees everywhere. (B-233, invariants 1, 2 and 7)

#### Acceptance Criteria

1. WHEN a reconcile answer is given, THE Team_Store SHALL save it locally before any cloud write.
2. WHEN a reconcile answer is saved for a cloud team, THE Stats_Screen SHALL show whether it is saved on this device or saved to the cloud.
3. WHEN a cloud team's Confirmed_Links or Distinct_IDs differ from the last synced values, THE Sync_Engine SHALL send them to the Server with the player's expected row version.
4. WHEN a member with the Co-Captain role or higher saves a player's Confirmed_Links and Distinct_IDs with the current row version, THE Server SHALL store both lists and increment the player's row version.
5. IF a member below Co-Captain or a non-member saves a player's Confirmed_Links or Distinct_IDs, THEN THE Server SHALL refuse the write and leave the row unchanged.
6. IF the expected row version is not the current one, THEN THE Server SHALL refuse the write as a conflict and leave the row unchanged.
7. IF a list contains a blank ID, an ID longer than 100 characters, a duplicate, the player's own ID, or more than 200 IDs, THEN THE Server SHALL refuse the write and leave the row unchanged.
8. IF an ID appears in both lists of the same player, THEN THE Server SHALL refuse the write and leave the row unchanged.
9. WHEN an existing roster write that does not carry the lists saves a player, THE Server SHALL keep that player's Confirmed_Links and Distinct_IDs unchanged.
10. WHEN the Sync_Engine reads a cloud team, THE Sync_Engine SHALL load both lists into the Team_Store.
11. WHERE the team is a Device_Team, THE Team_Store SHALL save reconcile answers on this device only.
12. WHEN a team backup file is exported and imported, THE Team_Store SHALL keep both lists unchanged.
13. THE fake cloud SHALL apply the same permission, conflict and validation rules as the Server, proven by shared contract cases.

### Requirement 8: The three evaluation cases

**User Story:** As a captain, I want the filter to be right for Jonathon, Oso and Salmon without SQL or IDs, so that I can trust it. (B-233)

#### Acceptance Criteria

1. WHEN Jonathon is a Call-up Roster_Player and imported Verified_Team_Games list a "Jonathon" entry with another ID and no conflicting jersey number, THE Stats_Screen SHALL omit all of those Appearances while Exclude Call-ups is on.
2. WHEN Oso is typed into the lineup against Outcasts and is later added to the roster as a Call-up under a new ID, THE Stats_Engine SHALL show one Season_Player for Oso that is a call-up.
3. WHEN Oso's Roster_Status later changes to Regular, THE Stats_Screen SHALL include all of Oso's Appearances, including the Outcasts game, while Exclude Call-ups is on.
4. WHEN Salmon appears in a past game with no roster record and no Call_Up_Mark, THE Stats_Screen SHALL include Salmon while Exclude Call-ups is on.
5. WHEN a captain chooses "Add to roster as Call-up" for Salmon, THE Stats_Screen SHALL omit Salmon while Exclude Call-ups is on.
6. WHEN Salmon is typed into a new game for a Saved_Team and the game is scored, THE Stats_Screen SHALL omit Salmon while Exclude Call-ups is on, with no roster record for Salmon.
7. IF two different people named Chris play with different non-blank jersey numbers, THEN THE Stats_Engine SHALL keep them as separate Season_Players.
