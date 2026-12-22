# Design Document

## Overview

This release makes the Exclude Call-ups filter trustworthy without SQL or player IDs. It has three parts:

1. **Game-time mark.** Setup writes an optional `callUp: true` on each Lineup_Card player who plays as a call-up. A typed-in player in a Saved_Team game starts marked; the row menu can switch it. Started games are never edited.
2. **Automatic identity.** Season statistics resolve every scorebook entry in a Verified_Team_Game to a Roster_Player by ID, then by Confirmed_Link, then by a guarded Name_Match. Nothing is written when a match is made; it is recomputed on every view.
3. **Reconcile override.** The Season Player_Dialog shows how a player was matched. A Co-Captain or higher can answer "Yes, same player" or "No, different player", choose "Same player as…", or "Add to roster as Call-up". Answers are stored on the roster player as two ID lists and synchronised through a new additive RPC.

The filter is per Season_Player (D-73): a roster-keyed line follows the player's current Roster_Status; an unmatched line is a call-up when any of its Appearances carries the mark.

### Key decisions

| Decision | Choice | Reason |
|---|---|---|
| Where the game-time mark lives | `Player.callUp?: true` in `GameConfig.roster` | The Scorer already writes the config at Setup (D-24); it works offline and travels with uploads, imports and exports. Old games are unchanged (Giovanni approved, 2026-12-21) |
| Filter semantics | Per Season_Player, current roster status first | No person is split into two lines (Giovanni, 2026-12-21). Supersedes the brief's per-appearance filter |
| Automatic matching | ID, Confirmed_Link, then Name_Match with four guards, derived at read time | No prompts during scorekeeping; nothing to sync for automatic matches; a corrected rule fixes every old game |
| Override storage | `importedPlayerIds` (existing, "linked") and new `distinctPlayerIds` on the roster player | Reuses the `877465b` column and resolution; overrides belong to the team, not the game |
| Who reconciles | Edit_Roster capability (Co-Captain and above; anyone on a Device_Team) | Same level as other roster edits; the Server enforces it |
| Cloud write path | New RPC `save_player_links`, separate sync record `links:<player_id>` | Additive; `save_players` is not replaced, so v1.0 devices are unaffected |
| Release | `v1.1.0-call-up-tracking` on `feature/v1.1.0` from `origin/main` after v1.0.0 merges | Keeps the v1.0.0 merge under test closed (Giovanni accepted) |

## Architecture

```mermaid
flowchart LR
  Setup[Setup_Screen] -->|markCallUps| Config[GameConfig.roster callUp]
  Config --> Library[(Game library)]
  Teams[(Team_Store: roster, linked IDs, distinct IDs)] --> Resolve[identity.resolveGame]
  Library --> LG[libraryGames]
  Resolve --> LG
  LG --> SV[seasonView / seasonPlayer]
  SV --> Leaders & Batting[seasonBatting] & Clutch[clutchView] & CSV[seasonCsv] & Splits[opponentViews]
  Dialog[Player_Dialog] -->|applyAnswer| Teams
  Teams -->|links:player_id differs| Sync[Sync_Engine]
  Sync -->|save_player_links| Server[(Server: team_players)]
  Server -->|teamFromCloud| Teams
```

The data flow keeps the existing boundaries: resolution and classification live in `src/domain/`, local writes go through `src/storage/persistence.ts`, and cloud writes go through `src/sync/`. Screens call domain helpers and the capability mirror; they hold no matching or permission rule.

## Components and Interfaces

### `src/domain/types.ts` and `src/domain/engine.ts`

- `Player` gains `callUp?: true`.
- `validateConfig` asserts `player.callUp === undefined || player.callUp === true` with the message "Call-up mark must be true or absent." No other change; `src/frozen/` is untouched because schema 4 and `diamond-v4` stay the same and the field is optional.
- `canonicalJson` already hashes the config as stored, so a marked config has a stable hash and an unmarked config keeps its old hash.

### `src/domain/lineup.ts` (Setup helpers)

- `defaultCallUp(hasSavedTeam: boolean): boolean` returns `hasSavedTeam`, used when a Today_Only_Player row is created.
- `markCallUps(players: readonly Player[], team?: Pick<Team, 'players'>): Player[]` returns the Lineup_Card: a Roster_Player gets `callUp: true` exactly when its Roster_Status is Call-up (its own toggle is ignored); a Today_Only_Player keeps `callUp: true` only if marked; every other player has no `callUp` key.

