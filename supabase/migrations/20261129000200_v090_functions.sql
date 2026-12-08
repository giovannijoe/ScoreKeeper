-- ScoreKeeper v0.9.0 · Milestone 2 · 2 of 3: write functions (the only way to change data).
--
-- Conventions
--   * Every function is SECURITY DEFINER with `set search_path = ''`, so every name is schema-qualified.
--   * Every function first resolves the caller (auth.uid()) and checks the caller's team role itself.
--   * Security failures RAISE (nothing is written):
--       42501 FORBIDDEN      not signed in, not a member, wrong role, unknown or deleted record
--                            (an unknown id and a forbidden id give the same answer: no existence leak)
--       22023 INVALID: ...   malformed input (size, type, ids, undo rule)
--   * Expected conflicts RETURN {"ok": false, "code": ...} with what the client needs to resolve them,
--     and nothing is written: VERSION_CONFLICT, DIVERGED, AUTHORITY, EVENT_ID_REUSED, DUPLICATE,
--     ROW_VERSION_CONFLICT, ID_TAKEN, QUOTA, DISCARDED, ...
--   * Success RETURNS {"ok": true, ...}.
--   * A function either completes every write or none: game appends validate the whole batch first,
--     then write, all in one transaction with the game row locked (FOR UPDATE).

-- ---------------------------------------------------------------------------------------------
-- Private helpers
-- ---------------------------------------------------------------------------------------------

create function private.sha256_hex(p text) returns text
language sql immutable strict set search_path = '' as $$
  select encode(pg_catalog.sha256(convert_to(p, 'UTF8')), 'hex')
$$;

-- Canonical JSON: object keys sorted (code point order), no whitespace. Same rule as the client
-- (JSON.stringify with sorted keys) for the values ScoreKeeper stores: strings, integers, booleans, null.
create function private.canonical_json(p jsonb) returns text
language plpgsql immutable strict set search_path = '' as $$
declare
  v_out text;
begin
  case jsonb_typeof(p)
    when 'object' then
      select '{' || coalesce(string_agg(to_jsonb(e.key)::text || ':' || private.canonical_json(e.value), ',' order by e.key collate "C"), '') || '}'
        into v_out from jsonb_each(p) as e;
    when 'array' then
      select '[' || coalesce(string_agg(private.canonical_json(a.value), ',' order by a.ord), '') || ']'
        into v_out from jsonb_array_elements(p) with ordinality as a(value, ord);
    else
      v_out := p::text;
  end case;
  return v_out;
end $$;

-- The signed-in caller, or FORBIDDEN.
create function private.require_uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return v_uid;
end $$;

-- The caller's role in a live team if it is at least p_min_role, otherwise FORBIDDEN.
create function private.require_role(p_team_id text, p_min_role text) returns text
language plpgsql stable set search_path = '' as $$
declare
  v_role text;
begin
  select m.role into v_role
  from public.team_members m join public.teams t on t.id = m.team_id
  where m.team_id = p_team_id and m.user_id = private.require_uid() and t.deleted_at is null;
  if v_role is null or private.role_rank(v_role) < private.role_rank(p_min_role) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return v_role;
end $$;

