-- ScoreKeeper v0.9.2 · 1 of 1: team admins, invitation preview, owner-only profiles, roster status and team type.
--
-- Additive and backward compatible: a v0.9.1 device keeps working against this schema.
--   * New columns are nullable. Nothing is rewritten: a NULL roster_status means "derive it from active"
--     (active = Regular, not active = Inactive); a NULL team_type means the team has no type yet.
--   * update_team gains a trailing optional argument (p_team_type) whose default leaves the type unchanged, so the
--     six-argument call a v0.9.1 device makes still resolves.
--   * create_team now refuses people who are not team admins (code NOT_TEAM_ADMIN). A team admin is an account that is on
--     private.signup_allowlist (the first owner, today) OR has app_metadata {"can_create_teams": true}. Existing teams,
--     members and roles are untouched; an owner whose team already exists keeps it.
--   * add_profile_version needs the team's OWNER and refuses built-in profile ids (they ship with the app). No v0.9.1 code path
--     calls it.
--   * invitation_preview lets the invited person see the team and role BEFORE accepting. It never reveals anything for a code
--     that is not addressed to the caller's confirmed email, and shares the failure rate limit style of accept_invitation.
--
-- Grant a team admin (run in the SQL editor of the right project):
--   insert into private.signup_allowlist (email, note) values ('coach@example.com', 'team admin') on conflict do nothing;
--   -- or, without touching the sign-up list:
--   update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"can_create_teams": true}'::jsonb
--    where lower(email) = 'coach@example.com';
-- Revoke: delete the allowlist row and/or set "can_create_teams" to false.

alter table public.teams add column team_type text
  check (team_type is null or team_type in ('mens', 'womens', 'coed'));
comment on column public.teams.team_type is 'v0.9.2: mens, womens or coed. NULL = not set yet (nothing is inferred from the players).';

alter table public.team_players add column roster_status text
  check (roster_status is null or roster_status in ('regular', 'call_up', 'inactive'));
comment on column public.team_players.roster_status is 'v0.9.2: the player''s relationship to the team. NULL = derive from active. `active` always equals (roster_status <> inactive) when this is set.';

create function private.is_team_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
     where u.id = p_uid
       and (coalesce(u.raw_app_meta_data ->> 'can_create_teams', '') = 'true'
            or exists (select 1 from private.signup_allowlist a where a.email = lower(btrim(u.email))))
  )
$$;
revoke all on function private.is_team_admin(uuid) from public, anon, authenticated, service_role;

create function public.can_create_teams() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  return jsonb_build_object('ok', true, 'can_create_teams', private.is_team_admin(v_uid));
end $$;

