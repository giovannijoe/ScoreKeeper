# ScoreKeeper cloud database (v0.9.0, Milestone 2)

The cloud database is Supabase PostgreSQL on the Free plan. It mirrors the existing event-sourced game
format: a game is its immutable `config` plus an append-only list of play events. Statistics are never
stored; every device replays the events with the real engine, exactly as v0.8.1 does locally.

The client code that talks to it is described in `docs/cloud/client.md` (Milestone 3). The app's screens do not use it until Milestone 4.

## Files

| Path | What it is |
|---|---|
| `supabase/migrations/20261129000100_v090_schema.sql` | Tables, integrity triggers, Row Level Security, privileges |
| `supabase/migrations/20261129000200_v090_functions.sql` | The write functions (the only way to change data) |
| `supabase/migrations/20261129000300_v090_signup_hook.sql` | Invitation-only sign-up (Before User Created hook) |
| `supabase/migrations/20261211000100_v093_courtesy_runner_events.sql` | v0.9.3: `append_game_events` accepts `courtesyRunner` plays (same body, one more play type; nothing rewritten) |
| `supabase/tests/database/*.test.sql` | pgTAP tests: privileges, cross-team attacks, games, hook |
| `supabase/config.toml`, `supabase/seed.sql` | Local stack for CI and for a Mac with Docker. No secrets. |
| `scripts/check-db-conventions.mjs` | Static rules: pinned `search_path`, `SECURITY DEFINER`, RLS on every table, test plans |
| `scripts/check-no-secrets.mjs` | Fails if a secret key, service-role token, password or private key is committed or built |

## Security model

- **Reads:** signed-in users may `SELECT` the team tables. Row Level Security returns only rows of teams
  the caller belongs to (`private.has_team_role`). Signed-out users (`anon`) have no privilege at all.
- **Writes:** no client role has `INSERT`, `UPDATE` or `DELETE` on any table. Every change goes through a
  `SECURITY DEFINER` function with an empty `search_path` that checks the caller's role itself.
- **No secret key anywhere:** `service_role` has no privilege on any table or function.
- **Invitation-only:** an account can be created only for an email with an open invitation, or on the
  bootstrap list (`private.signup_allowlist`, edited by hand in the SQL editor for the first owner).
- **Team admins (v0.9.2):** `create_team` refuses anyone who is not a team admin (`NOT_TEAM_ADMIN`): an account on the bootstrap list, or one
  whose app metadata has `can_create_teams: true` (`private.is_team_admin`). `can_create_teams()` lets the app ask first. Invited people
  join teams that already exist; owning a team grants no right to create another. `add_profile_version` needs the team's **owner** and
  refuses built-in profile ids (`seed-…`). `invitation_preview(code)` shows the invited person the team name and role before they accept.

| Action | Owner | Scorer | Viewer | Not a member |
|---|---|---|---|---|
| Read team, roster, presets, profiles, games, plays | ✓ | ✓ | ✓ | ✗ |
| See member emails (`list_team_members`), invitations, audit trail | ✓ | ✗ | ✗ | ✗ |
| Edit roster, team, presets | ✓ | ✓ | ✗ | ✗ |
| Add a custom league profile version (never a built-in one) | ✓ | ✗ | ✗ | ✗ |
| Create a game | ✓ | ✓ | ✗ | ✗ |
| Append plays | holder only | holder only | ✗ | ✗ |
| Claim a released game | ✓ | ✓ | ✗ | ✗ |
| Take over scoring | any game | own games only (other device) | ✗ | ✗ |
| Discard a game (soft) | ✓ | the game they hold | ✗ | ✗ |
| Restore a discarded game | ✓ | ✗ | ✗ | ✗ |
| Invite, revoke, change roles, remove members, delete the team (soft) | ✓ | ✗ | ✗ | ✗ |
| Leave the team | ✓ (not the last owner) | ✓ | ✓ | ✗ |

## Function results

- Security failures raise SQLSTATE `42501` with the message `FORBIDDEN`. An unknown id and a forbidden id
  give the same answer.
- Malformed input raises `22023` (`INVALID: ...`). Nothing is written.
- Expected conflicts return `{"ok": false, "code": ...}` plus what the client needs, and write nothing:

| Code | Meaning | Client action (Milestone 4) |
|---|---|---|
| `VERSION_CONFLICT` | The cloud log is not where the device expected | Compare logs (C1–C3, C10) |
| `DIVERGED` | The device's log changed underneath (base hash differs) | Conflict state, never overwrite |
| `AUTHORITY` | This device does not hold the game's scoring authority | Read-only + "Scoring is on another device" |
| `AUTHORITY_HELD` / `AUTHORITY_CHANGED` | Claim or take-over raced | Refresh and ask again |
| `EVENT_ID_REUSED` / `DUPLICATE` | An event id was used with other content, or reused | Conflict state |
| `ROW_VERSION_CONFLICT` | A record changed since this device read it | Conflict state for that record |
| `ID_TAKEN` | Another team or config already uses this id | New id + local mapping |
| `DISCARDED`, `QUOTA`, `RATE_LIMITED`, `INVALID_INVITATION`, `ALREADY_MEMBER`, `PROFILE_VERSION_EXISTS`, `NOT_A_MEMBER`, `NOT_OPEN` | As named | Message |

Redeeming an invitation while already a member returns `ALREADY_MEMBER` and leaves the invitation open;
roles change only through `change_role`. The sign-up hook necessarily reveals whether an email may sign up
(a code is sent or not); every refusal has the same text, and Supabase Auth's per-address rate limits apply.
A user who is the last owner of a live team cannot be deleted from Auth until ownership moves or the team
is deleted (runbook, Milestone 5).

## Game writes

`append_game_events(game, expected_version, base_hash, authority_epoch, device_id, events, summary)` runs in
one transaction with the game row locked. It validates the whole batch before writing anything:

1. Caller is a scorer or owner of the game's team, and holds the authority (user, device and epoch).
2. `expected_version` is not ahead of the cloud, and `base_hash` equals the stored chain hash at that version.
3. Events already stored at their positions with the same content are skipped (retry after a lost
   response). The same id with different content is refused.
4. Structure: known action types, ISO timestamp, ids of 1–100 characters, at most 16 KB per event and 200
   per batch, at most 10,000 per game, groups of 1–4 plays or coed choices.
5. Every id (group children and undone plays included) is used once per game.
6. An undo may target only the latest active unit (the engine's rule).

The scoring meaning of a play (for example whether a runner movement is legal) is checked by the engine on
every device, which replays every game before showing it.

**Hash contract** (fixed test vectors in `03_games_authority_sync.test.sql`, which Milestone 3's client
must reproduce):

- canonical JSON = object keys sorted by Unicode code point (not JavaScript's default sort, and not a plain
  object's integer-key order: `"10"` comes before `"9"`), no whitespace, `JSON.stringify` string escapes.
  The client must write keys itself in that order and refuse numbers that are not safe integers (the game
  format stores only integers); both rules have test vectors.
- `config_hash` = SHA-256 hex of canonical(`config`); it is also the chain hash at version 0
- `payload_hash` = SHA-256 hex of canonical(`{id, at, action}`)
- `chain_hash(n)` = SHA-256 hex of `chain_hash(n-1) + ":" + payload_hash(n)`; `games.head_hash` is the latest

## Limits (US$0 footprint)

20 teams per account, 60 members and 30 open invitations per team, 60 active players (200 records),
20 presets, 200 league profile versions, 2,000 games per team, 10,000 plays per game, 10 failed invitation
codes per user per hour, 20 error reports per user per hour (newest 2,000 kept). Idempotency records are
purged after 30 days inside the write functions; no scheduler, Edge Function, Storage or Realtime is used.

## Not in v0.9.0

Importing v0.8.1 data (not required), archived pre-v0.5 games, player-link review across games, and the
season-identity switch. Statistics keep the v0.8.1 rule (player = name + number, season = team name + year),
so nothing changes in existing statistics.

## Running the tests

- **CI:** the `database` job in `.github/workflows/ci.yml` starts a local Supabase stack on the runner,
  applies the migrations, runs `supabase test db`, runs the app's cloud contract tests against the stack
  (`tests/cloud/`, see `docs/cloud/client.md`), then re-applies the migrations from empty.
- **On a Mac with Docker Desktop (optional):** `supabase start`, then `supabase test db`.
- **Static checks (no database):** `node scripts/check-db-conventions.mjs` and `node scripts/check-no-secrets.mjs`.