### `src/components/Setup.tsx`

- Today_Only_Player rows carry `callUp` in Setup state; a new row starts with `defaultCallUp(!!team)`.
- `callUp(p)` (the badge helper) shows the existing badge when the Roster_Player is a Call-up or the Today_Only_Player is marked.
- The `Roster` row ⋮ menu gains one item for Today_Only_Players: "Mark as call-up" or "Mark as regular", accessible name "Mark <name> as call-up" / "Mark <name> as regular". Roster_Player rows get no item; their status is changed on the roster.
- The game start path passes the lineup and bench through `markCallUps` before the config is built.
- `addToRoster` keeps its D-07 behaviour.

### `src/domain/identity.ts` (new, pure)

```ts
export type MatchKind = 'id' | 'link' | 'name';
export interface Resolution { player: RosterPlayer; via: MatchKind }
export const normName: (s: string) => string;
/** Resolves one game's Lineup_Card against a team's current roster (Requirement 3). */
export function resolveGame(roster: readonly RosterPlayer[], card: readonly Player[]): Map<string, Resolution>;
/** Roster players that share the unmatched line's name and have not been answered "different" for all its IDs (6.2). */
export function candidates(roster: readonly RosterPlayer[], name: string, entryIds: readonly string[]): RosterPlayer[];
/** Applies one reconcile answer to one roster player (5.4, 6.3, 6.4, 6.6). */
export function applyAnswer(player: RosterPlayer, entryIds: readonly string[], answer: 'same' | 'different'): RosterPlayer;
```

`resolveGame` steps for one game:

1. ID match: entry ID equals a Roster_Player ID.
2. Link match: the ID is in exactly one Roster_Player's `importedPlayerIds` and no Roster_Player has that ID. More than one claim leaves the entry for step 3 to skip (a conflicted ID is never name-matched either).
3. Name_Match for the remaining entries: group them by `normName`. A group of more than one entry is skipped (3.8). For a single entry, take the Roster_Players with that name; resolve only if there is exactly one, it was not already resolved in this game by steps 1 or 2 (3.7), the entry ID is not in its `distinctPlayerIds` (3.6), and the jersey numbers are not both non-blank and different (3.5).

`applyAnswer` keeps the two lists disjoint, never adds the player's own ID, removes duplicates and keeps the existing order with new IDs appended. `'same'` adds to `importedPlayerIds` and removes from `distinctPlayerIds`; `'different'` does the reverse.

### `src/domain/library.ts`

- `LibraryGame.roster` becomes `{ teamId: string; players: ReadonlyMap<string, RosterPlayer>; via: ReadonlyMap<string, MatchKind>; team: readonly RosterPlayer[] }`, where `players` and `via` are keyed by this game's entry IDs and come from `resolveGame`. `rosterForStats` and its alias map are replaced by `resolveGame`; the `877465b` conflict rule is kept as step 2.
- `seasonPlayer(game, player)` returns `{ key, name, number, callUp, rosterPlayerId? }`. For a resolved entry, `callUp` is the current Roster_Status; for an unmatched entry, `callUp` is `player.callUp === true`.
- `seasonView` keeps its loop. A line is a call-up when any of its Appearances reports `callUp` (for roster-keyed lines every Appearance reports the same current status, so this equals 4.1). The games-played dedupe (`played` set) applies to every resolved entry, not only ID matches (3.11). `SeasonLine` gains `teamId?` and `rosterPlayerId?`.
- New `lineEntries(view, key): { gameId, date, opponent, entryId, name, number, via?: MatchKind }[]` lists a line's Appearances for the Player_Dialog.
- `opponentViews`, `seasonCsv`, `seasonBatting` and `clutchView` need no rule change: they already key through `seasonPlayer` and `view.players`.

### `src/domain/teams.ts`

- `RosterPlayer` gains `distinctPlayerIds?: string[]`. `readPlayer` and `cleanTeam` read and keep it with the same filtering as `importedPlayerIds` (string, non-blank, at most 100 characters). Team backup export and import then round-trip both lists.

### `src/components/StatsViews.tsx` (Player_Dialog)

A "Roster match" section above "Batting splits by opponent":

