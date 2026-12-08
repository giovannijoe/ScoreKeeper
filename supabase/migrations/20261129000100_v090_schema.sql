-- ScoreKeeper v0.9.0 · Milestone 2 · 1 of 3: schema, privileges and Row Level Security.
--
-- Rules (architecture plan, sections 4, 8 and 11):
--   * Every table lives in `public` with RLS enabled. Clients (role `authenticated`) may only SELECT,
--     and RLS limits every SELECT to the teams the caller belongs to.
--   * No client role has INSERT, UPDATE or DELETE on any table. Every write goes through a
--     SECURITY DEFINER function (migration 2) that checks the caller's role itself.
--   * `anon` (signed-out) gets nothing at all. `service_role` gets nothing either: no component of
--     ScoreKeeper uses a secret key.
--   * Helpers live in the non-exposed `private` schema.
--   * Statistics are never stored: clients replay the event log with the real engine.
--
-- Deferred by decision (no data import in v0.9.0, D14): archive_entries, migration_receipts,
-- game_player_links and the season-identity switch.

-- ---------------------------------------------------------------------------------------------
-- Privilege baseline. Supabase grants new objects in `public` to anon/authenticated/service_role
-- on some versions and not on others; make it explicit and identical everywhere.
-- ---------------------------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated, service_role;

-- Per-schema defaults (Supabase grants these per schema to anon/authenticated/service_role) ...
alter default privileges in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges in schema public revoke all on functions from anon, authenticated, service_role;
-- PostgreSQL also gives EXECUTE on every new function to PUBLIC. That global default is left alone
-- (extensions such as pgTAP rely on it); instead every migration revokes and grants explicitly, and
-- a database test fails if any function in public or private is executable by anon or PUBLIC.

-- ---------------------------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------------------------

create table public.teams (
  id             text primary key check (btrim(id) <> '' and char_length(id) <= 100),
  name           text not null check (btrim(name) <> '' and char_length(name) <= 100),
  player_order   text[] not null default '{}' check (cardinality(player_order) <= 60),
  default_lineup jsonb check (default_lineup is null or (jsonb_typeof(default_lineup) = 'object' and octet_length(default_lineup::text) <= 16384)),
  row_version    bigint not null default 1 check (row_version >= 1),
  created_by     uuid not null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  updated_by     uuid,
  deleted_at     timestamptz,
  deleted_by     uuid
);
comment on table public.teams is 'A team. id = the app''s local teamId. Soft delete only (deleted_at).';

create table public.team_members (
  team_id    text not null references public.teams (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('owner', 'scorer', 'viewer')),
  invited_by uuid,
  joined_at  timestamptz not null default now(),
  primary key (team_id, user_id)
);
create index team_members_user_idx on public.team_members (user_id);

create table public.team_invitations (
  id          uuid primary key default gen_random_uuid(),
  team_id     text not null references public.teams (id) on delete cascade,
  email       text not null check (email = lower(btrim(email)) and char_length(email) between 3 and 254 and email like '%_@_%'),
  role        text not null check (role in ('owner', 'scorer', 'viewer')),
  code_hash   text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  expires_at  timestamptz not null,
  created_by  uuid not null,
  created_at  timestamptz not null default now(),
  accepted_by uuid,
  accepted_at timestamptz,
  revoked_at  timestamptz
);
comment on column public.team_invitations.code_hash is 'SHA-256 (hex) of the one-time code. The code itself is never stored.';
-- At most one open invitation per team and email (a new one revokes the old one).
create unique index team_invitations_one_open_idx on public.team_invitations (team_id, email)
  where accepted_at is null and revoked_at is null;
create index team_invitations_email_idx on public.team_invitations (email) where accepted_at is null and revoked_at is null;

