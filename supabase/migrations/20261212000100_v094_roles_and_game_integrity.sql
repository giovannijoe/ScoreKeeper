-- ScoreKeeper v0.9.4 · 1 of 1: Co-Captain role, team-wide discard rule, final-game lock (B-102, B-101, B-106).
--
-- Additive. No row is rewritten and no history changes:
--   * Every replaced function keeps its exact signature (create or replace keeps its owner and EXECUTE grants). Each body is the
--     latest one (v0.9.0, v0.9.2 or v0.9.3) with only the lines marked "v0.9.4" changed.
--   * Two role CHECKs are widened to allow 'co_captain'. Existing memberships and invitations keep their roles (D-09).
--   * Two nullable columns on games record the last reopening (NULL for every existing game).
--   * game_events, game_event_ids, frozen formats and hash chains are untouched.
--
-- What changes for people (D-07, D-25, D-27):
--   * Ranks: viewer 1, scorer 2, co_captain 3, owner (Captain) 4.
--   * Roster, lineup and team edits (update_team, save_players, save_preset) need Co-Captain or Captain. A Scorer can no longer
--     edit them (an old v0.9.3 device gets FORBIDDEN, shown as "role no longer permits"; accepted for the dev rollout, D-33).
--   * Invitations, members, team deletion, custom profiles and undiscard stay Captain-only (unchanged).
--   * discard_game: Captain, Co-Captain, or the scorer who holds the game (was Captain or holder).
--   * A Final game (status complete) cannot be claimed or taken over (GAME_COMPLETE), and an append can no longer set it back to
--     active (GAME_COMPLETE). The holder may still append corrections that keep it Final. reopen_game (new; Co-Captain or Captain)
--     sets it active again, records who and when on the game, and writes the audit log.
--   * private.is_captain_account(uuid) is a wrapper for private.is_team_admin (D-28): "Captain account" is the user-facing name.
-- Apply this to a database BEFORE a site that offers Co-Captain or reopening.
--
-- Rollback (by hand, only if needed): restore the previous bodies from 20261129000200, 20261210000100 and 20261211000100, and
-- role_rank from 20261129000100; drop reopen_game and is_captain_account. The widened CHECKs and the two columns can stay. Any
-- co_captain membership must first be changed by the Captain, or the old role_rank ranks it 0 (no access).

-- 1. Ranks. co_captain sits between scorer and owner (Captain). Same signature; RLS policies and require_role use it.
create or replace function private.role_rank(p_role text) returns integer
language sql immutable set search_path = '' as $$
  select case p_role when 'viewer' then 1 when 'scorer' then 2 when 'co_captain' then 3 when 'owner' then 4 else 0 end
$$;

-- 2. Schema: wider role CHECKs (drop and re-add under the same name; every existing row already passes), reopening columns,
--    and the Captain-account wrapper.
alter table public.team_members drop constraint team_members_role_check,
  add constraint team_members_role_check check (role in ('owner', 'co_captain', 'scorer', 'viewer'));
alter table public.team_invitations drop constraint team_invitations_role_check,
  add constraint team_invitations_role_check check (role in ('owner', 'co_captain', 'scorer', 'viewer'));
alter table public.games add column reopened_at timestamptz, add column reopened_by uuid;
comment on column public.games.reopened_at is 'v0.9.4: when a Captain or Co-Captain last reopened this Final game (reopen_game). NULL = never.';