| Line | Content | Actions (Edit_Roster only) |
|---|---|---|
| Roster-keyed | Each `lineEntries` row with `via` `link` or `name`: date, opponent, scorebook name and number, "Matched by name" or "Confirmed" | "No, different player" per row |
| Unmatched, Verified_Team season | "<name> is not on the <team> roster." For each `candidates` result: "Is this the <roster name #n> on the roster?" | "Yes, same player", "No, different player"; "Same player as…" (select of Roster_Players plus Confirm); "Add to roster as Call-up" |
| Unmatched, no Verified_Team | No section | None |

The dialog receives `canReconcile(teamId)` (from `teamCapabilities(...).editRoster` in `App.tsx`) and `onReconcile(teamId, nextTeam)`, which saves through the existing team save path (`writeScopedTeam`, then the sync push). After saving it shows the existing calm status wording for local versus cloud save (`src/sync/calmStatus.ts`). "Add to roster as Call-up" reuses the Setup roster-limit message (`MAX_PLAYERS`). Recomputation is automatic because `teams` feeds `libraryGames`.

### `src/sync/` (model, operations, gateways)

- `CloudPlayer` gains `distinct_player_ids?: string[]`. `teamFromCloud` maps both lists and records `links:<player_id>` with `contentHash({ linked, distinct })` in the synced records.
- `planTeamPush` adds `links` writes for players whose current links hash differs from the synced one. Pushes run after player writes (the new player row must exist) and before the team row write.
- Gateway method `savePlayerLinks(teamId, playerId, expectedRowVersion, linked, distinct, mutationId)` returns `{ ok: true; row_version } | { ok: false; code }`. `CONFLICT` uses the existing conflict-copy path; `NOT_AUTHORIZED` and `INVALID` use the existing refusal path.
- `fakeGateway.ts` implements the same role, row-version and validation rules; `save_players` in the fake already preserves `imported_player_ids` and will preserve `distinct_player_ids` too.

### Server: migration `supabase/migrations/2026122x000100_v110_player_links.sql`

Additive only; no existing function, policy or trigger is replaced.

- `alter table public.team_players add column distinct_player_ids text[] not null default '{}'` with the same shape checks as `imported_player_ids`.
- `create function public.save_player_links(p_team_id text, p_player_id text, p_expected_row_version bigint, p_linked text[], p_distinct text[], p_mutation_id uuid default null) returns jsonb`, `security definer`, `set search_path = ''`:
  1. `private.require_role(p_team_id, 'co_captain')`.
  2. `private.mutation_result(v_uid, p_mutation_id, 'save_player_links')` for idempotent retries.
  3. `perform 1 from public.teams where id = p_team_id for update` (same first lock as `save_players`).
  4. Validate each list: no null or blank, at most 100 characters, no duplicates, not `p_player_id`, at most 200 entries; the lists are disjoint. Failure raises `INVALID` (`22023`).
  5. `update public.team_players set imported_player_ids = p_linked, distinct_player_ids = p_distinct, row_version = row_version + 1, updated_at = now(), updated_by = v_uid where team_id = p_team_id and player_id = p_player_id and removed_at is null and row_version = p_expected_row_version`. No row: `CONFLICT` if the player exists, else `NOT_FOUND`.
  6. `private.remember_mutation(...)` with the new row version.
- `revoke all ... from public, anon; grant execute ... to authenticated`. `node scripts/check-db-conventions.mjs` must pass.

Lock table (one global order for v1.1.0: `teams` row, then `team_players` rows):

| Path | Locks in order |
|---|---|
| `save_players` (unchanged) | `teams` row FOR UPDATE, then `team_players` upserts |
| `save_player_links` (new) | `teams` row FOR UPDATE, then one `team_players` row update |
| `update_team` (unchanged) | `teams` row |
| `delete_team` (unchanged) | `teams` row delete, cascading `team_players` |
| `auth.users` deletion | No foreign key to `team_players` (`updated_by` is a plain uuid); no new path |

Rollback: none needed for data. Rolling the app back leaves the column and function unused; v1.0 clients ignore `distinct_player_ids` and still read `imported_player_ids` (Confirmed_Links keep working on them). No `supabase/rollback/` script is added, so no rollback proof applies.

Independent review: one review agent after `scripts/ops/local-db-test.sh --reset --contract` passes, with the severity rule from `cost-discipline.md`, at most two rounds.