create table public.team_players (
  team_id     text not null references public.teams (id) on delete cascade,
  player_id   text not null check (btrim(player_id) <> '' and char_length(player_id) <= 100),
  name        text not null check (char_length(name) <= 100),
  number      text not null default '' check (char_length(number) <= 12),
  category    text check (category in ('M', 'F')),
  active      boolean not null default true,
  removed_at  timestamptz,
  row_version bigint not null default 1 check (row_version >= 1),
  updated_at  timestamptz not null default now(),
  updated_by  uuid,
  primary key (team_id, player_id)
);
comment on table public.team_players is 'Stable player identity = player_id (the roster id). Never re-keyed; removal is soft.';

create table public.lineup_presets (
  team_id     text not null references public.teams (id) on delete cascade,
  preset_id   text not null check (btrim(preset_id) <> '' and char_length(preset_id) <= 100),
  name        text not null check (btrim(name) <> '' and char_length(name) <= 100),
  lineup      text[] not null default '{}' check (cardinality(lineup) <= 60),
  bench       text[] not null default '{}' check (cardinality(bench) <= 60),
  row_version bigint not null default 1 check (row_version >= 1),
  updated_at  timestamptz not null default now(),
  updated_by  uuid,
  deleted_at  timestamptz,
  primary key (team_id, preset_id)
);

create table public.league_profiles (
  team_id      text not null references public.teams (id) on delete cascade,
  profile_id   text not null check (btrim(profile_id) <> '' and char_length(profile_id) <= 100),
  version      integer not null check (version between 1 and 100000),
  body         jsonb not null check (jsonb_typeof(body) = 'object' and octet_length(body::text) <= 65536),
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  created_by   uuid not null,
  created_at   timestamptz not null default now(),
  primary key (team_id, profile_id, version)
);
comment on table public.league_profiles is 'Insert-only, like the local profile store. body = the LeagueProfile verbatim.';

create table public.games (
  id               text primary key check (btrim(id) <> '' and char_length(id) <= 100),
  team_id          text not null references public.teams (id) on delete cascade,
  schema_version   integer not null check (schema_version = 4),
  engine           text not null check (engine = 'diamond-v4'),
  config           jsonb not null check (jsonb_typeof(config) = 'object'),
  config_hash      text not null check (config_hash ~ '^[0-9a-f]{64}$'),
  version          integer not null default 0 check (version between 0 and 10000),
  head_hash        text not null check (head_hash ~ '^[0-9a-f]{64}$'),
  active_stack     text[] not null default '{}',
  -- Display summary: client-reported, display only. Statistics always come from replay.
  game_date        text,
  opponent         text,
  side             text,
  status           text not null default 'active' check (status in ('active', 'complete')),
  us               integer check (us between 0 and 999),
  them             integer check (them between 0 and 999),
  result           text check (result in ('W', 'L', 'T')),
  -- One official scorer per game.
  scorer_user_id   uuid,
  scorer_device_id text check (scorer_device_id is null or (btrim(scorer_device_id) <> '' and char_length(scorer_device_id) <= 100)),
  authority_epoch  integer not null default 1 check (authority_epoch >= 1),
  created_by       uuid not null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  discarded_at     timestamptz,
  discarded_by     uuid
);
create index games_team_idx on public.games (team_id);
comment on column public.games.head_hash is 'Chain hash of the whole log: config_hash at version 0, then sha256(prev || '':'' || payload_hash).';
comment on column public.games.active_stack is 'Ids of the active (not undone) top-level events, oldest first. Used to enforce the engine''s undo rule.';

create table public.game_events (
  game_id      text not null references public.games (id) on delete cascade,
  seq          integer not null check (seq between 1 and 10000),
  team_id      text not null,
  event_id     text not null,
  at           text not null,
  action       jsonb not null check (jsonb_typeof(action) = 'object'),
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  chain_hash   text not null check (chain_hash ~ '^[0-9a-f]{64}$'),
  device_id    text not null,
  created_by   uuid not null,
  received_at  timestamptz not null default now(),
  primary key (game_id, seq),
  unique (game_id, event_id)
);
create index game_events_team_idx on public.game_events (team_id);

