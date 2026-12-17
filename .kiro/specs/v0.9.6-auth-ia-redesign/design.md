# Design Document

## Overview

v0.9.6 adds three server concepts and two client surfaces, and keeps everything else as it is:

- **League Admin** (`public.league_admins`): the one source of truth for "may create and own cloud teams", with a per-account `team_quota`.
- **Owner** (`teams.owned_by`): one accountable account per team, always also a Captain member.
- **Transfer and reassignment**: the Owner, or the App Admin, moves ownership to an eligible League Admin.
- **Home dashboard and App navigation** for signed-in people; guests keep Game Setup.
- **Team dashboard** (Overview, Roster, Games, Access) reusing the existing roster, lineup, scheduling and access components.

Team roles, their database values (`owner` = Captain) and every game, event and roster row are unchanged. The design follows the recommended options of Q-16 to Q-25; any other answer changes the sections marked with that ID.

### Key decisions

| Decision | Choice | Why | Alternatives rejected |
|---|---|---|---|
| Owner storage (Q-16) | Nullable `teams.owned_by uuid`, plus a trigger that keeps the Owner's membership at `owner` | `has_team_role`, RLS and every `require_role` call keep working untouched: the Owner is reached through an ordinary Captain membership | Owner access derived from `owned_by` inside `has_team_role` (touches every policy); a new role value `team_owner` (rewrites `role_rank`, CHECKs and every client role check) |
| League Admin source (Q-19) | `public.league_admins` table | One source; quota lives next to status; maps to a future `league_id` column (v2.0). v0.9.5 had two ORed sources, so revocation had to clear both | Keep `app_metadata` flags (no quota storage, no row lock for concurrency) |
| Quota concurrency | `select … for update` on the caller's (or recipient's) `league_admins` row before counting | Serializes all creations and transfers for one account, across connections; no advisory-lock key scheme | Unique partial index (cannot express "≤ N"); serializable isolation (PostgREST runs read committed) |
| Captain powers (Q-17) | Owner-only: delete team, transfer, any change involving the Captain role | Matches "Captain cannot transfer ownership or delete the team unless separately the owner" and "League Admin assigns and replaces Captains" | Leave Captains equal to the Owner (keeps today's ambiguity) |
| Transfer (Q-18) | Immediate, audited, by email to an eligible League Admin | Small, trusted, App-Admin-approved set; reversible by the App Admin | Offer/accept table and UI (more surface for this release) |
| Internal names (D-28) | Keep `is_team_admin`, `is_captain_account`, `NOT_TEAM_ADMIN`, `captain_account_requests` | No rename migrations; v0.9.5 clients keep working (Q-23). New public names say League Admin | Renaming tables and codes |
| Routing | Add one parametric route `team` (`#/teams/<id>/<section>`) to `appRoute.ts`; keep all existing paths | Browser back works on phones; Home links open a team directly | Keep team selection in component state (no back, no deep link) |
| Season | Year of the game dates, from `library.ts` `seasonKey` | No new data field (no persisted format change) | A `season` column on teams |

## Architecture

```mermaid
flowchart LR
  subgraph App
    Shell[App.tsx shell + appRoute.ts]
    Home[Home.tsx]
    TD[TeamDashboard.tsx]
    Acct[Cloud.tsx AccountSync + LeagueAdminPanel + AppAdminPanel]
    Nav[BottomNav.tsx: GameNav + AppNav]
    Perm[sync/permissions.ts]
    Act[domain/teamActions.ts]
    GW[gateway.ts: Supabase / Fake]
  end
  subgraph Server
    RPC[create_team, transfer_team_ownership, admin_* , account_status]
    LA[(league_admins)]
    T[(teams.owned_by)]
    TM[(team_members + owner trigger)]
    AUD[(audit_log)]
  end
  Shell --> Home & TD & Acct & Nav
  TD --> Perm & Act
  Home --> Act
  Acct --> GW
  TD --> GW
  GW --> RPC
  RPC --> LA & T & TM & AUD
```

Permission decisions are made by the Server. `permissions.ts` mirrors the matrix only to decide which controls to show; a property test proves the mirror equals the fake cloud, and the contract suite runs the same cases against the real stack.

## Components and Interfaces

### Server: migration `supabase/migrations/20261216000100_v096_league_admin_ownership.sql`

Additive. Every replaced function keeps its exact signature (`create or replace` keeps owner and grants). Bodies are the latest ones (v0.9.2, v0.9.4, v0.9.5) with only lines marked `v0.9.6` changed. Follows `scripts/check-db-conventions.mjs`: `security definer`, `set search_path = ''`, `revoke all … from public, anon, authenticated, service_role` then explicit grants.

**Schema**

```sql
create table public.league_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  active      boolean not null default true,
  team_quota  integer not null default 5 check (team_quota between 0 and 50),
  granted_at  timestamptz not null default now(),
  granted_by  uuid,                      -- null = v0.9.6 migration
  revoked_at  timestamptz,
  revoked_by  uuid,
  updated_at  timestamptz not null default now(),
  constraint league_admins_revoked check ((active and revoked_at is null) or (not active and revoked_at is not null))
);
alter table public.league_admins enable row level security;
create policy league_admins_select on public.league_admins for select to authenticated using (user_id = auth.uid());
grant select on public.league_admins to authenticated;          -- no insert/update/delete grants

alter table public.teams add column owned_by uuid;              -- nullable; no FK, like created_by
create index teams_owned_by_idx on public.teams (owned_by) where deleted_at is null;
comment on column public.teams.owned_by is 'v0.9.6: the accountable Owner. Always also a member with role owner (Captain). created_by never changes.';
```

**Private helpers**

- `private.is_league_admin(uuid) → boolean`: active row exists.
- `private.is_team_admin(uuid)` (`create or replace`, same signature) → `private.is_league_admin(p_uid)`. `is_captain_account` already wraps it.
- `private.owned_count(uuid) → integer`: non-deleted teams with `owned_by = uid`.
- `private.lock_league_admin(uuid) → public.league_admins` : `select … for update`; returns null row if none.
- `private.is_team_owner(p_team_id text, p_uid uuid) → boolean`.
- `private.require_team_owner(p_team_id text) → uuid`: raises `FORBIDDEN` (42501) unless caller is the Owner.
- `private.apply_ownership(p_team_id text, p_target uuid, p_actor uuid, p_kind text) → jsonb`: shared by transfer and reassignment. Locks the team row, then the target's membership row, then the target's `league_admins` row (the global lock order below), rechecks for a transfer that the caller is still the Owner, checks eligibility (`NOT_ELIGIBLE`, `QUOTA`), upserts the target's membership to `owner` (recording any prior role in the audit detail), sets `owned_by`, writes `team.transfer` or `team.reassign`. It does not bump `teams.row_version`: the team's shape is unchanged, so no client edit conflicts.
- `private.v096_backfill() → jsonb`: idempotent; called once by the migration and re-callable by pgTAP. Steps: (1) for teams with `owned_by is null`: creator if the creator is an `owner` member, else earliest `joined_at` `owner` member (tie: `user_id`), else creator, recording `needs_review`; (2) insert `league_admins` for every user `private.is_team_admin_v095(uid)` accepted (the v0.9.5 rule, kept as a private copy for the backfill and rollback only), `team_quota = least(50, greatest(5, owned_count))` (an account above 50 keeps its teams and is flagged `needs_review`), `on conflict do nothing`. Returns counts and the needs-review team ids. Revoked from every role.

**Trigger** `private.guard_owner_membership` on `team_members` before update or delete: if the row's user is the team's `owned_by` and the operation deletes the row or sets a role other than `owner`, raise `OWNER_MEMBERSHIP`. It runs alongside the existing last-Captain trigger. A cascade from deleting the team or the auth user is allowed: the guard raises only while both the team row and the `auth.users` row still exist.

**Replaced existing objects** (each is restored by the rollback): `private.is_team_admin`, `private.keep_one_owner` (the v0.9.0 last-Captain trigger function: it now locks the team and checks only while the `auth.users` row exists, so an account deletion neither deadlocks nor stops at `LAST_OWNER`), `public.leave_team` (locks the team row before deleting the membership), and the functions in the table below.

**Lock order.** One global order: team row → membership row → `league_admins` row; a League Admin request row comes before its `league_admins` row. Every path:

| Path | Rows locked, in order |
|---|---|
| `create_team` | caller's `league_admins` |
| `delete_team`, `create_invitation` | team (and recheck `owned_by` for Owner-only actions) |
| `change_role`, `remove_member`, `leave_team` | team → target membership |
| `apply_ownership` (transfer, reassignment) | team → target membership → target `league_admins` |
| `keep_one_owner` trigger on a direct membership change | team (already held by the calling function) |
| `auth.users` delete cascade | membership → `league_admins`; no team lock |
| `admin_decide_league_admin_request`, `admin_set_league_admin` | request → `league_admins` |
| `admin_set_team_quota` | `league_admins` |

**Changed public functions (same signatures)**

| Function | v0.9.6 change |
|---|---|
| `create_team(text, text)` | Requires `is_league_admin`; locks the caller's `league_admins` row; refuses `QUOTA` with `quota`, `owned` when `owned_count >= team_quota`; sets `owned_by = caller`. Repeat of an own id stays idempotent. The old 20-per-creator limit is replaced |
| `delete_team(text)` | `require_team_owner` instead of `require_role('owner')` |
| `create_invitation(text, text, text)` | Role `owner` (Captain) needs the Owner; other roles need Captain |
| `change_role(text, uuid, text)` | Needs Captain; if old or new role is `owner`, needs the Owner |
| `remove_member(text, uuid)` | Needs Captain; removing a Captain needs the Owner (the trigger also protects the Owner's own row) |
| `can_create_teams()` | Unchanged shape, now from League Admin |
| `request_captain_account`, `captain_account_request_status`, `admin_list_captain_account_requests`, `admin_decide_captain_account_request`, `admin_set_captain_account` | Thin wrappers over the new functions; same result keys (Q-23) |

`listTeams` reads `owned_by` through the existing RLS on `teams`. To avoid exposing Owner ids beyond a boolean the client needs, the client compares `owned_by` with its own user id; no email is returned (Requirement 5.5). Owner ids are opaque uuids already visible as `created_by` today.

**New public functions**

| Function | Who | Returns |
|---|---|---|
| `account_status()` | signed-in | `{ is_app_admin, league_admin: { active, team_quota, owned_count } \| null, request: { id, status, created_at } \| null }` |
| `request_league_admin(p_note text)` | signed-in | as `request_captain_account` |
| `transfer_team_ownership(p_team_id text, p_email text)` | Owner | `{ ok, owned_by_email }` or `NOT_ELIGIBLE`, `QUOTA`, `NOT_FOUND` |
| `admin_list_league_admin_requests()` | App Admin | request list |
| `admin_decide_league_admin_request(p_request_id bigint, p_approve boolean)` | App Admin | decision; approval upserts an active row with the default quota (or keeps an existing quota) |
| `admin_set_league_admin(p_email text, p_grant boolean)` | App Admin | grant (upsert active) or revoke (`active = false`, `revoked_*`); decides a pending request |
| `admin_set_team_quota(p_email text, p_quota integer)` | App Admin | `{ ok, team_quota, owned_count }`; `INVALID` outside 0..50 |
| `admin_list_league_admins()` | App Admin | `[{ user_id, email, active, team_quota, owned_count }]` |
| `admin_list_team_ownership()` | App Admin | `[{ team_id, name, owner_email, owner_is_league_admin, member_count, needs_review }]`; metadata only |
| `admin_reassign_team_owner(p_team_id text, p_email text)` | App Admin | via `apply_ownership`, kind `reassign` |

Every App Admin function starts with `private.require_app_admin()`; every write audits with `team_id = null` for account events and the team id for ownership events.

**Untouched**: `game_events`, `game_event_ids`, `append_game_events`, `claim_scoring`, `take_over_scoring`, `games.config`, frozen formats, `has_team_role`, `role_rank`, every RLS policy that exists today, the sign-up hook.

**Dev bootstrap** `scripts/ops/bootstrap-dev-admin.sql`: additionally upserts an active `league_admins` row for `diamond.scorekeeper@gmail.com` (keeping any quota); stops writing `can_create_teams`. `scripts/ops/expected-sql.sh` expectations are updated with it.

**Rollback** `supabase/rollback/v096_rollback.sql` (not a migration; applied by hand only): copies active `league_admins` to `app_metadata.can_create_teams = true`, restores the v0.9.5 bodies of the replaced functions, drops the trigger and new functions. `league_admins` and `owned_by` may stay (unused). CI applies it to the throw-away stack after the contract tests and re-runs the v0.9.5 pgTAP privilege file to prove it restores the old behaviour.

### Client

| File | Change |
|---|---|
| `src/sync/gateway.ts` | `CloudTeam.owned_by?: string \| null`; types `AccountStatus`, `LeagueAdminRow`, `TeamOwnershipRow`; methods `accountStatus`, `requestLeagueAdmin`, `transferTeamOwnership`, `adminListLeagueAdminRequests`, `adminDecideLeagueAdminRequest`, `adminSetLeagueAdmin`, `adminSetTeamQuota`, `adminListLeagueAdmins`, `adminListTeamOwnership`, `adminReassignTeamOwner`. Captain-account methods are removed from the interface after their callers move (the RPCs remain on the server for old devices) |
| `src/sync/supabaseGateway.ts` | RPC bindings; `listTeams` adds `owned_by` through the existing `selectNewColumns` fallback (an un-migrated server still answers) |
| `src/sync/fakeGateway.ts` | Mirrors the server: `leagueAdmins` map with quota, `ownedBy` per team, owner-membership guard, transfer, admin functions; `isTeamAdmin` reads League Admin |
| `src/sync/permissions.ts` (new) | `teamCapabilities({ role, isOwner, deviceOnly }) → { view, score, editRoster, schedule, manageMembers, assignCaptains, deleteTeam, transfer, access }`. Built on `hasRole` |
| `src/sync/engine.ts` | `snapshot().canCreateTeams` from `accountStatus`; roles map keeps `isOwner`; `NOT_TEAM_ADMIN` and `QUOTA` messages use League Admin wording |
| `src/domain/teamActions.ts` (new) | Pure `primaryTeamAction(input, caps)` and `homeSections(input)` selectors (upcoming ≤ 5 earliest first, unfinished, recent finals ≤ 5, my teams) |
| `src/appRoute.ts` | Adds `team` route `#/teams/<encodeURIComponent(id)>[/overview\|roster\|games\|access]`; `resolveAppRoute` gains `signedIn`; new `navFor(route, signedIn) → 'game' \| 'app' \| null` |
| `src/components/BottomNav.tsx` | Adds `AppNav` (HOME, TEAMS, STATS, ACCOUNT) using the same `bottom-nav` classes and icon set; `aria-current="page"`. `BottomNav` (game) unchanged |
| `src/components/Home.tsx` (new) | Home dashboard sections and Start Quick Game |
| `src/components/TeamDashboard.tsx` (new) | Overview (record via `seasonView`, next game, recent results, Primary_Action, quick links) and sections that host the existing `TeamRosterList`, `TeamLineups`, `TeamGames`, `ScheduledPlanEditor` and `TeamAccess` |
| `src/components/Teams.tsx` | Team list groups "Teams you own", "Your teams", "On this device"; Edit/View opens the `team` route; creation copy says League Admin; the in-game (`inGame`) path is unchanged |
| `src/components/Cloud.tsx` | `CaptainAccountPanel` replaced by `LeagueAdminPanel` (status, captain-of list, quota use, owned teams, transfer dialog, quiet request action) and `AppAdminPanel` (requests, League Admins with quota editor and revoke, grant by email, ownership list with reassign). The Teams panel links to each team's Access section instead of embedding `TeamAccess` (Q-22). `TeamAccess` hides Captain options unless `isOwner` |
| `src/App.tsx` | Renders Home for signed-in `home`; `setupShown` excludes signed-in `home`; renders `TeamDashboard` for `team`; shows `AppNav` when `navFor` says `app`; `has-nav` padding for both navs |
| `src/styles.css` | Small additions for dashboard cards and the app nav using existing tokens |

Landing logic (Requirement 15):

```ts
// resolveAppRoute: unchanged for every existing path. Bare launch:
if (!hash) return hasGame ? 'game/score' : 'home';
// App.tsx: route 'home' renders <Setup> for guests and <Home> for signed-in accounts.
```

Primary action priority (Requirement 19), first match wins:
1. `resume` when a non-Final game of this team is open or in the library on this device and `caps.score`.
2. `start` when the next upcoming plan has a lineup and `caps.score`.
3. `prepare` when the next upcoming plan has an empty lineup and `caps.schedule`.
4. `schedule` when there is no upcoming plan and `caps.schedule`.
5. `summary` when the team has a Final game on this device.
6. none.

A Scorer facing a plan with an empty lineup gets `start`; game-only lineup changes happen at setup (D-24).

## Data Models

| Entity | Fields (new in bold) | Notes |
|---|---|---|
| `public.league_admins` | **user_id, active, team_quota, granted_at, granted_by, revoked_at, revoked_by, updated_at** | One row per account ever granted |
| `public.teams` | id, name, …, created_by, **owned_by** | `owned_by` null only before the backfill |
| `public.team_members` | unchanged | `owner` = Captain |
| `public.captain_account_requests` | unchanged | Now stores League Admin requests (comment updated) |
| `CloudTeam` (client) | …, role, **owned_by?** | Optional: older servers omit it |

No persisted client format changes: local teams, library records and game JSON are untouched. The client does not store `owned_by` in IndexedDB; it is kept in the in-memory roles map refreshed with the existing role poll.

## Error Handling

| Code | When | App wording (plain, no error tone for capability) |
|---|---|---|
| `NOT_TEAM_ADMIN` | Non-League-Admin creates a cloud team | "League Admins create cloud teams. Your teams on this device still work." |
| `QUOTA` (+ `quota`, `owned`) | Create or receive over quota | "No team allocation left (5 of 5 used). Ask the App Admin for more." |
| `NOT_ELIGIBLE` | Transfer target is not an active League Admin | "That account is not a League Admin." |
| `NOT_FOUND` | Unknown email or team | "No account with that email." |
| `OWNER_MEMBERSHIP` | Removing or demoting the Owner's membership | "Transfer ownership first: the owner stays Captain." |
| `FORBIDDEN` | Any role or owner check fails | existing "role no longer permits" handling |

Offline: account and admin actions need the cloud and are disabled with the existing offline note; dashboards render from local data; scoring is never blocked (invariant 1). A refused write leaves local data as it was.

## Testing Strategy

Local: only the unit tests for touched modules and `npm run build`. Browser, visual and database suites run in PR CI (cost discipline).

- **pgTAP** `supabase/tests/database/10_v096_league_admin_ownership.test.sql`: League Admin approve, decline, grant, revoke, idempotent request; default and custom quotas, bounds 0/50/-1/51; create within and over quota; Standard User and revoked refusals; transfer success, `NOT_ELIGIBLE`, `QUOTA`, non-Owner Captain `FORBIDDEN`; reassignment; revocation keeps teams and memberships; owner trigger; the full permission matrix enumerated over roles × Owner × actions; the **carrgiancarlog scenario** (a Standard User holding Captain of a team he does not own saves players, saves and starts a scheduled game, appends events, and is refused create_team, delete_team, transfer and Captain promotion); cross-team and League-Admin and App-Admin isolation; backfill rules, the no-Captain edge case, transitional quota (an account owning 7 teams gets 7), idempotent second run, and a row checksum proving existing `team_members`, `games`, `game_events`, `team_players` rows are unchanged.
- **Existing pgTAP files** `02`, `06`, `08`, `09`: cases that assert a non-Owner Captain may delete a team or invite a Captain change to assert refusal, because Q-17 changes that rule. Each changed assertion carries a comment citing Q-17. No case is removed or loosened; the Owner gets the former positive case.
- **Contract** `tests/v09/contract.ts` (runs on the fake and, in CI, on the real stack): every new gateway method, wrappers for the v0.9.5 RPCs, and on the real stack a **concurrency case**: a League Admin at 4 of 5 fires 4 parallel `create_team` calls; exactly 1 succeeds and `account_status().owned_count = 5`; the same for 3 parallel transfers to one recipient with one slot. The Supabase helper grants League Admin through an App Admin test account calling `admin_set_league_admin` instead of `can_create_teams`.
- **Unit** `tests/v09/permissions.test.ts`, `team-actions.test.ts`, `navigation.test.ts` (extended), `league-admins.test.ts` (replaces `captain-accounts.test.ts`; its cases are kept with new names), `sync-engine.test.ts` (copy assertion `/Captain account/` becomes `/League Admin/`, citing B-205).
- **Property tests** with `fast-check` (Q-25), 200 runs each, in `tests/v09/v096-properties.test.ts`; see Correctness Properties.
- **Browser** (`tests/browser/`): `v096-navigation.spec.ts` (guest lands on Setup, signed-in on Home, bare launch with open game returns to Score, App_Nav on the right routes, Game_Nav unchanged, back, sign-out), `v096-team-dashboard.spec.ts` (each role's sections and Primary_Action; Captain-not-League-Admin manages roster, schedules and scores), `v096-account.spec.ts` (Standard User copy without "Captain account", pending state, League Admin quota display with a non-default quota, transfer, App Admin screens), offline signed-in start-and-score from the Team_Dashboard. `v095-captain-account.spec.ts` becomes `v096-account.spec.ts`; `structural.ts` and `touch-targets.spec.ts` gain the new screens at both sizes.
- **Visual**: expected baseline changes, both sizes: `cloud-account-unsynced`, `cloud-conflict` (Account & sync layout and App_Nav), `teams` (grouped list). Expected unchanged: `setup`, `setup-text200`, `cloud-sign-in`, `cloud-sign-in-text200`, `score-*`, `scorebook`, `more`, `stats-season`, `cloud-scoring-elsewhere`. New (Q-25): `home-dashboard`, `team-overview` at both sizes (30 baselines). The `ci-status.sh` log is the judge; any other difference is a regression to fix.
- **Regression**: the existing quick-score, shell-recovery, export-restore, scoring, scorebook, cloud and frozen suites run unchanged.
- **Independent review**: the migration, rollback, `permissions.ts`, fake gateway permission code and the pgTAP file are reviewed by an agent that did not write them, before the PR leaves draft (release-process "Risky changes").

## Correctness Properties

Library: `fast-check` with `node:test`. Each property is one test, at least 200 runs, tagged with its property number.

### Property 1: Quota is never exceeded by creation or transfer

*For all* generated sequences of operations (grant, revoke, set quota, create team, delete team, transfer, reassign) over several accounts in the fake cloud, every successful create or incoming transfer happens only when the account is an active League Admin and its Owned_Count before the operation is below its Team_Quota, and every refused one changes nothing.

**Validates: Requirements 3.4, 3.5, 4.1, 4.2, 4.3, 6.6, 8.4**

### Property 2: One Owner who is always a Captain

*For all* generated sequences of operations including role changes, member removals, invitations, transfers, reassignments and revocations, every non-deleted team has exactly one Owner, that Owner holds the Captain role in it, and `created_by` equals its value at creation.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 6.2, 6.3**

### Property 3: Ownership changes preserve team data

*For all* teams with generated rosters, lineups, scheduled games, games and memberships, a successful transfer or reassignment leaves the team's data identical except `owned_by` and the recipient's membership, and no operation in the sequences of Property 1 creates, removes or renames a Roster_Player.

**Validates: Requirements 6.4, 7.3, 8.1, 8.2, 9.7**

### Property 4: Revocation and quota changes never remove teams

*For all* generated sequences, revoking League Admin or lowering a quota leaves every team's Owner and every membership unchanged, and the affected account keeps the Owner actions on its teams.

**Validates: Requirements 3.6, 8.1, 8.2, 8.3**

### Property 5: Client capabilities equal server decisions

*For all* generated (Team_Role or none, isOwner, isLeagueAdmin, isAppAdmin, action) tuples, `teamCapabilities` allows the action exactly when the fake cloud accepts it, and the fake cloud accepts it exactly when the permission matrix allows it.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 10.2, 10.3, 19.6**

### Property 6: Isolation across teams

*For all* generated accounts with different roles in several teams, every read returns only teams where the account is a member, and every write to a team where the account is not a member is refused without change.

**Validates: Requirements 10.1, 10.4**

### Property 7: Admin functions refuse non-admins

*For all* generated non-App-Admin callers and every App Admin function with generated arguments, the result is `FORBIDDEN` and the cloud state is unchanged.

**Validates: Requirements 2.8**

### Property 8: Landing and navigation choice

*For all* generated hashes (valid, invalid, game and team routes) and flags (signed in, game open, basics present), `resolveAppRoute` returns a valid route, a bare hash with a game open returns `game/score`, a bare hash without a game returns `home`, and `navFor` returns `game` for every game route, `app` only when signed in on Home, Teams, team, Stats, Account or Rules, and `null` otherwise.

**Validates: Requirements 15.1, 15.2, 15.3, 16.1, 16.2, 16.3, 16.4**

### Property 9: Primary action follows state and permission

*For all* generated team states (open game, plans with or without lineups and dates, Final games) and capability sets, `primaryTeamAction` returns the first applicable action in the priority list, never returns an action whose capability is false, and returns only `summary` or none for a Viewer.

**Validates: Requirements 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7**

### Property 10: Home sections are bounded and ordered

*For all* generated libraries and scheduled plans, `homeSections` returns at most 5 upcoming games in ascending date and time order, every non-Final game on the device, and at most 5 Final games in descending date order.

**Validates: Requirements 17.1, 17.2, 17.3**

Criteria not covered by properties are covered by the example, integration and browser tests above (for example 4.4 and 6.8 by the real-stack concurrency contract case, 11.x by pgTAP, 12–14, 18 and 20 by browser and visual suites).

## Migration plan, security and rollback

1. Take a backup of development with `scripts/ops/pull-backups.sh` before the dev deploy.
2. The deploy workflow applies the migration before the site (D-14 flow); the backfill runs inside the migration transaction and prints its summary (`needs_review` ids) with `raise notice`.
3. Old v0.9.5 devices keep working through the wrapper RPCs. A non-Owner Captain on an old device who tries to delete the team or invite a Captain gets `FORBIDDEN` (Q-23, as D-33).
4. Security review points: no new grants on tables; `league_admins` read-only own row; every new function `security definer` with empty `search_path`; lock order team → membership → account (table above); App Admin lists return metadata only.
5. Rollback: `supabase/rollback/v096_rollback.sql`, tested in CI on the throw-away stack.

## Future architecture (v2.0) migration path

v0.9.6 deliberately stops at app-level authority. The path to formal leagues, without moving team data:

1. Add `public.leagues (id, name, …)` and a nullable `teams.league_id`.
2. Add `public.league_memberships (league_id, user_id, role)`; seed one row per active `league_admins` row once a league exists, and move `team_quota` to a per-league allocation if needed. `league_admins` stays as the app-level eligibility list or is retired after the copy.
3. Teams join a league by setting `league_id`; `owned_by`, `created_by`, memberships, games and events are untouched, so history stays true.
4. League-scoped admin checks become `private.is_league_admin_of(league_id, uid)`; team-role checks (`has_team_role`) are unchanged. League standings read the official league score, which stays separate from team scorebooks (invariant 4).

Limitations of v0.9.6: League Admin is global (no isolation between leagues); quotas are per account, not per league; there is no shared schedule across teams; the App Admin sees ownership metadata for every team; Owner status is visible only as "you own this team".

## Steering update (after approval)

New always-included `.kiro/steering/authorization.md` states: account level (App Admin, League Admin, Standard User), team level (Captain = DB `owner`, Co-Captain, Scorer, Viewer), the Owner rules, the permission matrix, "the Server decides; `permissions.ts` only mirrors", and the v2.0 boundary. `agents.md` invariant 5 points to it; `docs/cloud/database.md` documents the new table, column, functions and rollback.

## Risks

| Risk | Mitigation |
|---|---|
| Existing non-Owner Captains lose delete and Captain management (Q-17) | Explicit approval; App Admin can reassign ownership; release note |
| Backfill picks an unexpected Owner | Deterministic rule, `needs_review` list, App Admin reassignment |
| `App.tsx` (905 lines) routing regressions | New screens in new components; pure route functions with property tests; existing navigation suites unchanged |
| Deadlock between ownership, membership and account paths | One global lock order (team → membership → `league_admins`) covering functions, triggers and the `auth.users` cascade; real-stack race tests |
| Baseline churn | Expected list above; only those screens are approved |
| Contract helper relied on `can_create_teams` | Helper switched to App Admin grant in the same commit as the migration |