create function private.invalid(p_detail text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception 'INVALID: %', p_detail using errcode = '22023';
end $$;

create function private.is_id(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p is not null and jsonb_typeof(p) = 'string' and btrim(p #>> '{}') <> '' and char_length(p #>> '{}') <= 100
$$;

create function private.audit(p_team_id text, p_action text, p_target text, p_details jsonb default '{}'::jsonb) returns void
language sql set search_path = '' as $$
  insert into public.audit_log (team_id, actor, action, target, details)
  values (p_team_id, auth.uid(), p_action, p_target, coalesce(p_details, '{}'::jsonb))
$$;

-- Idempotency for record writes: a stored result for (caller, mutation id), after purging old rows.
create function private.mutation_result(p_uid uuid, p_mutation_id uuid, p_fn text) returns jsonb
language plpgsql set search_path = '' as $$
declare
  v_result jsonb;
begin
  delete from public.client_mutations where user_id = p_uid and created_at < now() - interval '30 days';
  if p_mutation_id is null then
    return null;
  end if;
  select c.result into v_result from public.client_mutations c
   where c.user_id = p_uid and c.mutation_id = p_mutation_id and c.fn = p_fn;
  return v_result;
end $$;

create function private.remember_mutation(p_uid uuid, p_mutation_id uuid, p_fn text, p_result jsonb) returns jsonb
language plpgsql set search_path = '' as $$
begin
  if p_mutation_id is not null and (p_result ->> 'ok')::boolean then
    insert into public.client_mutations (user_id, mutation_id, fn, result) values (p_uid, p_mutation_id, p_fn, p_result)
    on conflict (user_id, mutation_id) do nothing;
  end if;
  return p_result;
end $$;

-- Count a rate-limited event for the caller; true when the limit for the window is already reached.
create function private.rate_limited(p_uid uuid, p_kind text, p_limit integer, p_window interval) returns boolean
language plpgsql set search_path = '' as $$
begin
  delete from private.rate_events where user_id = p_uid and kind = p_kind and at < now() - p_window;
  return (select count(*) from private.rate_events r where r.user_id = p_uid and r.kind = p_kind) >= p_limit;
end $$;

create function private.text_array(p jsonb, p_label text, p_max integer) returns text[]
language plpgsql stable set search_path = '' as $$
declare
  v_out text[];
begin
  if p is null or jsonb_typeof(p) = 'null' then
    return '{}';
  end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > p_max then
    perform private.invalid(p_label || ' must be a list of at most ' || p_max || ' ids');
  end if;
  if exists (select 1 from jsonb_array_elements(p) e where not private.is_id(e)) then
    perform private.invalid(p_label || ' holds an invalid id');
  end if;
  select coalesce(array_agg(e #>> '{}' order by n), '{}') into v_out from jsonb_array_elements(p) with ordinality as a(e, n);
  return v_out;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Teams, rosters, presets, league profiles
-- ---------------------------------------------------------------------------------------------

-- Creates a team with the caller as its owner. Idempotent for the same caller and id.
create function public.create_team(p_team_id text, p_name text) returns jsonb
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

-- Version-checked team update (name, batting order, default lineup). Owner or scorer.
create function public.update_team(p_team_id text, p_expected_row_version bigint, p_name text, p_player_order jsonb,
                                   p_default_lineup jsonb, p_mutation_id uuid default null) returns jsonb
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
         row_version = row_version + 1, updated_at = now(), updated_by = v_uid
   where id = p_team_id;
  return private.remember_mutation(v_uid, p_mutation_id, 'update_team',
    jsonb_build_object('ok', true, 'row_version', v_team.row_version + 1));
end $$;

-- Saves roster players all-or-nothing. Each row: {player_id, name, number, category, active, removed,
-- expected_row_version (0 = new)}. Removal is soft (removed: true). Owner or scorer.
create function public.save_players(p_team_id text, p_players jsonb, p_mutation_id uuid default null) returns jsonb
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
    insert into public.team_players as p (team_id, player_id, name, number, category, active, removed_at, updated_by)
    values (p_team_id, v_id, v_row ->> 'name', coalesce(v_row ->> 'number', ''), nullif(v_row ->> 'category', ''),
            coalesce((v_row ->> 'active')::boolean, true),
            case when coalesce((v_row ->> 'removed')::boolean, false) then now() end, v_uid)
    on conflict (team_id, player_id) do update
       set name = excluded.name, number = excluded.number, category = excluded.category, active = excluded.active,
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

-- Creates, updates or (p_deleted) soft-deletes one lineup preset. Owner or scorer.
create function public.save_preset(p_team_id text, p_preset_id text, p_expected_row_version bigint, p_name text,
                                   p_lineup jsonb, p_bench jsonb, p_deleted boolean default false,
                                   p_mutation_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_prior jsonb;
  v_current bigint;
  v_lineup text[];
  v_bench text[];
begin
  perform private.require_role(p_team_id, 'scorer');
  v_prior := private.mutation_result(v_uid, p_mutation_id, 'save_preset');
  if v_prior is not null then return v_prior; end if;
  if p_preset_id is null or btrim(p_preset_id) = '' or char_length(p_preset_id) > 100 then perform private.invalid('preset id'); end if;
  if p_name is null or btrim(p_name) = '' or char_length(p_name) > 100 then perform private.invalid('preset name'); end if;
  v_lineup := private.text_array(p_lineup, 'lineup', 60);
  v_bench := private.text_array(p_bench, 'bench', 60);
  perform 1 from public.teams where id = p_team_id for update;
  select p.row_version into v_current from public.lineup_presets p where p.team_id = p_team_id and p.preset_id = p_preset_id;
  if coalesce(v_current, 0) <> coalesce(p_expected_row_version, -1) then
    return jsonb_build_object('ok', false, 'code', 'ROW_VERSION_CONFLICT', 'row_version', coalesce(v_current, 0));
  end if;
  if v_current is null then
    if (select count(*) from public.lineup_presets p where p.team_id = p_team_id) >= 60 then
      return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 60 preset records per team');
    end if;
    insert into public.lineup_presets (team_id, preset_id, name, lineup, bench, updated_by, deleted_at)
    values (p_team_id, p_preset_id, btrim(p_name), v_lineup, v_bench, v_uid, case when p_deleted then now() end);
    v_current := 1;
  else
    update public.lineup_presets
       set name = btrim(p_name), lineup = v_lineup, bench = v_bench, row_version = row_version + 1,
           updated_at = now(), updated_by = v_uid, deleted_at = case when p_deleted then coalesce(deleted_at, now()) end
     where team_id = p_team_id and preset_id = p_preset_id;
    v_current := v_current + 1;
  end if;
  if (select count(*) from public.lineup_presets p where p.team_id = p_team_id and p.deleted_at is null) > 20 then
    raise exception 'INVALID: at most 20 lineup presets' using errcode = '22023';
  end if;
  return private.remember_mutation(v_uid, p_mutation_id, 'save_preset', jsonb_build_object('ok', true, 'row_version', v_current));
end $$;

-- Adds one league profile version (insert-only). Same id, version and content again = success.
create function public.add_profile_version(p_team_id text, p_profile jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_hash text;
  v_existing text;
  v_version integer;
begin
  perform private.require_role(p_team_id, 'scorer');
  if p_profile is null or jsonb_typeof(p_profile) <> 'object' or octet_length(p_profile::text) > 65536 then perform private.invalid('profile'); end if;
  if not private.is_id(p_profile -> 'profileId') then perform private.invalid('profileId'); end if;
  if jsonb_typeof(p_profile -> 'version') is distinct from 'number' or (p_profile ->> 'version') !~ '^[0-9]{1,6}$' then
    perform private.invalid('profile version');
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

-- Soft-deletes a team for everyone (owner only). Recoverable by an administrator for 30 days.
create function public.delete_team(p_team_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_role(p_team_id, 'owner');
  update public.teams set deleted_at = now(), deleted_by = v_uid where id = p_team_id;
  perform private.audit(p_team_id, 'team.delete', p_team_id);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Membership and invitations
-- ---------------------------------------------------------------------------------------------

-- Owner creates an invitation. Returns the one-time code ONCE; only its hash is stored.
-- Creating a new invitation for the same email replaces (revokes) the previous open one.
create function public.create_invitation(p_team_id text, p_email text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_code text;
  v_id uuid;
  v_expires timestamptz := now() + interval '7 days';
begin
  perform private.require_role(p_team_id, 'owner');
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254 then perform private.invalid('email'); end if;
  if p_role is null or p_role not in ('owner', 'scorer', 'viewer') then perform private.invalid('role'); end if;
  if exists (select 1 from public.team_members m join auth.users u on u.id = m.user_id
             where m.team_id = p_team_id and lower(u.email) = v_email) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_MEMBER');
  end if;
  perform 1 from public.teams where id = p_team_id for update;
  if (select count(*) from public.team_invitations i
       where i.team_id = p_team_id and i.email <> v_email and i.accepted_at is null and i.revoked_at is null
         and i.expires_at > now()) >= 30 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 30 open invitations per team');
  end if;
  update public.team_invitations set revoked_at = now()
   where team_id = p_team_id and email = v_email and accepted_at is null and revoked_at is null;
  -- 2 x 122 random bits from the server's cryptographic generator.
  v_code := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.team_invitations (team_id, email, role, code_hash, expires_at, created_by)
  values (p_team_id, v_email, p_role, private.sha256_hex(v_code), v_expires, v_uid)
  returning id into v_id;
  perform private.audit(p_team_id, 'invitation.create', v_id::text, jsonb_build_object('email', v_email, 'role', p_role));
  return jsonb_build_object('ok', true, 'invitation_id', v_id, 'code', v_code, 'expires_at', v_expires);
end $$;

create function public.revoke_invitation(p_invitation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_team text;
begin
  perform private.require_uid();
  select team_id into v_team from public.team_invitations where id = p_invitation_id;
  if v_team is null then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.require_role(v_team, 'owner');
  update public.team_invitations set revoked_at = now()
   where id = p_invitation_id and accepted_at is null and revoked_at is null;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_OPEN'); end if;
  perform private.audit(v_team, 'invitation.revoke', p_invitation_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- The signed-in user redeems a code. It must be open, unexpired, and addressed to the caller's
-- confirmed email. Every failure gives the same answer (INVALID_INVITATION). 10 failures an hour max.
create function public.accept_invitation(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_inv public.team_invitations%rowtype;
  v_email text;
  v_role text;
begin
  if private.rate_limited(v_uid, 'accept_invitation', 10, interval '1 hour') then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  end if;
  select lower(u.email) into v_email from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  select * into v_inv from public.team_invitations i
   where p_code is not null and i.code_hash = private.sha256_hex(btrim(p_code)) for update;
  if v_inv.id is null or v_inv.accepted_at is not null or v_inv.revoked_at is not null or v_inv.expires_at <= now()
     or v_email is null or v_inv.email <> v_email
     or not exists (select 1 from public.teams t where t.id = v_inv.team_id and t.deleted_at is null) then
    insert into private.rate_events (user_id, kind) values (v_uid, 'accept_invitation');
    return jsonb_build_object('ok', false, 'code', 'INVALID_INVITATION');
  end if;
  select m.role into v_role from public.team_members m where m.team_id = v_inv.team_id and m.user_id = v_uid;
  if v_role is not null then
    -- Already a member: the invitation stays open (the owner can revoke it); roles change only via change_role.
    return jsonb_build_object('ok', false, 'code', 'ALREADY_MEMBER', 'team_id', v_inv.team_id, 'role', v_role);
  end if;
  if (select count(*) from public.team_members m where m.team_id = v_inv.team_id) >= 60 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 60 members per team');
  end if;
  insert into public.team_members (team_id, user_id, role, invited_by) values (v_inv.team_id, v_uid, v_inv.role, v_inv.created_by);
  v_role := v_inv.role;
  update public.team_invitations set accepted_at = now(), accepted_by = v_uid where id = v_inv.id;
  perform private.audit(v_inv.team_id, 'invitation.accept', v_inv.id::text, jsonb_build_object('role', v_role));
  return jsonb_build_object('ok', true, 'team_id', v_inv.team_id, 'role', v_role);
end $$;

-- Members with roles. Owners also see emails; everyone else sees roles only.
create function public.list_team_members(p_team_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role text := private.require_role(p_team_id, 'viewer');
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'role', m.role, 'joined_at', m.joined_at,
                                        'email', case when v_role = 'owner' then u.email end)
                     order by m.joined_at)
    from public.team_members m left join auth.users u on u.id = m.user_id
    where m.team_id = p_team_id), '[]'::jsonb);
end $$;

create function public.change_role(p_team_id text, p_user_id uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_team_id, 'owner');
  if p_role is null or p_role not in ('owner', 'scorer', 'viewer') then perform private.invalid('role'); end if;
  update public.team_members set role = p_role where team_id = p_team_id and user_id = p_user_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_A_MEMBER'); end if;
  perform private.audit(p_team_id, 'member.role', p_user_id::text, jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true);
end $$;

create function public.remove_member(p_team_id text, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_team_id, 'owner');
  delete from public.team_members where team_id = p_team_id and user_id = p_user_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_A_MEMBER'); end if;
  perform private.audit(p_team_id, 'member.remove', p_user_id::text);
  return jsonb_build_object('ok', true);
end $$;

create function public.leave_team(p_team_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_role(p_team_id, 'viewer');
  delete from public.team_members where team_id = p_team_id and user_id = v_uid;
  perform private.audit(p_team_id, 'member.leave', v_uid::text);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Games: creation, scoring authority, version-checked idempotent appends
-- ---------------------------------------------------------------------------------------------

create function private.game_state(g public.games) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('version', g.version, 'head_hash', g.head_hash, 'authority_epoch', g.authority_epoch,
                            'scorer_user_id', g.scorer_user_id, 'scorer_device_id', g.scorer_device_id,
                            'discarded', g.discarded_at is not null)
$$;

-- Creates a game (version 0) for a team. The creating device holds the scoring authority.
-- Idempotent only for the same id, same config and same team; otherwise ID_TAKEN with no details.
create function public.create_game(p_team_id text, p_config jsonb, p_device_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_hash text;
  v_game public.games%rowtype;
begin
  perform private.require_role(p_team_id, 'scorer');
  if p_device_id is null or btrim(p_device_id) = '' or char_length(p_device_id) > 100 then perform private.invalid('device id'); end if;
  if p_config is null or jsonb_typeof(p_config) <> 'object' or octet_length(p_config::text) > 262144 then perform private.invalid('config'); end if;
  if p_config -> 'schema' is distinct from '4'::jsonb or p_config -> 'engine' is distinct from '"diamond-v4"'::jsonb then
    perform private.invalid('only schema 4 / diamond-v4 games are stored in the cloud');
  end if;
  if not private.is_id(p_config -> 'id') then perform private.invalid('game id'); end if;
  if jsonb_typeof(p_config -> 'roster') is distinct from 'array' or jsonb_typeof(p_config -> 'lineup') is distinct from 'array' then
    perform private.invalid('config roster and lineup');
  end if;
  v_hash := private.sha256_hex(private.canonical_json(p_config));
  select * into v_game from public.games where id = p_config ->> 'id';
  if found then
    if v_game.team_id = p_team_id and v_game.config_hash = v_hash then
      return jsonb_build_object('ok', true, 'created', false, 'config_hash', v_hash) || private.game_state(v_game);
    end if;
    return jsonb_build_object('ok', false, 'code', 'ID_TAKEN');
  end if;
  if (select count(*) from public.games g where g.team_id = p_team_id) >= 2000 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 2,000 games per team');
  end if;
  insert into public.games (id, team_id, schema_version, engine, config, config_hash, head_hash, game_date, opponent, side,
                            scorer_user_id, scorer_device_id, created_by)
  values (p_config ->> 'id', p_team_id, 4, 'diamond-v4', p_config, v_hash, v_hash,
          left(p_config ->> 'date', 40), left(p_config ->> 'opponent', 100), left(p_config ->> 'side', 20),
          v_uid, p_device_id, v_uid)
  on conflict (id) do nothing
  returning * into v_game;
  if v_game.id is null then
    return jsonb_build_object('ok', false, 'code', 'ID_TAKEN');   -- lost a creation race; the client re-reads
  end if;
  return jsonb_build_object('ok', true, 'created', true, 'config_hash', v_hash) || private.game_state(v_game);
end $$;

-- Appends a batch of play events. One transaction, game row locked. Checks in order:
-- role, discarded, authority (user + device + epoch), version, base hash, retry skip, structure, ids, undo rule, quota.
create function public.append_game_events(p_game_id text, p_expected_version integer, p_base_hash text,
                                          p_authority_epoch integer, p_device_id text, p_events jsonb,
                                          p_summary jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
  v_base text;
  v_event jsonb;
  v_n integer;
  v_pos integer;
  v_id text;
  v_type text;
  v_action jsonb;
  v_child jsonb;
  v_ids text[];
  v_batch_ids text[] := '{}';
  v_stack text[];
  v_payload text;
  v_chain text;
  v_stored record;
  v_skipped integer := 0;
  v_new jsonb := '[]'::jsonb;   -- validated new events: {seq, id, at, action, payload, chain}
  v_new_ids text[] := '{}';
  v_reached integer;
  c_types constant text[] := array['play', 'runnerOut', 'opponentMode', 'opponentRun', 'opponentOut', 'opponentFence',
    'quickScore', 'fenceReconcile', 'endHalf', 'substitute', 'availability', 'slotSkip', 'absentOut', 'coedChoice',
    'declareFinal', 'timer', 'statResolve', 'endGame', 'group', 'undo'];
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.require_role(v_game.team_id, 'scorer');
  if v_game.discarded_at is not null then
    return jsonb_build_object('ok', false, 'code', 'DISCARDED') || private.game_state(v_game);
  end if;
  if v_game.scorer_user_id is distinct from v_uid or v_game.scorer_device_id is distinct from p_device_id
     or v_game.authority_epoch is distinct from p_authority_epoch then
    return jsonb_build_object('ok', false, 'code', 'AUTHORITY') || private.game_state(v_game);
  end if;
  if p_expected_version is null or p_expected_version < 0 then perform private.invalid('expected version'); end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) not between 1 and 200 then
    perform private.invalid('a batch holds 1 to 200 events');
  end if;
  if p_expected_version > v_game.version then
    return jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT') || private.game_state(v_game);
  end if;
  if p_expected_version = 0 then
    v_base := v_game.config_hash;
  else
    select e.chain_hash into v_base from public.game_events e where e.game_id = p_game_id and e.seq = p_expected_version;
  end if;
  if p_base_hash is distinct from v_base then
    return jsonb_build_object('ok', false, 'code', 'DIVERGED') || private.game_state(v_game);
  end if;

  -- Phase 1: validate the whole batch. Nothing is written until every event has passed.
  v_chain := v_base;
  v_stack := v_game.active_stack;
  for v_event, v_n in select a.value, a.ord from jsonb_array_elements(p_events) with ordinality as a(value, ord) loop
    v_pos := p_expected_version + v_n::integer;
    if jsonb_typeof(v_event) <> 'object' or octet_length(v_event::text) > 16384 then
      perform private.invalid('event ' || v_n || ' is not an object of at most 16 KB');
    end if;
    if not private.is_id(v_event -> 'id') then perform private.invalid('event ' || v_n || ' id'); end if;
    v_id := v_event ->> 'id';
    if jsonb_typeof(v_event -> 'at') is distinct from 'string' or char_length(v_event ->> 'at') > 40
       or (v_event ->> 'at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then
      perform private.invalid('event ' || v_n || ' timestamp');
    end if;
    begin
      perform (v_event ->> 'at')::timestamptz;
    exception when others then
      perform private.invalid('event ' || v_n || ' timestamp');
    end;
    v_action := v_event -> 'action';
    if jsonb_typeof(v_action) is distinct from 'object' then perform private.invalid('event ' || v_n || ' action'); end if;
    v_type := v_action ->> 'type';
    if v_type is null or not (v_type = any (c_types)) then perform private.invalid('event ' || v_n || ' action type'); end if;
    v_payload := private.sha256_hex(private.canonical_json(jsonb_build_object('id', v_id, 'at', v_event ->> 'at', 'action', v_action)));

    if v_pos <= v_game.version then
      -- Already stored at this position: a retry after a lost response (skip) or a real conflict.
      select e.event_id, e.payload_hash, e.chain_hash into v_stored from public.game_events e
       where e.game_id = p_game_id and e.seq = v_pos;
      if v_stored.event_id = v_id and v_stored.payload_hash = v_payload then
        v_skipped := v_skipped + 1;
        v_chain := v_stored.chain_hash;
        continue;
      elsif v_stored.event_id = v_id then
        return jsonb_build_object('ok', false, 'code', 'EVENT_ID_REUSED', 'event_id', v_id) || private.game_state(v_game);
      else
        return jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT') || private.game_state(v_game);
      end if;
    end if;

    -- A new event. Collect every id it uses (group children included).
    v_ids := array[v_id];
    if v_type = 'group' then
      if jsonb_typeof(v_action -> 'children') is distinct from 'array' or jsonb_array_length(v_action -> 'children') not between 1 and 4 then
        perform private.invalid('event ' || v_n || ': a group holds 1 to 4 children');
      end if;
      if v_action ? 'label' and (jsonb_typeof(v_action -> 'label') <> 'string' or char_length(v_action ->> 'label') > 100) then
        perform private.invalid('event ' || v_n || ' group label');
      end if;
      for v_child in select value from jsonb_array_elements(v_action -> 'children') loop
        if jsonb_typeof(v_child) <> 'object' or not private.is_id(v_child -> 'id')
           or jsonb_typeof(v_child -> 'action') is distinct from 'object'
           or coalesce(v_child -> 'action' ->> 'type', '') not in ('play', 'coedChoice') then
          perform private.invalid('event ' || v_n || ': group children are plays or coed choices with ids');
        end if;
        v_ids := v_ids || (v_child ->> 'id');
      end loop;
    end if;
    if exists (select 1 from unnest(v_ids) x(i) group by i having count(*) > 1)
       or v_ids && v_batch_ids
       or exists (select 1 from public.game_event_ids g where g.game_id = p_game_id and g.id = any (v_ids)) then
      return jsonb_build_object('ok', false, 'code', 'DUPLICATE', 'event_id', v_id) || private.game_state(v_game);
    end if;
    v_batch_ids := v_batch_ids || v_ids;

    -- The engine's undo rule: an undo may target only the latest active unit.
    if v_type = 'undo' then
      if not private.is_id(v_action -> 'targetId') or cardinality(v_stack) = 0
         or v_stack[cardinality(v_stack)] <> (v_action ->> 'targetId') then
        perform private.invalid('event ' || v_n || ': undo can only target the latest active unit');
      end if;
      v_stack := v_stack[1:cardinality(v_stack) - 1];
    else
      v_stack := v_stack || v_id;
    end if;

    v_chain := private.sha256_hex(v_chain || ':' || v_payload);
    v_new := v_new || jsonb_build_object('seq', v_pos, 'id', v_id, 'at', v_event ->> 'at', 'action', v_action,
                                         'payload', v_payload, 'chain', v_chain);
    v_new_ids := v_new_ids || v_ids;
  end loop;

  v_reached := p_expected_version + jsonb_array_length(p_events);
  if jsonb_array_length(v_new) = 0 then
    -- Pure retry: everything was already stored.
    return jsonb_build_object('ok', true, 'appended', 0, 'skipped', v_skipped, 'reached_version', v_reached,
                              'reached_hash', v_chain) || private.game_state(v_game);
  end if;
  if v_reached > 10000 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'A game holds at most 10,000 events') || private.game_state(v_game);
  end if;
  if p_summary is not null and jsonb_typeof(p_summary) <> 'null' then
    if jsonb_typeof(p_summary) <> 'object'
       or coalesce(p_summary ->> 'status', 'active') not in ('active', 'complete')
       or coalesce(jsonb_typeof(p_summary -> 'status'), 'string') <> 'string'
       or coalesce(jsonb_typeof(p_summary -> 'us'), 'null') not in ('number', 'null')
       or coalesce(jsonb_typeof(p_summary -> 'them'), 'null') not in ('number', 'null')
       or coalesce(p_summary ->> 'us', '0') !~ '^[0-9]{1,3}$'
       or coalesce(p_summary ->> 'them', '0') !~ '^[0-9]{1,3}$'
       or coalesce(p_summary ->> 'result', 'W') not in ('W', 'L', 'T') then
      perform private.invalid('summary');
    end if;
  end if;

  -- Phase 2: write everything.
  insert into public.game_events (game_id, seq, team_id, event_id, at, action, payload_hash, chain_hash, device_id, created_by)
  select p_game_id, (e ->> 'seq')::integer, v_game.team_id, e ->> 'id', e ->> 'at', e -> 'action', e ->> 'payload', e ->> 'chain',
         p_device_id, v_uid
  from jsonb_array_elements(v_new) e;
  insert into public.game_event_ids (game_id, id) select p_game_id, unnest(v_new_ids);
  update public.games
     set version = v_reached, head_hash = v_chain, active_stack = v_stack, updated_at = now(),
         status = case when jsonb_typeof(p_summary) = 'object' then coalesce(p_summary ->> 'status', status) else status end,
         us = case when jsonb_typeof(p_summary) = 'object' then (p_summary ->> 'us')::integer else us end,
         them = case when jsonb_typeof(p_summary) = 'object' then (p_summary ->> 'them')::integer else them end,
         result = case when jsonb_typeof(p_summary) = 'object' then p_summary ->> 'result' else result end
   where id = p_game_id
  returning * into v_game;
  return jsonb_build_object('ok', true, 'appended', jsonb_array_length(v_new), 'skipped', v_skipped,
                            'reached_version', v_reached, 'reached_hash', v_chain) || private.game_state(v_game);
end $$;

-- Claims a released game for this device (scorer or owner). Epoch + 1.
create function public.claim_scoring(p_game_id text, p_device_id text, p_expected_epoch integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.require_role(v_game.team_id, 'scorer');
  if p_device_id is null or btrim(p_device_id) = '' or char_length(p_device_id) > 100 then perform private.invalid('device id'); end if;
  if v_game.discarded_at is not null then return jsonb_build_object('ok', false, 'code', 'DISCARDED') || private.game_state(v_game); end if;
  if v_game.scorer_user_id = v_uid and v_game.scorer_device_id = p_device_id then
    return jsonb_build_object('ok', true, 'claimed', false) || private.game_state(v_game);
  end if;
  if v_game.scorer_device_id is not null then
    return jsonb_build_object('ok', false, 'code', 'AUTHORITY_HELD') || private.game_state(v_game);
  end if;
  if v_game.authority_epoch is distinct from p_expected_epoch then
    return jsonb_build_object('ok', false, 'code', 'AUTHORITY_CHANGED') || private.game_state(v_game);
  end if;
  update public.games set scorer_user_id = v_uid, scorer_device_id = p_device_id, authority_epoch = authority_epoch + 1,
                          updated_at = now()
   where id = p_game_id returning * into v_game;
  perform private.audit(v_game.team_id, 'scoring.claim', p_game_id, jsonb_build_object('epoch', v_game.authority_epoch));
  return jsonb_build_object('ok', true, 'claimed', true) || private.game_state(v_game);
end $$;

-- The holder releases authority, only when the cloud holds every play it has (expected version = cloud version).
create function public.release_scoring(p_game_id text, p_device_id text, p_authority_epoch integer, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.require_role(v_game.team_id, 'scorer');
  if v_game.scorer_user_id is distinct from v_uid or v_game.scorer_device_id is distinct from p_device_id
     or v_game.authority_epoch is distinct from p_authority_epoch then
    return jsonb_build_object('ok', false, 'code', 'AUTHORITY') || private.game_state(v_game);
  end if;
  if v_game.version is distinct from p_expected_version then
    return jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT') || private.game_state(v_game);
  end if;
  update public.games set scorer_user_id = null, scorer_device_id = null, updated_at = now()
   where id = p_game_id returning * into v_game;
  perform private.audit(v_game.team_id, 'scoring.release', p_game_id, jsonb_build_object('epoch', v_game.authority_epoch));
  return jsonb_build_object('ok', true) || private.game_state(v_game);
end $$;

-- Take over scoring (lost phone): the owner, or the same user from another device. Epoch + 1.
-- Plays the old device never uploaded are not added automatically (it gets an AUTHORITY conflict).
create function public.take_over_scoring(p_game_id text, p_device_id text, p_expected_epoch integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
  v_role text;
  v_from jsonb;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  v_role := private.require_role(v_game.team_id, 'scorer');
  if p_device_id is null or btrim(p_device_id) = '' or char_length(p_device_id) > 100 then perform private.invalid('device id'); end if;
  if v_role <> 'owner' and v_game.scorer_user_id is distinct from v_uid then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_game.discarded_at is not null then return jsonb_build_object('ok', false, 'code', 'DISCARDED') || private.game_state(v_game); end if;
  if v_game.authority_epoch is distinct from p_expected_epoch then
    return jsonb_build_object('ok', false, 'code', 'AUTHORITY_CHANGED') || private.game_state(v_game);
  end if;
  v_from := jsonb_build_object('from_user', v_game.scorer_user_id, 'from_device', v_game.scorer_device_id, 'version', v_game.version);
  update public.games set scorer_user_id = v_uid, scorer_device_id = p_device_id, authority_epoch = authority_epoch + 1,
                          updated_at = now()
   where id = p_game_id returning * into v_game;
  perform private.audit(v_game.team_id, 'scoring.take_over', p_game_id, v_from || jsonb_build_object('epoch', v_game.authority_epoch));
  return jsonb_build_object('ok', true) || private.game_state(v_game);
end $$;

-- Soft discard for the team: the owner, or the scorer who holds the game. Version-checked.
create function public.discard_game(p_game_id text, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
  v_role text;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  v_role := private.require_role(v_game.team_id, 'scorer');
  if v_role <> 'owner' and v_game.scorer_user_id is distinct from v_uid then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_game.version is distinct from p_expected_version then
    return jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT') || private.game_state(v_game);
  end if;
  update public.games set discarded_at = coalesce(discarded_at, now()), discarded_by = coalesce(discarded_by, v_uid), updated_at = now()
   where id = p_game_id returning * into v_game;
  perform private.audit(v_game.team_id, 'game.discard', p_game_id);
  return jsonb_build_object('ok', true) || private.game_state(v_game);
end $$;

create function public.undiscard_game(p_game_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_game public.games%rowtype;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.require_role(v_game.team_id, 'owner');
  update public.games set discarded_at = null, discarded_by = null, updated_at = now()
   where id = p_game_id returning * into v_game;
  perform private.audit(v_game.team_id, 'game.undiscard', p_game_id);
  return jsonb_build_object('ok', true) || private.game_state(v_game);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Error reports (basic monitoring, no game content). 20 per user per hour; newest 2,000 kept.
-- ---------------------------------------------------------------------------------------------
create function public.report_client_error(p_app_version text, p_kind text, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  if (select count(*) from public.client_error_reports r where r.user_id = v_uid and r.at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('ok', false, 'code', 'RATE_LIMITED');
  end if;
  insert into public.client_error_reports (user_id, app_version, kind, message)
  values (v_uid, left(coalesce(p_app_version, ''), 20), left(coalesce(p_kind, ''), 50), left(coalesce(p_message, ''), 500));
  delete from public.client_error_reports
   where id <= (select r.id from public.client_error_reports r order by r.id desc offset 2000 limit 1);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Grants: EXECUTE for signed-in users on the API functions only. Never for anon or public.
-- ---------------------------------------------------------------------------------------------
revoke all on all functions in schema public from public, anon, authenticated, service_role;
revoke all on all functions in schema private from public, anon, authenticated, service_role;

grant execute on function
  public.create_team(text, text),
  public.update_team(text, bigint, text, jsonb, jsonb, uuid),
  public.save_players(text, jsonb, uuid),
  public.save_preset(text, text, bigint, text, jsonb, jsonb, boolean, uuid),
  public.add_profile_version(text, jsonb),
  public.delete_team(text),
  public.create_invitation(text, text, text),
  public.revoke_invitation(uuid),
  public.accept_invitation(text),
  public.list_team_members(text),
  public.change_role(text, uuid, text),
  public.remove_member(text, uuid),
  public.leave_team(text),
  public.create_game(text, jsonb, text),
  public.append_game_events(text, integer, text, integer, text, jsonb, jsonb),
  public.claim_scoring(text, text, integer),
  public.release_scoring(text, text, integer, integer),
  public.take_over_scoring(text, text, integer),
  public.discard_game(text, integer),
  public.undiscard_game(text),
  public.report_client_error(text, text, text)
to authenticated;

-- RLS policies still need these two (re-granted after the blanket revoke above).
grant execute on function private.has_team_role(text, text) to authenticated;
grant execute on function private.role_rank(text) to authenticated;
