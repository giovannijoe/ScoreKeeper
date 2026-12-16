-- ScoreKeeper v0.9.5 · 1 of 1: scheduled games (SK-10) and Captain-account administration (B-109).
--
-- Additive. No existing row is rewritten and no existing function signature changes:
--   * public.scheduled_games: prepared games with their own lineup, bench and not-attending ids.
--   * public.captain_account_requests: a signed-in account asks an App Admin for the Captain-account capability.
--   * public.save_scheduled_game / public.start_scheduled_game: Captain/Co-Captain prepare; Scorer+ starts.
--     start_scheduled_game calls public.create_game with its existing signature: adding an overload would make
--     the existing three-argument call ambiguous. An offline start may retry the same plan and game id safely.
--   * private.is_app_admin(uuid): app_metadata.is_app_admin. The first App Admin is bootstrapped per environment
--     in SQL (dev: diamond.scorekeeper@gmail.com); the application never names an administrator.
--   * request_captain_account / captain_account_request_status / admin_* functions replace the grant/revoke SQL
--     from v0.9.2. Revocation clears BOTH sources, because private.is_team_admin ORs them.
--   * game_events, game_event_ids, games.config and frozen formats are untouched.
--
-- Apply this migration BEFORE a site that offers scheduling or Captain-account requests.
--
-- Rollback (by hand, only if needed): drop the new public functions, private.require_app_admin and
-- private.is_app_admin, then drop public.captain_account_requests and public.scheduled_games. Existing games,
-- teams, profiles and memberships need no rollback.