create function public.invitation_preview(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_inv public.team_invitations%rowtype;
  v_email text;
  v_team_name text;
  v_role text;
begin
  if private.rate_limited(v_uid, 'invitation_preview', 10, interval '1 hour') then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  select * into v_inv from public.team_invitations i
   where p_code is not null and i.code_hash = private.sha256_hex(btrim(p_code));
  select t.name into v_team_name from public.teams t where t.id = v_inv.team_id and t.deleted_at is null;
  if v_inv.id is null or v_inv.accepted_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now()
     or v_email is null or v_inv.email <> v_email or v_team_name is null then
    insert into private.rate_events (user_id, kind) values (v_uid, 'invitation_preview');
    return jsonb_build_object('ok', false, 'code', 'INVALID_INVITATION');
  end if;
  select m.role into v_role from public.team_members m where m.team_id = v_inv.team_id and m.user_id = v_uid;
  if v_role is not null then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_MEMBER', 'team_name', v_team_name, 'role', v_role);
  end if;
  return jsonb_build_object('ok', true, 'team_name', v_team_name, 'role', v_inv.role, 'expires_at', v_inv.expires_at);
end $$;

-- create_team: unchanged except for the team-admin check (marked v0.9.2).
create or replace function public.create_team(p_team_id text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_team public.teams%rowtype;
begin
  if p_team_id is null or btrim(p_team_id) = '' or char_length(p_team_id) > 100 then perform private.invalid('team id'); end if;
  if p_name is null or btrim(p_name) = '' or char_length(p_name) > 100 then perform private.invalid('team name'); end if;
  select * into v_team from public.teams where id = p_team_id;
  if found then
    if v_team.created_by = v_uid and v_team.deleted_at is null
       and exists (select 1 from public.team_members m where m.team_id = p_team_id and m.user_id = v_uid and m.role = 'owner') then
      return jsonb_build_object('ok', true, 'created', false, 'team_id', v_team.id, 'row_version', v_team.row_version);
    end if;
    return jsonb_build_object('ok', false, 'code', 'ID_TAKEN');
  end if;
  -- v0.9.2: only a team admin creates teams. People who are invited join a team that already exists.
  if not private.is_team_admin(v_uid) then
    return jsonb_build_object('ok', false, 'code', 'NOT_TEAM_ADMIN', 'detail', 'Only a team admin can create a team. Ask the admin of an existing team to invite you.');
  end if;
  if (select count(*) from public.teams t where t.created_by = v_uid and t.deleted_at is null) >= 20 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 20 teams per account');
  end if;
  insert into public.teams (id, name, created_by, updated_by) values (p_team_id, btrim(p_name), v_uid, v_uid)
  on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'ID_TAKEN');   -- lost a creation race; the client re-reads
  end if;
  insert into public.team_members (team_id, user_id, role) values (p_team_id, v_uid, 'owner');
  perform private.audit(p_team_id, 'team.create', p_team_id);
  return jsonb_build_object('ok', true, 'created', true, 'team_id', p_team_id, 'row_version', 1);
end $$;

-- update_team: gains p_team_type; records when a default lineup is cleared. The old six-argument function is replaced.
drop function public.update_team(text, bigint, text, jsonb, jsonb, uuid);
create function public.update_team(p_team_id text, p_expected_row_version bigint, p_name text, p_player_order jsonb,
                                   p_default_lineup jsonb, p_mutation_id uuid default null, p_team_type text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_prior jsonb;
  v_team public.teams%rowtype;
  v_order text[];
begin
  perform private.require_role(p_team_id, 'scorer');
  v_prior := private.mutation_result(v_uid, p_mutation_id, 'update_team');
  if v_prior is not null then return v_prior; end if;
  if p_name is null or btrim(p_name) = '' or char_length(p_name) > 100 then perform private.invalid('team name'); end if;
  -- '' (the default, and what every v0.9.1 device sends) leaves the team type as it is.
  if p_team_type is null or p_team_type not in ('', 'mens', 'womens', 'coed') then perform private.invalid('team type'); end if;
  v_order := private.text_array(p_player_order, 'player order', 60);
  if p_default_lineup is not null and jsonb_typeof(p_default_lineup) <> 'null'
     and (jsonb_typeof(p_default_lineup) <> 'object' or octet_length(p_default_lineup::text) > 16384) then
    perform private.invalid('default lineup');
  end if;
  select * into v_team from public.teams where id = p_team_id for update;
  if v_team.row_version is distinct from p_expected_row_version then
    return jsonb_build_object('ok', false, 'code', 'ROW_VERSION_CONFLICT', 'row_version', v_team.row_version);
  end if;
  update public.teams
     set name = btrim(p_name), player_order = v_order,
         default_lineup = case when jsonb_typeof(p_default_lineup) = 'object' then p_default_lineup else null end,
         team_type = case when p_team_type = '' then team_type else p_team_type end,
         row_version = row_version + 1, updated_at = now(), updated_by = v_uid
   where id = p_team_id;
  -- v0.9.2: a default lineup that disappears from the cloud is now recorded, so the cause can be found next time.
  if v_team.default_lineup is not null and jsonb_typeof(p_default_lineup) is distinct from 'object' then
    perform private.audit(p_team_id, 'team.default_lineup_cleared', p_team_id, jsonb_build_object('row_version', v_team.row_version + 1));
  end if;
  return private.remember_mutation(v_uid, p_mutation_id, 'update_team',
    jsonb_build_object('ok', true, 'row_version', v_team.row_version + 1));
end $$;

-- save_players: accepts an optional roster_status per row (regular, call_up, inactive).
create or replace function public.save_players(p_team_id text, p_players jsonb, p_mutation_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_prior jsonb;
  v_row jsonb;
  v_current bigint;
  v_conflicts jsonb := '[]'::jsonb;
  v_ids text[] := '{}';
  v_versions jsonb := '{}'::jsonb;
  v_id text;
  v_status text;
  v_active boolean;
begin
  perform private.require_role(p_team_id, 'scorer');
  v_prior := private.mutation_result(v_uid, p_mutation_id, 'save_players');
  if v_prior is not null then return v_prior; end if;
  if p_players is null or jsonb_typeof(p_players) <> 'array' or jsonb_array_length(p_players) not between 1 and 60 then
    perform private.invalid('players must be a list of 1 to 60 rows');
  end if;
  -- Lock the team so concurrent saves are serialized.
  perform 1 from public.teams where id = p_team_id for update;
  -- Phase 1: validate everything and collect conflicts. Nothing is written yet.
  for v_row in select value from jsonb_array_elements(p_players) loop
    if jsonb_typeof(v_row) <> 'object' or not private.is_id(v_row -> 'player_id') then perform private.invalid('player id'); end if;
    v_id := v_row ->> 'player_id';
    if v_id = any (v_ids) then perform private.invalid('player listed twice'); end if;
    v_ids := v_ids || v_id;
    if jsonb_typeof(v_row -> 'name') is distinct from 'string' or char_length(v_row ->> 'name') > 100 then perform private.invalid('player name'); end if;
    if v_row ? 'number' and (jsonb_typeof(v_row -> 'number') <> 'string' or char_length(v_row ->> 'number') > 12) then perform private.invalid('player number'); end if;
    if coalesce(v_row ->> 'category', '') not in ('', 'M', 'F') then perform private.invalid('player category'); end if;
    if jsonb_typeof(v_row -> 'expected_row_version') is distinct from 'number' or (v_row ->> 'expected_row_version') !~ '^[0-9]{1,18}$' then
      perform private.invalid('expected_row_version');
    end if;
    if coalesce(v_row ->> 'roster_status', '') not in ('', 'regular', 'call_up', 'inactive') then perform private.invalid('roster status'); end if;
    if coalesce(jsonb_typeof(v_row -> 'active'), 'null') not in ('boolean', 'null')
       or coalesce(jsonb_typeof(v_row -> 'removed'), 'null') not in ('boolean', 'null') then
      perform private.invalid('active and removed must be true or false');
    end if;
    select p.row_version into v_current from public.team_players p where p.team_id = p_team_id and p.player_id = v_id;
    if coalesce(v_current, 0) <> (v_row ->> 'expected_row_version')::bigint then
      v_conflicts := v_conflicts || jsonb_build_object('player_id', v_id, 'row_version', coalesce(v_current, 0));
    end if;
  end loop;
  if jsonb_array_length(v_conflicts) > 0 then
    return jsonb_build_object('ok', false, 'code', 'ROW_VERSION_CONFLICT', 'conflicts', v_conflicts);
  end if;
  if (select count(*) from public.team_players p where p.team_id = p_team_id and not (p.player_id = any (v_ids)))
     + cardinality(v_ids) > 200 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 200 player records per team');
  end if;
  -- Phase 2: write.
  for v_row in select value from jsonb_array_elements(p_players) loop
    v_id := v_row ->> 'player_id';
    -- v0.9.2: a roster status (regular, call_up, inactive) wins over `active`, so the two never disagree. A device that sends
    -- only `active` (v0.9.1) leaves a call-up a call-up, and moves a player to or from inactive.
    v_status := nullif(v_row ->> 'roster_status', '');
    v_active := case when v_status is not null then v_status <> 'inactive' else coalesce((v_row ->> 'active')::boolean, true) end;
    insert into public.team_players as p (team_id, player_id, name, number, category, active, roster_status, removed_at, updated_by)
    values (p_team_id, v_id, v_row ->> 'name', coalesce(v_row ->> 'number', ''), nullif(v_row ->> 'category', ''),
            v_active, v_status,
            case when coalesce((v_row ->> 'removed')::boolean, false) then now() end, v_uid)
    on conflict (team_id, player_id) do update
       set name = excluded.name, number = excluded.number, category = excluded.category, active = excluded.active,
           roster_status = case when excluded.roster_status is not null then excluded.roster_status
                                when excluded.active and p.roster_status is distinct from 'inactive' then p.roster_status
                                else null end,
           removed_at = case when coalesce((v_row ->> 'removed')::boolean, false) then coalesce(p.removed_at, now()) end,
           row_version = p.row_version + 1, updated_at = now(), updated_by = v_uid
    returning p.row_version into v_current;
    v_versions := v_versions || jsonb_build_object(v_id, v_current);
  end loop;
  if (select count(*) from public.team_players p where p.team_id = p_team_id and p.removed_at is null) > 60 then
    raise exception 'INVALID: a roster holds at most 60 players' using errcode = '22023';
  end if;
  return private.remember_mutation(v_uid, p_mutation_id, 'save_players',
    jsonb_build_object('ok', true, 'row_versions', v_versions));
end $$;

-- add_profile_version: owner only, never a built-in profile id.
create or replace function public.add_profile_version(p_team_id text, p_profile jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_hash text;
  v_existing text;
  v_version integer;
begin
  perform private.require_role(p_team_id, 'owner');   -- v0.9.2: a team's custom profiles are managed by its owners
  if p_profile is null or jsonb_typeof(p_profile) <> 'object' or octet_length(p_profile::text) > 65536 then perform private.invalid('profile'); end if;
  if not private.is_id(p_profile -> 'profileId') then perform private.invalid('profileId'); end if;
  if jsonb_typeof(p_profile -> 'version') is distinct from 'number' or (p_profile ->> 'version') !~ '^[0-9]{1,6}$' then
    perform private.invalid('profile version');
  end if;
  if left(p_profile ->> 'profileId', 5) = 'seed-' then
    return jsonb_build_object('ok', false, 'code', 'BUILT_IN_PROFILE');   -- built-in profiles ship with the app and are never written here
  end if;
  v_version := (p_profile ->> 'version')::integer;
  if v_version not between 1 and 100000 then perform private.invalid('profile version'); end if;
  v_hash := private.sha256_hex(private.canonical_json(p_profile));
  perform 1 from public.teams where id = p_team_id for update;
  select l.content_hash into v_existing from public.league_profiles l
   where l.team_id = p_team_id and l.profile_id = p_profile ->> 'profileId' and l.version = v_version;
  if v_existing is not null then
    if v_existing = v_hash then
      return jsonb_build_object('ok', true, 'created', false, 'content_hash', v_hash);
    end if;
    return jsonb_build_object('ok', false, 'code', 'PROFILE_VERSION_EXISTS');
  end if;
  if (select count(*) from public.league_profiles l where l.team_id = p_team_id) >= 200 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 200 league profile versions per team');
  end if;
  insert into public.league_profiles (team_id, profile_id, version, body, content_hash, created_by)
  values (p_team_id, p_profile ->> 'profileId', v_version, p_profile, v_hash, v_uid);
  return jsonb_build_object('ok', true, 'created', true, 'content_hash', v_hash);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants (same rule as v0.9.0: EXECUTE for signed-in users on the API functions only)
-- ---------------------------------------------------------------------------------------------
-- create or replace keeps the existing grants of create_team, save_players and add_profile_version. update_team is a NEW
-- function (its signature gained an argument), so it and the two new API functions are granted here.
revoke all on function public.update_team(text, bigint, text, jsonb, jsonb, uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.can_create_teams() from public, anon, authenticated, service_role;
revoke all on function public.invitation_preview(text) from public, anon, authenticated, service_role;
grant execute on function
  public.update_team(text, bigint, text, jsonb, jsonb, uuid, text),
  public.can_create_teams(),
  public.invitation_preview(text)
to authenticated;