-- Every id a game has used, including group children and undone events: the engine's uniqueness rule.
create table public.game_event_ids (
  game_id text not null references public.games (id) on delete cascade,
  id      text not null,
  primary key (game_id, id)
);

-- Idempotency for record writes (team, players, presets). Purged after 30 days inside the write functions.
create table public.client_mutations (
  user_id     uuid not null,
  mutation_id uuid not null,
  fn          text not null,
  result      jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (user_id, mutation_id)
);

create table public.audit_log (
  id      bigint generated always as identity primary key,
  team_id text,
  actor   uuid,
  action  text not null,
  target  text,
  details jsonb not null default '{}'::jsonb,
  at      timestamptz not null default now()
);
create index audit_log_team_idx on public.audit_log (team_id, at);
comment on table public.audit_log is 'Written only by functions: membership, invitations, authority changes, discards, team deletion. Not capped.';

create table public.client_error_reports (
  id          bigint generated always as identity primary key,
  user_id     uuid not null,
  app_version text not null check (char_length(app_version) <= 20),
  kind        text not null check (char_length(kind) <= 50),
  message     text not null check (char_length(message) <= 500),
  at          timestamptz not null default now()
);
create index client_error_reports_user_idx on public.client_error_reports (user_id, at);
comment on table public.client_error_reports is 'Row-capped (newest 2,000 kept), 20 per user per hour. No game content.';

-- Private tables: never visible to any client role.
create table private.signup_allowlist (
  email    text primary key check (email = lower(btrim(email))),
  note     text,
  added_at timestamptz not null default now()
);
comment on table private.signup_allowlist is 'Bootstrap sign-up list (the first owner). Edited only in the SQL editor.';

create table private.rate_events (
  user_id uuid not null,
  kind    text not null,
  at      timestamptz not null default now()
);
create index rate_events_idx on private.rate_events (user_id, kind, at);

-- ---------------------------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------------------------

-- A game's config is immutable, and so is its team.
create function private.games_guard_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.config is distinct from old.config or new.config_hash is distinct from old.config_hash
     or new.team_id is distinct from old.team_id or new.id is distinct from old.id then
    raise exception 'IMMUTABLE: a game''s config and team never change' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger games_guard_immutable before update on public.games
  for each row execute function private.games_guard_immutable();

-- Play logs and profiles are append-only / insert-only. The only exception is an administrator purging
-- a whole game or team (runbook): rows may disappear together with their parent row (cascade).
create function private.reject_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Nested per table: PL/pgSQL resolves every old.<column> in an IF before evaluating it.
  if tg_op = 'DELETE' then
    if tg_table_name in ('game_events', 'game_event_ids') then
      if not exists (select 1 from public.games g where g.id = old.game_id) then
        return old;
      end if;
    elsif tg_table_name = 'league_profiles' then
      if not exists (select 1 from public.teams t where t.id = old.team_id) then
        return old;
      end if;
    end if;
  end if;
  raise exception 'APPEND_ONLY: % rows are never updated or deleted', tg_table_name using errcode = '55000';
end $$;
create trigger game_events_append_only before update or delete on public.game_events
  for each row execute function private.reject_change();
create trigger game_event_ids_append_only before update or delete on public.game_event_ids
  for each row execute function private.reject_change();
create trigger league_profiles_insert_only before update or delete on public.league_profiles
  for each row execute function private.reject_change();

-- A live team always keeps at least one owner. Owner changes are serialized on the team row, so two
-- owners demoting or removing each other concurrently cannot leave the team ownerless. A soft-deleted or
-- purged team does not block (so an account can still be deleted after its team was deleted).
create function private.keep_one_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    perform 1 from public.teams t where t.id = old.team_id for update;
    if exists (select 1 from public.teams t where t.id = old.team_id and t.deleted_at is null)
       and not exists (select 1 from public.team_members m
                       where m.team_id = old.team_id and m.role = 'owner' and m.user_id <> old.user_id) then
      raise exception 'LAST_OWNER: a team needs at least one owner' using errcode = '55000';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger team_members_keep_one_owner before update or delete on public.team_members
  for each row execute function private.keep_one_owner();

