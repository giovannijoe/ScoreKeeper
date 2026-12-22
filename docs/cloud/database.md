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
| `supabase/migrations/20261216000100_v096_league_admin_ownership.sql` | v0.9.6: League Admins, accountable team Owners, Owner-guarded writes, v0.9.5 compatibility wrappers, one-time backfill |
| `supabase/rollback/v096_rollback.sql` | v0.9.6: manual rollback to the v0.9.5 schema and behaviour. Never applied by a deploy; see "Rolling back v0.9.6" |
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
- **League Admins (v0.9.6):** `create_team` refuses anyone without an active `public.league_admins` row (`NOT_TEAM_ADMIN`).
  That table is the single source of team-creation eligibility (Q-19): `app_metadata.can_create_teams` and
  `private.signup_allowlist` are no longer read for this purpose, and the allowlist now only permits sign-up. `can_create_teams()`
  and the v0.9.5 Captain-account RPCs keep their names and result keys as wrappers over this model. Invited people join teams that
  already exist; owning a team grants no right to create another. `add_profile_version` needs a team **Captain** and
  refuses built-in profile ids (`seed-…`). `invitation_preview(code)` shows the invited person the team name and role before they accept.

| Action | Captain (role `owner`) | Scorer | Viewer | Not a member |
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
| Invite, revoke, change roles, remove members | ✓ except Captains | ✗ | ✗ | ✗ |
| Delete the team (soft) | accountable Owner only | ✗ | ✗ | ✗ |
| Transfer ownership | accountable Owner only | ✗ | ✗ | ✗ |
| Leave the team | ✓ (not the accountable Owner) | ✓ | ✓ | ✗ |

Since v0.9.6 (Q-17) the accountable Owner (`teams.owned_by`) is the only member who may invite a Captain, promote or
demote a Captain, remove a Captain, delete the team, or transfer ownership. A Captain who is not the Owner keeps every other
Captain action, including managing Co-Captains, Scorers and Viewers. The accountable Owner must transfer ownership before leaving.

## League Admins and accountable Owners (v0.9.6)

### League Admin: one source of truth

`public.league_admins` is the single source of the account-level ability to create cloud teams and receive ownership
(Q-19). It is app-level eligibility, not league membership: v0.9.6 has no league entity, league id, tenant structure or
league-management function. App Admin (`app_metadata.is_app_admin`) is a separate grant; one does not imply the other.

| Column | Meaning |
|---|---|
| `user_id` | `uuid` primary key, references `auth.users (id) on delete cascade` |
| `active` | `boolean not null default true`; a revoked row grants nothing but keeps its history |
| `team_quota` | `integer not null default 5`, check `0..50`; lowering it never removes teams |
| `granted_at` | `timestamptz not null default now()` |
| `granted_by` | `uuid`; null for the migration backfill and bootstrap |
| `revoked_at`, `revoked_by` | set on revocation, cleared on a later grant |
| `updated_at` | `timestamptz not null default now()` |

The `league_admins_revoked` check requires `revoked_at` to be null while active and set while inactive. The
`league_admins_select` policy lets a signed-in account read only its own row (`user_id = auth.uid()`); an account with no row
reads none. `anon` and `service_role` have no privilege, and no client role has `INSERT`, `UPDATE` or `DELETE`. The only
application writes are the App Admin `SECURITY DEFINER` functions `admin_decide_league_admin_request`,
`admin_set_league_admin` and `admin_set_team_quota`; the migration backfill and the documented bootstrap SQL run as the
database owner.

### Accountable Owner

`teams.owned_by uuid` is the team's one accountable Owner (Q-16). It has no foreign key, matching `teams.created_by` (an Auth
user may be removed), and `created_by` never changes when the Owner changes. The Owner normally also holds the team's
`owner` (Captain) membership; the only exception is a `needs_review` backfill row. The partial index
`teams_owned_by_idx on public.teams (owned_by) where deleted_at is null` supports owned-count and ownership lookups over live
teams.

`private.guard_owner_membership()` is a `before update or delete` trigger on `team_members`. It refuses to delete the
accountable Owner's membership, to demote it from `owner`, or to change its team/user keys, raising SQLSTATE `42501` with
message `OWNER_MEMBERSHIP`. The same protection makes `leave_team` fail for the accountable Owner until ownership moves. A
cascade from an actual team delete is allowed because the team row is already gone. A transfer or reassignment sets the new
Owner's Captain membership and `owned_by` in one transaction, and leaves the previous Owner as a Captain.