## Data Models

| Model | Field | Change |
|---|---|---|
| `GameConfig.roster[]` (`Player`) | `callUp?: true` | New optional field. Persisted game format change, approved by Giovanni (2026-12-21) |
| `RosterPlayer` | `importedPlayerIds?: string[]` | Existing; now written in the app as Confirmed_Links |
| `RosterPlayer` | `distinctPlayerIds?: string[]` | New optional field |
| `public.team_players` | `distinct_player_ids text[] not null default '{}'` | New column |
| Sync records | `links:<player_id>` | New record key holding the links hash and row version |
| `LibraryGame.roster` | `players`, `via`, `team` | In-memory only; never persisted |
| `SeasonLine` | `teamId?`, `rosterPlayerId?` | In-memory only |

No statistic is stored. Game snapshots, events and hashes are never rewritten.

## Error Handling

| Situation | Behaviour |
|---|---|
| Config with `callUp` not `true` (edited file, bad import) | Engine rejects it with a validation error; import shows the existing unreadable-game count |
| Reconcile while offline | Saved locally; status shows "saved on this device"; pushed later |
| `save_player_links` CONFLICT (stale row version) | Existing conflict copy and Conflict notice; local answer kept for the user to reapply |
| `NOT_AUTHORIZED` (role lowered meanwhile) | Existing refusal notice; the local copy is restored from the cloud on the next pull |
| `INVALID` (over 200 IDs, overlap) | Refusal notice; `applyAnswer` prevents overlap and own-ID cases, so this is defensive |
| Roster full on "Add to roster as Call-up" | Existing roster-limit message; roster unchanged |
| Removed roster player | Not a Roster_Player, so its entries are unmatched and keep name-and-number grouping |
| Two roster players named the same | No Name_Match; the unmatched line asks one question per candidate |

## Testing Strategy

- **Unit and property tests** (`node --test`, `fast-check` 4.11, at least 100 runs each): new `tests/v09/identity.test.ts` and `tests/v09/identity-properties.test.ts`; extensions to `tests/v08/library.test.ts`, `tests/v09/clutch-view.test.ts`, `tests/v09/model.test.ts`, `tests/v09/sync-operations.test.ts`, `tests/v09/team-type-roster-status.test.ts` and `tests/v09/v094-setup-lineup.test.ts`.
- **Scenario examples**: `tests/v09/call-up-cases.test.ts` builds Jonathon, Oso, Salmon and two Chrises (Requirement 8) from fixture games and asserts the filtered leaders, batting rows and splits.
- **Hash regression**: existing `tests/v09/hash-vectors.json` and `tests/v09/canonical.test.ts` stay unchanged and green (2.3).
- **Server on the real stack**: `supabase/tests/database/13_v110_player_links.test.sql` (pgTAP: each role, conflict, every invalid list, overlap, preservation by `save_players`, grants), and new cases in `tests/v09/contract.ts` run against both FakeCloud (`contract-fake.test.ts`) and Supabase by `local-db-test.sh --contract`. Property tests on the fake prove the fake only; pgTAP and the real-stack contract prove the Server.
- **Browser** (CI only): Setup call-up toggle and badge; Player_Dialog reconcile actions for Co-Captain, Scorer and Device_Team; filter result after "Add to roster as Call-up".
- **Visual baselines** (CI, approval needed): expected differences at 360x800 and 390x844, normal text, in Setup with a typed-in player in a Saved_Team game (new Call-up badge) and the Season Player_Dialog (new "Roster match" section). Existing 200% checks for these screens must still pass; no new 200% coverage (D-58). No other screen should change.
- **Docs**: `docs/ux/design-system.md` (Setup lineup rows, Stats player dialog), `docs/project/domain-rules.md` (Season player row; Exclude Call-ups), `docs/cloud/database.md` (replace the operator SQL section with the in-app reconcile and the new RPC).

## Correctness Properties

### Property 1: Lineup card marks

For all rosters, lineups, benches and toggle states, `markCallUps` gives `callUp: true` exactly to Roster_Players with Call-up status and to marked Today_Only_Players, and no `callUp` key to any other player.

**Validates: Requirements 1.7, 1.8, 1.9**

### Property 2: Invalid marks are rejected

For all values `v` other than `true` and `undefined`, a config whose player has `callUp: v` fails `validateConfig`.

