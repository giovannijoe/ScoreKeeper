-- ScoreKeeper v0.9.6 · MANUAL rollback to v0.9.5 schema and behaviour.
--
-- WARNING: APPLY BY HAND ONLY. This file is deliberately NOT under supabase/migrations, so no deploy,
-- `supabase db push` or `supabase db reset` can ever pick it up. Never run it automatically against a
-- hosted project, and never against production without Giovanni's separate explicit approval. CI applies
-- it only to its throw-away local Supabase stack (scripts/ops/prove-v096-rollback.sh) to prove it.
--
-- In one transaction it:
--   1. Copies every public.league_admins active state to auth.users.raw_app_meta_data.can_create_teams
--      (active = true -> true, inactive = false). For inactive rows it also removes the account's
--      private.signup_allowlist email, because the restored v0.9.5 rule ORs both grant sources.
--   2. Restores the v0.9.5 bodies of private.is_team_admin and of every function v0.9.6 replaced:
--      private.keep_one_owner (v0.9.0), public.create_team (v0.9.2),
--      public.create_invitation / public.change_role (v0.9.4),
--      public.delete_team / public.remove_member / public.leave_team (v0.9.0), and the five v0.9.5
--      Captain-account functions (request_captain_account, captain_account_request_status,
--      admin_list_captain_account_requests, admin_decide_captain_account_request,
--      admin_set_captain_account). All are `create or replace`, so their existing grants stay.
--   3. Drops the Owner membership guard, the v0.9.6 public/private functions, public.league_admins
--      and public.teams.owned_by, restoring the exact v0.9.5 table/trigger/function inventory.
--
-- Only v0.9.6-added objects and columns are removed. Historical games, game events, teams,
-- memberships, rosters, profiles and audit rows are deliberately not touched.
--
-- Source bodies (latest pre-v0.9.6 versions):
--   20261129000100_v090_schema.sql               keep_one_owner
--   20261129000200_v090_functions.sql            delete_team, remove_member, leave_team
--   20261210000100_v092_team_admins_roster_profiles.sql
--                                                is_team_admin, create_team
--   20261212000100_v094_roles_and_game_integrity.sql
--                                                create_invitation, change_role
--   20261214000100_v095_scheduling_admin.sql     the five Captain-account functions
-- (private.is_team_admin keeps the v0.9.2 body; v0.9.3, v0.9.4 and v0.9.5 did not change it.)

begin;

-- ---------------------------------------------------------------------------------------------
-- 1. Preserve the account-level grant in the v0.9.5 form before league_admins disappears.
-- ---------------------------------------------------------------------------------------------
update auth.users u
   set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('can_create_teams', la.active)
  from public.league_admins la
 where la.user_id = u.id;

-- A revoked League Admin must not regain access through the v0.9.5 allowlist OR source.
delete from private.signup_allowlist a
 where exists (
   select 1
     from public.league_admins la
     join auth.users u on u.id = la.user_id
    where not la.active
      and a.email = lower(btrim(u.email))
 );

-- ---------------------------------------------------------------------------------------------
-- 2. Restore the v0.9.5 bodies of every replaced function.
--    create or replace keeps each function's existing owner and EXECUTE grants.
-- ---------------------------------------------------------------------------------------------

-- private.is_team_admin: the v0.9.5 body (v0.9.2 definition, unchanged through v0.9.5).
create or replace function private.is_team_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
     where u.id = p_uid
       and (coalesce(u.raw_app_meta_data ->> 'can_create_teams', '') = 'true'
            or exists (select 1 from private.signup_allowlist a where a.email = lower(btrim(u.email))))
  )
$$;
revoke all on function private.is_team_admin(uuid) from public, anon, authenticated, service_role;

-- private.keep_one_owner: exact v0.9.0 body, including direct last-Captain protection. Unlike the
-- v0.9.6 replacement, this deliberately has no auth.users parent check.
create or replace function private.keep_one_owner() returns trigger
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

-- public.create_team: v0.9.2 body.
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

-- public.create_invitation: v0.9.4 body.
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

-- public.change_role: v0.9.4 body.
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

-- public.delete_team: v0.9.0 body.
create or replace function public.delete_team(p_team_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_role(p_team_id, 'owner');
  update public.teams set deleted_at = now(), deleted_by = v_uid where id = p_team_id;
  perform private.audit(p_team_id, 'team.delete', p_team_id);
  return jsonb_build_object('ok', true);
end $$;

-- public.remove_member: v0.9.0 body.
create or replace function public.remove_member(p_team_id text, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_role(p_team_id, 'owner');
  delete from public.team_members where team_id = p_team_id and user_id = p_user_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_A_MEMBER'); end if;
  perform private.audit(p_team_id, 'member.remove', p_user_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- public.leave_team: v0.9.0 body. It deliberately has no explicit team lock: keep_one_owner
-- supplies the old last-Captain protection and lock order.
create or replace function public.leave_team(p_team_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_role(p_team_id, 'viewer');
  delete from public.team_members where team_id = p_team_id and user_id = v_uid;
  perform private.audit(p_team_id, 'member.leave', v_uid::text);
  return jsonb_build_object('ok', true);
end $$;

-- The five v0.9.5 Captain-account functions, with their original grants.
create or replace function public.request_captain_account(p_note text default '') returns jsonb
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

create or replace function public.captain_account_request_status() returns jsonb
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

create or replace function public.admin_list_captain_account_requests() returns jsonb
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

create or replace function public.admin_decide_captain_account_request(p_request_id bigint, p_approve boolean) returns jsonb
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

create or replace function public.admin_set_captain_account(p_email text, p_grant boolean) returns jsonb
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

-- ---------------------------------------------------------------------------------------------
-- 3. Remove the v0.9.6 objects. Dependents are restored or dropped before what they use.
-- ---------------------------------------------------------------------------------------------

-- Owner membership guard.
drop trigger if exists guard_owner_membership on public.team_members;
drop function if exists private.guard_owner_membership();

-- The ten new public API functions.
drop function if exists public.account_status();
drop function if exists public.request_league_admin(text);
drop function if exists public.admin_list_league_admin_requests();
drop function if exists public.admin_decide_league_admin_request(bigint, boolean);
drop function if exists public.admin_set_league_admin(text, boolean);
drop function if exists public.admin_set_team_quota(text, integer);
drop function if exists public.admin_list_league_admins();
drop function if exists public.admin_list_team_ownership();
drop function if exists public.transfer_team_ownership(text, text);
drop function if exists public.admin_reassign_team_owner(text, text);

-- New private helpers, after the public functions and restored bodies above no longer use them.
drop function if exists private.v096_backfill();
drop function if exists private.apply_ownership(text, uuid, uuid, text);
drop function if exists private.require_team_owner(text);
drop function if exists private.lock_league_admin(uuid);
drop function if exists private.owned_count(uuid);
drop function if exists private.is_team_owner(text, uuid);
drop function if exists private.is_team_admin_v095(uuid);
drop function if exists private.is_league_admin(uuid);

-- v0.9.6-only schema. The owned_by index goes with its column.
drop table if exists public.league_admins;
alter table public.teams drop column if exists owned_by;

commit;