create function private.is_captain_account(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_team_admin(p_uid)
$$;
comment on function private.is_captain_account(uuid) is 'v0.9.4 (D-28): "Captain account" (may create teams). Same answer as private.is_team_admin, which keeps its name.';
revoke all on function private.is_captain_account(uuid) from public, anon, authenticated, service_role;

-- 3. Invitations and role changes accept co_captain. Bodies otherwise identical to v0.9.0.
create or replace function public.create_invitation(p_team_id text, p_email text, p_role text) returns jsonb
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
  if p_role is null or p_role not in ('owner', 'co_captain', 'scorer', 'viewer') then perform private.invalid('role'); end if;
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

create or replace function public.change_role(p_team_id text, p_user_id uuid, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_team_id, 'owner');
  if p_role is null or p_role not in ('owner', 'co_captain', 'scorer', 'viewer') then perform private.invalid('role'); end if;
  update public.team_members set role = p_role where team_id = p_team_id and user_id = p_user_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_A_MEMBER'); end if;
  perform private.audit(p_team_id, 'member.role', p_user_id::text, jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true);
end $$;

-- 4. Roster, lineup and team writes: Co-Captain or Captain (D-07). Bodies otherwise identical to v0.9.2 (update_team, save_players)
--    and v0.9.0 (save_preset).
create or replace function public.update_team(p_team_id text, p_expected_row_version bigint, p_name text, p_player_order jsonb,
                                   p_default_lineup jsonb, p_mutation_id uuid default null, p_team_type text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_prior jsonb;
  v_team public.teams%rowtype;
  v_order text[];
begin
  perform private.require_role(p_team_id, 'co_captain');   -- v0.9.4: was scorer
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
  perform private.require_role(p_team_id, 'co_captain');   -- v0.9.4: was scorer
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

create or replace function public.save_preset(p_team_id text, p_preset_id text, p_expected_row_version bigint, p_name text,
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
  perform private.require_role(p_team_id, 'co_captain');   -- v0.9.4: was scorer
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

-- 5. The game state every game function returns also carries the status and when the game was last reopened (additive keys).
create or replace function private.game_state(g public.games) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('version', g.version, 'head_hash', g.head_hash, 'authority_epoch', g.authority_epoch,
                            'scorer_user_id', g.scorer_user_id, 'scorer_device_id', g.scorer_device_id,
                            'discarded', g.discarded_at is not null,
                            'status', g.status, 'reopened_at', g.reopened_at)
$$;

-- 6. A Final game cannot be claimed or taken over (B-106). The device that already holds it is unaffected.
create or replace function public.claim_scoring(p_game_id text, p_device_id text, p_expected_epoch integer) returns jsonb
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
  if v_game.status = 'complete' then   -- v0.9.4 (B-106)
    return jsonb_build_object('ok', false, 'code', 'GAME_COMPLETE') || private.game_state(v_game);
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

create or replace function public.take_over_scoring(p_game_id text, p_device_id text, p_expected_epoch integer) returns jsonb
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
  if v_game.status = 'complete' then   -- v0.9.4 (B-106)
    return jsonb_build_object('ok', false, 'code', 'GAME_COMPLETE') || private.game_state(v_game);
  end if;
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

-- 7. Team-wide discard: Captain, Co-Captain, or the scorer who holds the game (D-25). Undiscard stays Captain-only (unchanged).
create or replace function public.discard_game(p_game_id text, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
  v_role text;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  v_role := private.require_role(v_game.team_id, 'scorer');
  if private.role_rank(v_role) < private.role_rank('co_captain') and v_game.scorer_user_id is distinct from v_uid then   -- v0.9.4: was owner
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

-- 8. append_game_events: identical to v0.9.3 except that a summary may no longer turn a Final game back to active (B-106, D-27).
--    The holder may still append corrections that keep it Final; reopening is reopen_game's job.
create or replace function public.append_game_events(p_game_id text, p_expected_version integer, p_base_hash text,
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
    'quickScore', 'fenceReconcile', 'endHalf', 'substitute', 'courtesyRunner', 'availability', 'slotSkip', 'absentOut', 'coedChoice',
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
    if v_game.status = 'complete' and coalesce(p_summary ->> 'status', 'complete') <> 'complete' then   -- v0.9.4 (B-106)
      return jsonb_build_object('ok', false, 'code', 'GAME_COMPLETE') || private.game_state(v_game);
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

-- 9. reopen_game (new): a Captain or Co-Captain sets a Final game active again. Version-checked against the cloud log, recorded on
--    the game (shown in Game info) and in the audit log. Reopening an active game changes nothing.
create function public.reopen_game(p_game_id text, p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.require_role(v_game.team_id, 'co_captain');
  if v_game.discarded_at is not null then return jsonb_build_object('ok', false, 'code', 'DISCARDED') || private.game_state(v_game); end if;
  if v_game.status <> 'complete' then return jsonb_build_object('ok', true, 'reopened', false) || private.game_state(v_game); end if;
  if v_game.version is distinct from p_expected_version then
    return jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT') || private.game_state(v_game);
  end if;
  update public.games set status = 'active', reopened_at = now(), reopened_by = v_uid, updated_at = now()
   where id = p_game_id returning * into v_game;
  perform private.audit(v_game.team_id, 'game.reopen', p_game_id, jsonb_build_object('version', v_game.version));
  return jsonb_build_object('ok', true, 'reopened', true) || private.game_state(v_game);
end $$;

-- Grants: a new function is executable by PUBLIC by default, so revoke first (same rule as v0.9.0 and v0.9.2).
revoke all on function public.reopen_game(text, integer) from public, anon, authenticated, service_role;
grant execute on function public.reopen_game(text, integer) to authenticated;