### Public functions

All of these are `SECURITY DEFINER` with an empty `search_path`, refuse `anon` and `service_role`, and are executable by
`authenticated`; the checks live inside the functions.

| Function | Who may call it | Result |
|---|---|---|
| `account_status()` | the signed-in account | Its own `is_app_admin`, `league_admin` (`active`, `team_quota`, `owned_count`, or null) and latest `request` (`id`, `status`, `created_at`, or null). No other account's rows |
| `request_league_admin(p_note text default '')` | Standard User | Creates a pending request; repeating while pending returns the same request. An active League Admin gets `status = approved`, `already_league_admin = true` |
| `admin_list_league_admin_requests()` | App Admin | Every request, pending first, with the account's current `is_league_admin` |
| `admin_decide_league_admin_request(p_request_id bigint, p_approve boolean)` | App Admin | Approval creates or reactivates the row with quota 5 (an existing quota is kept) and records the decision; decline creates no row. Already-decided requests return `ALREADY_DECIDED` |
| `admin_set_league_admin(p_email text, p_grant boolean)` | App Admin | Grant/revoke by account email. Revocation sets `active = false` and `revoked_at`, keeping the quota and every team. An unknown email returns `NOT_FOUND` |
| `admin_set_team_quota(p_email text, p_quota integer)` | App Admin | Sets 0..50; out-of-range is `INVALID`, an account with no row is `NOT_ELIGIBLE`. Returns the stored quota and owned count |
| `admin_list_league_admins()` | App Admin | Every account ever granted, with email, active state, quota and owned count; revoked rows stay visible |
| `admin_list_team_ownership()` | App Admin | Ownership metadata only (team id/name, Owner email, Owner's League Admin state, member count, `needs_review`); no roster, lineup or game contents |
| `transfer_team_ownership(p_team_id text, p_email text)` | accountable Owner | Immediate, audited transfer to an eligible active League Admin by email |
| `admin_reassign_team_owner(p_team_id text, p_email text)` | App Admin | The same transfer/reassignment path, audited as `team.reassign` instead of `team.transfer` |

Transfers and reassignments require an active League Admin other than the current Owner and below quota (`NOT_ELIGIBLE`
or `QUOTA`). The new Owner becomes a Captain, the previous Owner stays a Captain, and games, events, rosters, lineups,
schedules and other memberships are untouched.

The existing functions keep their signatures and gain these rules:

| Function | v0.9.6 rule |
|---|---|
| `create_team(p_team_id text, p_name text)` | Active League Admin only; sets `created_by` and `owned_by` to the caller and checks the owned-team quota under the account's row lock |
| `delete_team(p_team_id text)` | Accountable Owner only; still a soft delete |
| `create_invitation(p_team_id text, p_email text, p_role text)` | An invitation with role `owner` (Captain) needs the accountable Owner; every other role needs Co-Captain or above |
| `change_role(p_team_id text, p_user_id uuid, p_role text)` | Touching an existing Captain, or granting `owner`, needs the accountable Owner; other role changes need Co-Captain or above |
| `remove_member(p_team_id text, p_user_id uuid)` | Removing a Captain needs the accountable Owner; other removals need Co-Captain or above |

### v0.9.5 compatibility wrappers (Q-23)

Old clients keep the old RPC names and result keys; every wrapper answers from the League Admin model and no wrapper keeps
a second grant source.

| v0.9.5 function | v0.9.6 behaviour |
|---|---|
| `request_captain_account(p_note text default '')` | Calls `request_league_admin`; renames `already_league_admin` back to `already_captain_account` |
| `captain_account_request_status()` | Builds the v0.9.5 answer from `account_status` and the caller's latest request: `is_captain_account` is League Admin active, plus `is_app_admin` and the same request keys |
| `admin_list_captain_account_requests()` | Calls `admin_list_league_admin_requests`; renames `is_league_admin` to `is_captain_account` and keeps the order |
| `admin_decide_captain_account_request(p_request_id bigint, p_approve boolean)` | Delegates the decision and key rename; a successful approval also removes the request email's old allowlist source, as v0.9.5 did |
| `admin_set_captain_account(p_email text, p_grant boolean)` | Delegates grant/revoke and key rename; on success removes that email's old allowlist source |

`public.can_create_teams()` (v0.9.2) and `private.is_captain_account(uuid)` (v0.9.4) also keep their names: the latter calls
`private.is_team_admin`, which now answers from `league_admins`.

### Private helpers

| Helper | Purpose |
|---|---|
| `private.is_league_admin(p_uid uuid)` | True only for an active `league_admins` row |
| `private.is_team_admin_v095(p_uid uuid)` | The frozen v0.9.5 OR rule (`can_create_teams` or allowlist), kept for the one-time backfill and as the reference for the written rollback |
| `private.is_team_admin(p_uid uuid)` | Same signature as before, now `private.is_league_admin(p_uid)`; `private.is_captain_account` calls it unchanged |
| `private.owned_count(p_uid uuid)` | Non-deleted teams with `owned_by = p_uid`; memberships in other people's teams never count |
| `private.lock_league_admin(p_uid uuid)` | `select ... for update` on the account's row, returning an empty row when it was never granted; serializes quota checks |
| `private.is_team_owner(p_team_id text, p_uid uuid)` | True when the live team's `owned_by` is the account |
| `private.require_team_owner(p_team_id text)` | The current account or `FORBIDDEN`; unknown, deleted and non-owned teams look the same |
| `private.apply_ownership(p_team_id text, p_target uuid, p_actor uuid, p_kind text)` | Shared transfer/reassignment: eligibility, quota, Captain membership, `owned_by` update and audit |

### Quota and lock order

`owned_count` counts only live owned teams, so soft-deleting one frees an allocation and revocation never changes it.
Creation and incoming transfer are serialized by row locks in a fixed order:

- `create_team` locks the caller's `league_admins` row (`private.lock_league_admin`) before counting, so concurrent
  creations for one account cannot both take the last slot.
- `private.apply_ownership` locks the **team row first**, then the **target membership row**, then the **target account's
  `league_admins` row**. Membership-before-account matches the auth-user delete cascade (membership, then `league_admins`),
  so apply never holds the account row while waiting for a membership the cascade holds. Concurrent transfers to one
  recipient still serialize on that account's quota, and same-team transfers serialize on the team. Both return `QUOTA`
  with `quota` and `owned` when no allocation remains.
- `admin_decide_league_admin_request` locks the request row; `admin_set_league_admin` updates the pending request first and
  then locks the League Admin row, the same request-then-account order, so the two admin paths cannot deadlock.

A revoked League Admin, or one whose quota is below its owned count, keeps every owned team and all Owner powers; only new
creation and incoming transfers stop (D-50).

### One-time backfill

`private.v096_backfill()` is idempotent, returns
`{"teams_owned": n, "league_admins_added": n, "needs_review": [team ids]}`, and is called once by the migration's `do` block,
which logs `v0.9.6 backfill summary: ...` for the deploy log. It changes only `league_admins` and `teams.owned_by`; every
other table is untouched.

1. **Owners:** for each team with `owned_by is null` (row locked, ordered by id), use the creator when they hold the
   Captain membership; otherwise the earliest-joined Captain (`joined_at`, then `user_id` as the deterministic tie-break);
   otherwise the creator, and add the team id to `needs_review` because its membership rows are deliberately not rewritten.
2. **League Admins:** insert every account the frozen `private.is_team_admin_v095` accepted, active, with a **transitional
   quota of `greatest(5, owned_count)`** after step 1 (so an owner of 7 gets 7), `granted_by = null`, `on conflict do nothing`.
   Owning a team alone does not grant League Admin. Existing rows, including revoked rows and custom quotas, are untouched.

A second run on unchanged data selects no ownerless teams and inserts no rows, so it changes nothing and returns an empty
`needs_review`. `admin_list_team_ownership()` separately flags `needs_review` for any live team whose current Owner is not an
active League Admin, which also covers a later revocation.

### Rolling back v0.9.6

`supabase/rollback/v096_rollback.sql` is the written rollback (Requirement 11.10). It is deliberately outside
`supabase/migrations`, so no deploy, `supabase db push` or `supabase db reset` can pick it up. Apply it by hand only, and
never against production without Giovanni's separate explicit approval. In one transaction it:

1. Copies each `league_admins.active` state to `auth.users.raw_app_meta_data.can_create_teams`; for inactive rows it also
   removes the account's `private.signup_allowlist` email so the restored v0.9.5 OR rule cannot re-grant access.
2. Restores the v0.9.5 bodies of `private.is_team_admin`, `create_team`, `create_invitation`, `change_role`, `delete_team`,
   `remove_member` and the five Captain-account functions.
3. Drops the Owner membership guard, the v0.9.6 functions, `public.league_admins` and `teams.owned_by`, leaving the exact
   v0.9.5 table/trigger/function inventory. Games, events, teams, memberships, rosters, profiles and audit rows are not touched.

CI proves it on the throw-away local stack with `scripts/ops/prove-v096-rollback.sh`: it applies the script, runs the complete
v0.9.5 pgTAP suite against the rolled-back schema, then the database job re-applies the migrations from empty.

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

League Admin team quota (default 5, 0–50; the v0.9.6 backfill gives migrated accounts the greater of 5 and their owned
count), 60 members and 30 open invitations per team, 60 active players (200 records), 20 presets, 200 league profile
versions, 2,000 games per team, 10,000 plays per game, 10 failed invitation codes per user per hour, 20 error reports
per user per hour (newest 2,000 kept). Idempotency records are purged after 30 days inside the write functions; no
scheduler, Edge Function, Storage or Realtime is used.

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

### Public rule templates and team ROE defaults (D-69)

`20261219000100_v100_rule_templates.sql` adds two RLS-enabled tables and the nullable `teams.roe_default` column. Only the public catalog permits guest reads. The publisher assignments have no direct client grants. An App Admin assigns an exact template ID to an active League Admin. Publication rechecks the assignment and League Admin status every time. Published rows contain no author identity or team linkage. The App Admin audit entries record grants and publication separately.

A publication appends one version. The unique key and expected next version refuse conflicting edits and accept retries of the same body. Published replacements for bundled seeds use a distinct catalog ID, so old schedules referring to bundled or device-saved seed versions can still resolve them. The app caches catalog versions by Supabase project for offline use. The database normalizes ROE and error-RBI preferences out of the catalog. Account publishing uses the same rule editor and writes through the publishing RPC. The editor can use an accessible legacy copy as a starting point.

The new team update RPC preserves the existing validated roster update and includes the ROE default in its row-versioned transaction. The old RPC signature cannot change ROE. A null value asks before each game. A game override is frozen at Start and never saved back to the team. Existing team profiles remain readable for prepared games and older clients.

| Write path | Lock order |
|---|---|
| Legacy team update | Expired client mutations, then team row |
| Team update with ROE | Expired client mutations, team row, mutation insert. The wrapper reuses the legacy update on the same row |
| Template publication | Catalog unique key, then audit entry |
| Publisher assignment or removal | League Admin foreign-key check on grant, publisher row, then audit entry. A deleted account cascades through League Admin to its assignments |

This additive migration replaces no database objects. Rolling back the app leaves the catalog and team defaults stored for a future rollout. Verify catalog grants and scope in pgTAP, then run the same publisher and ROE contract against FakeCloud and Supabase. Browser coverage checks publication from Account, latest-only guest choices, starting a pinned schedule, and game-only overrides. Review the Setup, team settings, schedule editor, and Account layouts at 360px and 390px before approving any visual changes.

## Confirming an imported player for season stats

After migration `20261220000100_imported_player_ids.sql`, an operator can add a confirmed scorebook player ID to `team_players.imported_player_ids` for its saved team and player. Verify the team, game appearances and both IDs before recording a match. A blank jersey or similar name alone cannot establish identity.

```sql
update public.team_players
set imported_player_ids = array_append(imported_player_ids, '<imported player ID>')
where team_id = '<saved team ID>' and player_id = '<saved player ID>'
  and removed_at is null and not ('<imported player ID>' = any(imported_player_ids))
returning name, roster_status, imported_player_ids;
```

On the next team sync, season stats use the current roster name, jersey and call-up status for games linked to that team. The original game and its scoring events keep their recorded IDs. A roster ID takes precedence over an alias. If multiple roster players claim an alias, stats retain the historical entry until the mapping is corrected.