-- ---------------------------------------------------------------------------------------------
-- Scheduled games
-- ---------------------------------------------------------------------------------------------
create table public.scheduled_games (
  team_id         text not null references public.teams (id) on delete cascade,
  plan_id         text not null check (btrim(plan_id) <> '' and char_length(plan_id) <= 100),
  opponent        text not null check (btrim(opponent) <> '' and char_length(opponent) <= 100),
  game_date       text not null check (game_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  game_time       text not null default '' check (game_time = '' or game_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  side            text not null check (side in ('away', 'home')),
  profile_id      text not null check (btrim(profile_id) <> '' and char_length(profile_id) <= 100),
  profile_version integer not null check (profile_version between 1 and 100000),
  lineup          text[] not null default '{}' check (cardinality(lineup) <= 60),
  bench           text[] not null default '{}' check (cardinality(bench) <= 60),
  not_attending   text[] not null default '{}' check (cardinality(not_attending) <= 60),
  status          text not null default 'scheduled' check (status in ('scheduled', 'started')),
  started_game_id text references public.games (id),
  row_version     bigint not null default 1 check (row_version >= 1),
  created_by      uuid not null,
  created_at      timestamptz not null default now(),
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  primary key (team_id, plan_id),
  constraint scheduled_games_started_link check (
    (status = 'scheduled' and started_game_id is null) or
    (status = 'started' and started_game_id is not null)
  )
);
create index scheduled_games_team_idx on public.scheduled_games (team_id, game_date, game_time);
comment on table public.scheduled_games is 'Prepared games (SK-10). Metadata only; the active play log is a separate public.games row once started.';

alter table public.scheduled_games enable row level security;
create policy scheduled_games_select on public.scheduled_games for select to authenticated
  using (private.has_team_role(team_id, 'viewer'));
grant select on public.scheduled_games to authenticated;

-- Captain or Co-Captain creates, edits or cancels a prepared game. p_expected_row_version 0 creates.
create function public.save_scheduled_game(
  p_team_id text, p_plan_id text, p_expected_row_version bigint,
  p_opponent text, p_game_date text, p_game_time text, p_side text,
  p_profile_id text, p_profile_version integer,
  p_lineup jsonb, p_bench jsonb, p_not_attending jsonb,
  p_deleted boolean default false, p_mutation_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_prior jsonb;
  v_row public.scheduled_games%rowtype;
  v_current bigint;
  v_lineup text[] := private.text_array(p_lineup, 'lineup', 60);
  v_bench text[] := private.text_array(p_bench, 'bench', 60);
  v_out text[] := private.text_array(p_not_attending, 'not attending', 60);
begin
  perform private.require_role(p_team_id, 'co_captain');
  v_prior := private.mutation_result(v_uid, p_mutation_id, 'save_scheduled_game');
  if v_prior is not null then return v_prior; end if;
  if p_plan_id is null or btrim(p_plan_id) = '' or char_length(p_plan_id) > 100 then perform private.invalid('plan id'); end if;
  if p_opponent is null or btrim(p_opponent) = '' or char_length(btrim(p_opponent)) > 100 then perform private.invalid('opponent'); end if;
  if p_game_date is null or p_game_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then perform private.invalid('game date'); end if;
  if p_game_time is null or (p_game_time <> '' and p_game_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then perform private.invalid('game time'); end if;
  if p_side is null or p_side not in ('away', 'home') then perform private.invalid('side'); end if;
  if p_profile_id is null or btrim(p_profile_id) = '' or char_length(p_profile_id) > 100 then perform private.invalid('profile id'); end if;
  if p_profile_version is null or p_profile_version not between 1 and 100000 then perform private.invalid('profile version'); end if;
  if cardinality(v_lineup) <> (select count(distinct x) from unnest(v_lineup) x)
     or cardinality(v_bench) <> (select count(distinct x) from unnest(v_bench) x)
     or cardinality(v_out) <> (select count(distinct x) from unnest(v_out) x)
     or v_lineup && v_bench or v_lineup && v_out or v_bench && v_out then
    perform private.invalid('a player appears twice in the scheduled lineup');
  end if;
  perform 1 from public.teams where id = p_team_id for update;
  select * into v_row from public.scheduled_games where team_id = p_team_id and plan_id = p_plan_id for update;
  v_current := coalesce(v_row.row_version, 0);
  if p_expected_row_version is distinct from v_current then
    return jsonb_build_object('ok', false, 'code', 'ROW_VERSION_CONFLICT', 'row_version', v_current);
  end if;
  if v_row.status = 'started' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_STARTED', 'started_game_id', v_row.started_game_id, 'row_version', v_current);
  end if;
  if v_current = 0 and p_deleted then perform private.invalid('a new scheduled game cannot start deleted'); end if;
  if v_current = 0 and (select count(*) from public.scheduled_games where team_id = p_team_id) >= 200 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 200 scheduled games per team');
  end if;
  insert into public.scheduled_games as s
    (team_id, plan_id, opponent, game_date, game_time, side, profile_id, profile_version,
     lineup, bench, not_attending, status, started_game_id, row_version, created_by, created_at,
     updated_by, updated_at, deleted_at)
  values
    (p_team_id, p_plan_id, btrim(p_opponent), p_game_date, p_game_time, p_side, p_profile_id, p_profile_version,
     v_lineup, v_bench, v_out, 'scheduled', null, 1, v_uid, now(), v_uid, now(), null)
  on conflict (team_id, plan_id) do update set
    opponent = excluded.opponent, game_date = excluded.game_date, game_time = excluded.game_time,
    side = excluded.side, profile_id = excluded.profile_id, profile_version = excluded.profile_version,
    lineup = excluded.lineup, bench = excluded.bench, not_attending = excluded.not_attending,
    row_version = s.row_version + 1, updated_by = v_uid, updated_at = now(),
    deleted_at = case when p_deleted then coalesce(s.deleted_at, now()) else null end
  returning * into v_row;
  perform private.audit(p_team_id, 'schedule.save', p_plan_id,
    jsonb_build_object('row_version', v_row.row_version, 'deleted', p_deleted));
  return private.remember_mutation(v_uid, p_mutation_id, 'save_scheduled_game',
    jsonb_build_object('ok', true, 'row_version', v_row.row_version, 'status', v_row.status,
                       'deleted_at', v_row.deleted_at, 'started_game_id', v_row.started_game_id));
end $$;

-- Scorer or above starts a prepared game. The plan row is locked so two devices cannot create two games from it.
-- p_config must carry the plan's opponent, date and side; its lineup may differ (last-minute changes stay game-only).
-- An offline retry with the same p_config id returns the existing game only when the plan metadata and the canonical
-- config hash match. The retry branch never calls create_game, so it cannot create or alter a game.
create function public.start_scheduled_game(
  p_team_id text, p_plan_id text, p_device_id text, p_config jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_plan public.scheduled_games%rowtype;
  v_game public.games%rowtype;
  v_result jsonb;
  v_game_id text;
  v_hash text;
begin
  perform private.require_role(p_team_id, 'scorer');
  if p_device_id is null or btrim(p_device_id) = '' or char_length(p_device_id) > 100 then perform private.invalid('device id'); end if;
  if p_config is null or jsonb_typeof(p_config) <> 'object' then perform private.invalid('config'); end if;
  v_game_id := p_config ->> 'id';
  if not private.is_id(p_config -> 'id') then perform private.invalid('game id'); end if;
  perform 1 from public.teams where id = p_team_id for update;
  select * into v_plan from public.scheduled_games where team_id = p_team_id and plan_id = p_plan_id for update;
  if v_plan.plan_id is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  if v_plan.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'PLAN_CANCELLED');
  end if;
  if v_plan.status = 'started' then
    select * into v_game from public.games where id = v_plan.started_game_id;
    if v_plan.started_game_id = v_game_id and v_game.id is not null then
      -- Same plan and game id: this is an offline retry, not a second start. The prepared metadata and the
      -- immutable config must match; a different config under the same id is ID_TAKEN and writes nothing.
      if p_config ->> 'opponent' is distinct from v_plan.opponent
         or p_config ->> 'date' is distinct from v_plan.game_date
         or p_config ->> 'side' is distinct from v_plan.side then
        perform private.invalid('scheduled opponent, date and side must match the plan');
      end if;
      v_hash := private.sha256_hex(private.canonical_json(p_config));
      if v_game.config_hash is distinct from v_hash then
        return jsonb_build_object('ok', false, 'code', 'ID_TAKEN');
      end if;
      return jsonb_build_object('ok', true, 'created', false, 'config_hash', v_hash,
                                'already_started', true, 'plan_id', p_plan_id,
                                'plan_row_version', v_plan.row_version) || private.game_state(v_game);
    end if;
    return jsonb_build_object('ok', false, 'code', 'PLAN_ALREADY_STARTED', 'plan_id', p_plan_id,
                              'started_game_id', v_plan.started_game_id,
                              'game', case when v_game.id is null then null else private.game_state(v_game) end);
  end if;
  if p_config ->> 'opponent' is distinct from v_plan.opponent
     or p_config ->> 'date' is distinct from v_plan.game_date
     or p_config ->> 'side' is distinct from v_plan.side then
    perform private.invalid('scheduled opponent, date and side must match the plan');
  end if;
  v_result := public.create_game(p_team_id, p_config, p_device_id);
  if not coalesce((v_result ->> 'ok')::boolean, false) then return v_result; end if;
  update public.scheduled_games
     set status = 'started', started_game_id = v_game_id, row_version = row_version + 1,
         updated_by = v_uid, updated_at = now()
   where team_id = p_team_id and plan_id = p_plan_id
   returning * into v_plan;
  perform private.audit(p_team_id, 'schedule.start', p_plan_id, jsonb_build_object('game_id', v_game_id));
  return v_result || jsonb_build_object('already_started', false, 'plan_id', p_plan_id,
                                       'plan_row_version', v_plan.row_version);
end $$;

revoke all on function public.save_scheduled_game(text, text, bigint, text, text, text, text, text, integer, jsonb, jsonb, jsonb, boolean, uuid) from public, anon, authenticated, service_role;
revoke all on function public.start_scheduled_game(text, text, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function
  public.save_scheduled_game(text, text, bigint, text, text, text, text, text, integer, jsonb, jsonb, jsonb, boolean, uuid),
  public.start_scheduled_game(text, text, text, jsonb)
to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Captain-account administration (B-109)
-- ---------------------------------------------------------------------------------------------
create table public.captain_account_requests (
  id          bigint generated always as identity primary key,
  user_id     uuid not null,
  email       text not null check (email = lower(btrim(email)) and char_length(email) <= 254),
  note        text not null default '' check (char_length(note) <= 500),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid,
  constraint captain_account_request_decided check (
    (status = 'pending' and decided_at is null and decided_by is null) or
    (status <> 'pending' and decided_at is not null and decided_by is not null)
  )
);
create unique index captain_account_one_pending_idx on public.captain_account_requests (user_id) where status = 'pending';
create index captain_account_requests_status_idx on public.captain_account_requests (status, created_at);
comment on table public.captain_account_requests is 'B-109: request to create teams. It gives no team membership or role.';

alter table public.captain_account_requests enable row level security;
create policy captain_account_requests_select on public.captain_account_requests for select to authenticated
  using (user_id = auth.uid());
grant select on public.captain_account_requests to authenticated;

-- App Administrator: environment-bootstrap only. Team Captain is deliberately not enough.
create function private.is_app_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
     where u.id = p_uid and coalesce(u.raw_app_meta_data ->> 'is_app_admin', '') = 'true'
  )
$$;
revoke all on function private.is_app_admin(uuid) from public, anon, authenticated, service_role;

create function private.require_app_admin() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not private.is_app_admin(v_uid) then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  return v_uid;
end $$;
revoke all on function private.require_app_admin() from public, anon, authenticated, service_role;

-- The signed-in account asks for the capability. Repeating while pending is idempotent.
create function public.request_captain_account(p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_email text;
  v_row public.captain_account_requests%rowtype;
begin
  if p_note is null or char_length(p_note) > 500 then perform private.invalid('note'); end if;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid;
  if v_email is null or v_email = '' then perform private.invalid('account email'); end if;
  if private.is_captain_account(v_uid) then
    return jsonb_build_object('ok', true, 'status', 'approved', 'already_captain_account', true);
  end if;
  select * into v_row from public.captain_account_requests where user_id = v_uid and status = 'pending' for update;
  if v_row.id is not null then
    return jsonb_build_object('ok', true, 'request_id', v_row.id, 'status', v_row.status, 'created_at', v_row.created_at);
  end if;
  -- A concurrent request can win the partial unique index between the check above and this insert.
  -- The loser reads the winner's pending row instead of raising a unique violation.
  begin
    insert into public.captain_account_requests (user_id, email, note)
    values (v_uid, v_email, btrim(p_note))
    returning * into v_row;
  exception when unique_violation then
    select * into v_row from public.captain_account_requests
     where user_id = v_uid and status = 'pending'
     order by created_at desc, id desc limit 1;
    if v_row.id is null then raise; end if;
  end;
  return jsonb_build_object('ok', true, 'request_id', v_row.id, 'status', v_row.status, 'created_at', v_row.created_at);
end $$;

create function public.captain_account_request_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_row public.captain_account_requests%rowtype;
begin
  select * into v_row from public.captain_account_requests
   where user_id = v_uid order by created_at desc, id desc limit 1;
  if v_row.id is null then
    return jsonb_build_object('ok', true, 'status', 'none', 'is_captain_account', private.is_captain_account(v_uid),
                              'is_app_admin', private.is_app_admin(v_uid));
  end if;
  return jsonb_build_object('ok', true, 'request_id', v_row.id, 'status', v_row.status, 'note', v_row.note,
                            'created_at', v_row.created_at, 'decided_at', v_row.decided_at,
                            'is_captain_account', private.is_captain_account(v_uid),
                            'is_app_admin', private.is_app_admin(v_uid));
end $$;

-- App Admin: every pending/decided request with the account email, newest first, plus whether it is a Captain account.
create function public.admin_list_captain_account_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_app_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'request_id', r.id, 'user_id', r.user_id, 'email', r.email, 'note', r.note, 'status', r.status,
      'created_at', r.created_at, 'decided_at', r.decided_at,
      'is_captain_account', private.is_captain_account(r.user_id)
    ) order by (r.status = 'pending') desc, r.created_at desc, r.id desc)
    from public.captain_account_requests r), '[]'::jsonb);
end $$;

-- One decision. Approval grants the Captain-account capability in the same transaction. A decline only decides
-- the request: it never touches can_create_teams or the allowlist, so it cannot undo an independent grant.
create function public.admin_decide_captain_account_request(p_request_id bigint, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_app_admin();
  v_row public.captain_account_requests%rowtype;
begin
  if p_request_id is null or p_approve is null then perform private.invalid('request decision'); end if;
  select * into v_row from public.captain_account_requests where id = p_request_id for update;
  if v_row.id is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_DECIDED', 'status', v_row.status);
  end if;
  if p_approve then
    update auth.users
       set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('can_create_teams', true)
     where id = v_row.user_id;
    delete from private.signup_allowlist where email = v_row.email;
  end if;
  update public.captain_account_requests
     set status = case when p_approve then 'approved' else 'declined' end,
         decided_at = now(), decided_by = v_uid
   where id = v_row.id
   returning * into v_row;
  perform private.audit(null,
    case when p_approve then 'captain_account.approve' else 'captain_account.decline' end,
    v_row.id::text, jsonb_build_object('email', v_row.email, 'request_id', v_row.id));
  return jsonb_build_object('ok', true, 'request_id', v_row.id, 'status', v_row.status,
                            'is_captain_account', private.is_captain_account(v_row.user_id));
end $$;

-- App Admin grants or revokes an existing signed-in account by email (today's SQL, now audited).
create function public.admin_set_captain_account(p_email text, p_grant boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_app_admin();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_target uuid;
begin
  if p_grant is null then perform private.invalid('decision'); end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254 then perform private.invalid('email'); end if;
  select id into v_target from auth.users where lower(btrim(email)) = v_email;
  if v_target is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('can_create_teams', p_grant)
   where id = v_target;
  -- Both sources are ORed by private.is_team_admin: leaving an allowlist row would not revoke.
  delete from private.signup_allowlist where email = v_email;
  update public.captain_account_requests
     set status = case when p_grant then 'approved' else 'declined' end,
         decided_at = now(), decided_by = v_uid
   where user_id = v_target and status = 'pending';
  perform private.audit(null,
    case when p_grant then 'captain_account.grant' else 'captain_account.revoke' end,
    v_email, jsonb_build_object('email', v_email));
  return jsonb_build_object('ok', true, 'user_id', v_target, 'email', v_email,
                            'is_captain_account', private.is_captain_account(v_target));
end $$;

revoke all on function public.request_captain_account(text) from public, anon, authenticated, service_role;
revoke all on function public.captain_account_request_status() from public, anon, authenticated, service_role;
revoke all on function public.admin_list_captain_account_requests() from public, anon, authenticated, service_role;
revoke all on function public.admin_decide_captain_account_request(bigint, boolean) from public, anon, authenticated, service_role;
revoke all on function public.admin_set_captain_account(text, boolean) from public, anon, authenticated, service_role;
grant execute on function
  public.request_captain_account(text),
  public.captain_account_request_status(),
  public.admin_list_captain_account_requests(),
  public.admin_decide_captain_account_request(bigint, boolean),
  public.admin_set_captain_account(text, boolean)
to authenticated;