**Validates: Requirements 2.2**

### Property 3: Game export round trip

For all valid games and all assignments of Call_Up_Marks, exporting and importing the game yields the same Lineup_Card marks and the same configuration hash.

**Validates: Requirements 2.4**

### Property 4: Statistics leave games untouched

For all libraries and filters, computing `seasonView`, `seasonBatting`, `clutchView` and `opponentViews` leaves every game state deep-equal to its value before.

**Validates: Requirements 2.6**

### Property 5: Resolution equals the reference model

For all generated rosters (with shared names, blank and conflicting numbers, links, conflicting links and distinct IDs) and games, `resolveGame` returns the same map as a straightforward reference implementation of the rule in Requirement 3, and `seasonView` produces one line per Roster_Player and name-and-number lines for every unresolved entry.

**Validates: Requirements 3.1, 3.2, 3.3, 3.4, 3.9, 4.6**

### Property 6: Name matching never merges distinguishable people

For all rosters and games, no entry resolved by Name_Match has a non-blank number that differs from the Roster_Player's non-blank number, no entry resolves by Name_Match to a Roster_Player holding its ID as a Distinct_ID, and when an entry resolves to a Roster_Player by Name_Match, no other entry in the same game resolves to that Roster_Player.

**Validates: Requirements 3.5, 3.6, 3.7, 3.8**

### Property 7: Games played is bounded

For all libraries, every Season_Player's games played is at most the number of included games.

**Validates: Requirements 3.11**

### Property 8: Credit is conserved

For all libraries and all link and distinct lists, the sum of each counting statistic over all Season_Players with All players selected equals the sum of that statistic over every Lineup_Card entry's replayed credit.

**Validates: Requirements 3.13**

### Property 9: Call-up classification

For all libraries, a roster-keyed Season_Player is a call-up if and only if its Roster_Player's current status is Call-up, and a name-and-number Season_Player is a call-up if and only if one of its Appearances carries a Call_Up_Mark.

**Validates: Requirements 4.1, 4.2**

### Property 10: The filter removes whole call-up lines only

For all libraries, the players of the filtered view equal the unfiltered players minus the call-up lines, each kept line is deep-equal to its unfiltered version, and the keys of the leaders, `seasonBatting` rows and Clutch rows of the filtered view are subsets of the filtered players.

**Validates: Requirements 4.3, 4.4**

### Property 11: Opponent splits sum to the season line

For all libraries and Season_Players, the counting statistics summed over that player's opponent splits equal the season line's counting statistics.

**Validates: Requirements 4.7**

### Property 12: Team totals ignore the filter

For all libraries, the season KPIs with Exclude Call-ups on equal the KPIs with it off.

**Validates: Requirements 4.8**

### Property 13: Reconcile answers

For all roster players, entry ID lists and answers, `applyAnswer` puts every answered ID (except the player's own ID) in the chosen list and not in the other, leaves every other ID's list membership unchanged, keeps the two lists disjoint and free of duplicates, and never adds the player's own ID.

**Validates: Requirements 5.4, 6.3, 6.4, 6.6**

### Property 14: Team file round trip

For all teams with any link and distinct lists, writing the team file and reading it back with `readTeam` and `cleanTeam` yields the same lists.

**Validates: Requirements 7.12**

### Criteria covered by other tests

| Criteria | Test |
|---|---|
| 1.1 to 1.6, 1.10 | Unit tests of `defaultCallUp`; `v094-setup-lineup.test.ts`; browser Setup test |
| 2.1, 2.3 | `canonical.test.ts`, hash vectors, engine unit example |
| 2.5, 7.3 to 7.9, 7.13 | pgTAP `13_v110_player_links.test.sql`; contract cases on FakeCloud and the real stack; `sync-operations.test.ts` |
| 3.10, 3.12, 4.5 | `library.test.ts` examples (current name, bench-only and CR-only entries, All players) |
| 5.1 to 5.3, 5.5, 6.1, 6.2, 6.5, 6.7, 6.8, 6.10 | `identity.test.ts` for `lineEntries` and `candidates`; browser Player_Dialog tests by role |
| 6.9 | Edge-case unit test at the roster limit |
| 7.1, 7.2, 7.10, 7.11 | `model.test.ts`, persistence examples, browser status check |
| 8.1 to 8.7 | `call-up-cases.test.ts` |