-- ---------------------------------------------------------------------------------------------
-- Read helper used by every RLS policy
-- ---------------------------------------------------------------------------------------------
create function private.role_rank(p_role text) returns integer
language sql immutable set search_path = '' as $$
  select case p_role when 'viewer' then 1 when 'scorer' then 2 when 'owner' then 3 else 0 end
$$;

-- True when the signed-in caller is a member of a live (not deleted) team with at least p_min_role.
create function private.has_team_role(p_team_id text, p_min_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.team_members m
    join public.teams t on t.id = m.team_id
    where m.team_id = p_team_id
      and m.user_id = (select auth.uid())
      and t.deleted_at is null
      and private.role_rank(m.role) >= private.role_rank(p_min_role)
  )
$$;

-- ---------------------------------------------------------------------------------------------
-- Row Level Security: SELECT only. No INSERT/UPDATE/DELETE policies exist, and no grants either.
-- ---------------------------------------------------------------------------------------------
alter table public.teams                enable row level security;
alter table public.team_members         enable row level security;
alter table public.team_invitations     enable row level security;
alter table public.team_players         enable row level security;
alter table public.lineup_presets       enable row level security;
alter table public.league_profiles      enable row level security;
alter table public.games                enable row level security;
alter table public.game_events          enable row level security;
alter table public.game_event_ids       enable row level security;
alter table public.client_mutations     enable row level security;
alter table public.audit_log            enable row level security;
alter table public.client_error_reports enable row level security;
alter table private.signup_allowlist    enable row level security;
alter table private.rate_events         enable row level security;

create policy teams_select on public.teams for select to authenticated
  using (deleted_at is null and private.has_team_role(id, 'viewer'));
create policy team_members_select on public.team_members for select to authenticated
  using (private.has_team_role(team_id, 'viewer'));
create policy team_invitations_select on public.team_invitations for select to authenticated
  using (private.has_team_role(team_id, 'owner'));
create policy team_players_select on public.team_players for select to authenticated
  using (private.has_team_role(team_id, 'viewer'));
create policy lineup_presets_select on public.lineup_presets for select to authenticated
  using (private.has_team_role(team_id, 'viewer'));
create policy league_profiles_select on public.league_profiles for select to authenticated
  using (private.has_team_role(team_id, 'viewer'));
create policy games_select on public.games for select to authenticated
  using (private.has_team_role(team_id, 'viewer'));
create policy game_events_select on public.game_events for select to authenticated
  using (private.has_team_role(team_id, 'viewer'));
create policy audit_log_select on public.audit_log for select to authenticated
  using (team_id is not null and private.has_team_role(team_id, 'owner'));
-- game_event_ids, client_mutations, client_error_reports and the private tables: no policy = no rows.

-- ---------------------------------------------------------------------------------------------
-- Grants: authenticated may read (RLS-filtered). Nothing else, for anyone.
-- ---------------------------------------------------------------------------------------------
revoke all on all tables in schema public from public, anon, authenticated, service_role;
revoke all on all sequences in schema public from public, anon, authenticated, service_role;
revoke all on all tables in schema private from public, anon, authenticated, service_role;
revoke all on all sequences in schema private from public, anon, authenticated, service_role;
revoke all on all functions in schema private from public, anon, authenticated, service_role;

grant select on public.teams, public.team_members, public.team_players, public.lineup_presets,
                public.league_profiles, public.games, public.game_events, public.audit_log
  to authenticated;
-- Owners may list invitations, but never the code hash.
grant select (id, team_id, email, role, expires_at, created_by, created_at, accepted_by, accepted_at, revoked_at)
  on public.team_invitations to authenticated;

-- RLS policies call this helper as the querying user.
grant usage on schema private to authenticated;
grant execute on function private.has_team_role(text, text) to authenticated;
grant execute on function private.role_rank(text) to authenticated;
