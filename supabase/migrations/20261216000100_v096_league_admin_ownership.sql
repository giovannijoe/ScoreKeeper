-- ScoreKeeper v0.9.6 · Migration part 1: League Admin, accountable Owner schema and backfill.
--
-- Additive only. No existing team, member, game, event or roster row is rewritten:
--   * public.league_admins is the single source of the account-level ability to create and own cloud teams.
--     Signed-in users may read only their own row; every write goes through SECURITY DEFINER functions
--     (added in the next migration part). anon and service_role get no access.
--   * public.teams.owned_by is the one accountable Owner (Q-16). It is nullable in the additive schema;
--     private.v096_backfill() fills every existing row. New functions keep it set from v0.9.6 onward.
--   * private.is_team_admin keeps its signature and now answers from the League Admin row (Q-19), so the
--     existing private.is_captain_account wrapper keeps its meaning. The old OR rule is preserved as
--     private.is_team_admin_v095 solely for the one-time backfill (and the written rollback).
--   * The backfill changes only league_admins and teams.owned_by. It is idempotent, returns its
--     needs_review team ids, and the migration logs that summary once.
--
-- There is deliberately no league entity, league_id, tenant structure or league function (Requirement 22.1).

-- ---------------------------------------------------------------------------------------------
-- League Admin: one row per account ever granted. Default allocation is 5 (Requirement 3.1).
-- ---------------------------------------------------------------------------------------------
create table public.league_admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  active      boolean not null default true,
  team_quota  integer not null default 5 check (team_quota between 0 and 50),
  granted_at  timestamptz not null default now(),
  granted_by  uuid,                      -- null = v0.9.6 migration backfill
  revoked_at  timestamptz,
  revoked_by  uuid,
  updated_at  timestamptz not null default now(),
  constraint league_admins_revoked check (
    (active and revoked_at is null) or (not active and revoked_at is not null)
  )
);
comment on table public.league_admins is 'v0.9.6 (B-205, Q-19): app-level eligibility to create and own cloud teams. Not a league membership. Writes are admin functions only.';
comment on column public.league_admins.team_quota is 'Maximum non-deleted teams this account may own. Lowering it never removes teams.';

alter table public.league_admins enable row level security;
create policy league_admins_select on public.league_admins for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.league_admins from public, anon, authenticated, service_role;
grant select on public.league_admins to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Accountable Owner. No foreign key, matching teams.created_by (an auth user may be removed).
-- ---------------------------------------------------------------------------------------------
alter table public.teams add column owned_by uuid;
create index teams_owned_by_idx on public.teams (owned_by) where deleted_at is null;
comment on column public.teams.owned_by is 'v0.9.6 (Q-16): the accountable Owner; always also a member with role owner (Captain), except a needs_review backfill edge case. created_by never changes.';

-- ---------------------------------------------------------------------------------------------
-- Private helpers. Clients never execute these directly.
-- ---------------------------------------------------------------------------------------------

-- Active League Admin row. Revoked rows keep their quota and history but grant nothing.
create function private.is_league_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.league_admins la
     where la.user_id = p_uid and la.active
  )
$$;
revoke all on function private.is_league_admin(uuid) from public, anon, authenticated, service_role;

-- The v0.9.5 rule, frozen for backfill and rollback only. It is no longer consulted by the app model.
create function private.is_team_admin_v095(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
     where u.id = p_uid
       and (coalesce(u.raw_app_meta_data ->> 'can_create_teams', '') = 'true'
            or exists (select 1 from private.signup_allowlist a where a.email = lower(btrim(u.email))))
  )
$$;
revoke all on function private.is_team_admin_v095(uuid) from public, anon, authenticated, service_role;

-- Keep the exact old signature. is_captain_account calls this wrapper unchanged.
create or replace function private.is_team_admin(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_league_admin(p_uid)
$$;
revoke all on function private.is_team_admin(uuid) from public, anon, authenticated, service_role;

-- Quota counts only live teams this account owns, never memberships in other people's teams.
create function private.owned_count(p_uid uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer
    from public.teams t
   where t.owned_by = p_uid and t.deleted_at is null
$$;
revoke all on function private.owned_count(uuid) from public, anon, authenticated, service_role;

-- Lock one account's League Admin row before counting or transferring (quota serialization).
-- Returns the null row when the account has never been granted; callers decide what that means.
create function private.lock_league_admin(p_uid uuid) returns public.league_admins
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.league_admins%rowtype;
begin
  select * into v_row from public.league_admins where user_id = p_uid for update;
  return v_row;
end $$;
revoke all on function private.lock_league_admin(uuid) from public, anon, authenticated, service_role;

create function private.is_team_owner(p_team_id text, p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.teams t
     where t.id = p_team_id and t.owned_by = p_uid and t.deleted_at is null
  )
$$;
revoke all on function private.is_team_owner(text, uuid) from public, anon, authenticated, service_role;

-- The Owner guard for future Owner-only functions. Unknown, deleted and non-owned teams are the same FORBIDDEN.
create function private.require_team_owner(p_team_id text) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  if not private.is_team_owner(p_team_id, v_uid) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  return v_uid;
end $$;
revoke all on function private.require_team_owner(text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- One-time backfill. Re-callable by the database tests; a second run on unchanged data is a no-op.
-- Returns counts and needs_review (team ids that had no Captain, so the creator was used).
-- ---------------------------------------------------------------------------------------------
create function private.v096_backfill() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_team record;
  v_owner uuid;
  v_team_count integer := 0;
  v_admin_count integer := 0;
  v_needs_review jsonb := '[]'::jsonb;
begin
  -- Step 1: deterministic Owner rule (Requirement 11.3/11.4). Existing rows are not otherwise touched.
  for v_team in
    select t.id, t.created_by
      from public.teams t
     where t.owned_by is null
     order by t.id
     for update
  loop
    v_owner := null;

    -- The creator, when they hold the Captain membership.
    select m.user_id into v_owner
      from public.team_members m
     where m.team_id = v_team.id and m.user_id = v_team.created_by and m.role = 'owner';

    -- Otherwise the earliest-joined Captain, with user_id as the deterministic tie-break.
    if v_owner is null then
      select m.user_id into v_owner
        from public.team_members m
       where m.team_id = v_team.id and m.role = 'owner'
       order by m.joined_at, m.user_id
       limit 1;
    end if;

    -- No Captain: preserve the creator as the accountable person and flag the team for App Admin review.
    -- The membership rows are deliberately not rewritten (a later function/trigger handles the normal path).
    if v_owner is null then
      v_owner := v_team.created_by;
      v_needs_review := v_needs_review || jsonb_build_array(v_team.id);
    end if;

    update public.teams set owned_by = v_owner where id = v_team.id and owned_by is null;
    v_team_count := v_team_count + 1;
  end loop;

  -- Step 2: preserve everyone the old OR rule accepted (Requirements 11.5/11.6). Owning a team alone
  -- never grants League Admin. Existing rows (including revoked rows and their quota) are untouched.
  -- Transitional quota stays within the table limit. An owner above 50 keeps every team, remains
  -- over quota and is flagged needs_review by admin_list_team_ownership.
  insert into public.league_admins (user_id, active, team_quota, granted_by)
  select u.id, true, least(50, greatest(5, private.owned_count(u.id))), null
    from auth.users u
   where private.is_team_admin_v095(u.id)
  on conflict (user_id) do nothing;
  get diagnostics v_admin_count = row_count;

  return jsonb_build_object(
    'teams_owned', v_team_count,
    'league_admins_added', v_admin_count,
    'needs_review', v_needs_review
  );
end $$;
revoke all on function private.v096_backfill() from public, anon, authenticated, service_role;

-- The single production call. The notice includes the needs_review ids for the deploy log.
do $$
declare
  v_summary jsonb;
begin
  v_summary := private.v096_backfill();
  raise notice 'v0.9.6 backfill summary: %', v_summary;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Task 2.3: Owner membership protection and function replacements.
-- ---------------------------------------------------------------------------------------------

-- The accountable Owner's membership cannot be removed or demoted. Cascades from an actual
-- team delete are allowed because the team row is already gone when the member row is reached;
-- cascades from an auth-user delete are allowed because the parent auth.users row is already gone.
create function private.guard_owner_membership() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if exists (select 1 from public.teams t where t.id = old.team_id and t.owned_by = old.user_id)
       and exists (select 1 from auth.users u where u.id = old.user_id) then
      raise exception 'OWNER_MEMBERSHIP' using errcode = '42501';
    end if;
    return old;
  end if;
  if old.role = 'owner'
     and (new.role is distinct from 'owner'
          or new.team_id is distinct from old.team_id
          or new.user_id is distinct from old.user_id)
     and exists (select 1 from public.teams t where t.id = old.team_id and t.owned_by = old.user_id)
     and exists (select 1 from auth.users u where u.id = old.user_id) then
    raise exception 'OWNER_MEMBERSHIP' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function private.guard_owner_membership() from public, anon, authenticated, service_role;

create trigger guard_owner_membership
  before update or delete on public.team_members
  for each row execute function private.guard_owner_membership();

-- v0.9.6: the exact v0.9.0 last-Captain rule, with one change. The team-row lock and LAST_OWNER
-- test run only while the auth.users parent row still exists: during an auth-user cascade the parent
-- is already gone, so the membership may be removed without taking a team lock; direct membership
-- removals still enforce the rule.
create or replace function private.keep_one_owner() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    if exists (select 1 from auth.users u where u.id = old.user_id) then
      perform 1 from public.teams t where t.id = old.team_id for update;
      if exists (select 1 from public.teams t where t.id = old.team_id and t.deleted_at is null)
         and not exists (select 1 from public.team_members m
                         where m.team_id = old.team_id and m.role = 'owner' and m.user_id <> old.user_id) then
        raise exception 'LAST_OWNER: a team needs at least one owner' using errcode = '55000';
      end if;
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- create_team: active League Admin only, serialized by the caller's League Admin row lock.
-- The team is owned by the caller and counts against that row's quota.
create or replace function public.create_team(p_team_id text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_team public.teams%rowtype;
  v_admin public.league_admins%rowtype;
  v_owned integer;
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
  -- v0.9.6: only an active League Admin creates teams. The row lock serializes quota checks.
  v_admin := private.lock_league_admin(v_uid);
  if v_admin.user_id is null or not coalesce(v_admin.active, false) then
    return jsonb_build_object('ok', false, 'code', 'NOT_TEAM_ADMIN', 'detail', 'Only a team admin can create a team. Ask the admin of an existing team to invite you.');
  end if;
  v_owned := private.owned_count(v_uid);
  if v_owned >= v_admin.team_quota then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'quota', v_admin.team_quota, 'owned', v_owned);
  end if;
  insert into public.teams (id, name, created_by, owned_by, updated_by) values (p_team_id, btrim(p_name), v_uid, v_uid, v_uid)
  on conflict (id) do nothing;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'ID_TAKEN');   -- lost a creation race; the client re-reads
  end if;
  insert into public.team_members (team_id, user_id, role) values (p_team_id, v_uid, 'owner');
  perform private.audit(p_team_id, 'team.create', p_team_id);
  return jsonb_build_object('ok', true, 'created', true, 'team_id', p_team_id, 'row_version', 1);
end $$;

-- Soft-deletes a team for everyone (accountable Owner only). Recoverable by an administrator for 30 days.
create or replace function public.delete_team(p_team_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_owner uuid;
begin
  perform private.require_team_owner(p_team_id);
  -- Re-read the Owner under the row lock: the caller may have lost ownership between the first
  -- check and this lock (stale-owner race).
  select t.owned_by into v_owner from public.teams t where t.id = p_team_id for update;
  if v_owner is distinct from v_uid then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.teams set deleted_at = now(), deleted_by = v_uid where id = p_team_id;
  perform private.audit(p_team_id, 'team.delete', p_team_id);
  return jsonb_build_object('ok', true);
end $$;

-- Owner creates an invitation. Returns the one-time code ONCE; only its hash is stored.
-- Creating a new invitation for the same email replaces (revokes) the previous open one.
create or replace function public.create_invitation(p_team_id text, p_email text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_team_owner uuid;
  v_code text;
  v_id uuid;
  v_expires timestamptz := now() + interval '7 days';
begin
  -- v0.9.6 (Q-17): inviting any role is Captain-level; only the accountable Owner may
  -- invite another Captain.
  perform private.require_role(p_team_id, 'owner');
  if p_role is null or p_role not in ('owner', 'co_captain', 'scorer', 'viewer') then perform private.invalid('role'); end if;
  -- Q-17 stale-owner serialization: lock the team row and re-read the accountable Owner, because an
  -- App Admin reassignment may have changed owned_by since require_role. A non-owner Captain may still
  -- invite non-Captain roles; only p_role = 'owner' needs the accountable Owner.
  select owned_by into v_team_owner from public.teams where id = p_team_id for update;
  if p_role = 'owner' and v_team_owner is distinct from v_uid then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254 then perform private.invalid('email'); end if;
  if exists (select 1 from public.team_members m join auth.users u on u.id = m.user_id
             where m.team_id = p_team_id and lower(u.email) = v_email) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_MEMBER');
  end if;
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
declare
  v_uid uuid := private.require_uid();
  v_team_owner uuid;
  v_old_role text;
begin
  -- v0.9.6 (Q-17): every role change is Captain-level; touching a Captain needs the Owner.
  perform private.require_role(p_team_id, 'owner');
  if p_role is null or p_role not in ('owner', 'co_captain', 'scorer', 'viewer') then perform private.invalid('role'); end if;
  -- Q-17 stale-owner serialization: lock the team row before the target membership (team -> member,
  -- matching private.apply_ownership) and re-read the accountable Owner under the lock.
  select owned_by into v_team_owner from public.teams where id = p_team_id for update;
  select m.role into v_old_role from public.team_members m
   where m.team_id = p_team_id and m.user_id = p_user_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_A_MEMBER'); end if;
  -- Touching an existing Captain or granting the Captain role needs the accountable Owner; every
  -- other role change remains available to any Captain.
  if (v_old_role = 'owner' or p_role = 'owner') and v_team_owner is distinct from v_uid then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  update public.team_members set role = p_role where team_id = p_team_id and user_id = p_user_id;
  perform private.audit(p_team_id, 'member.role', p_user_id::text, jsonb_build_object('role', p_role));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.remove_member(p_team_id text, p_user_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_team_owner uuid;
  v_role text;
begin
  -- v0.9.6 (Q-17): every removal is Captain-level; removing a Captain needs the Owner.
  perform private.require_role(p_team_id, 'owner');
  -- Q-17 stale-owner serialization: lock the team row before the target membership (team -> member,
  -- matching private.apply_ownership) and re-read the accountable Owner under the lock.
  select owned_by into v_team_owner from public.teams where id = p_team_id for update;
  select m.role into v_role from public.team_members m
   where m.team_id = p_team_id and m.user_id = p_user_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'NOT_A_MEMBER'); end if;
  -- Removing a Captain-role member needs the accountable Owner. The Owner removing their own
  -- membership passes this check and reaches the guard trigger, which raises OWNER_MEMBERSHIP.
  if v_role = 'owner' and v_team_owner is distinct from v_uid then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  delete from public.team_members where team_id = p_team_id and user_id = p_user_id;
  perform private.audit(p_team_id, 'member.remove', p_user_id::text);
  return jsonb_build_object('ok', true);
end $$;

-- v0.9.6: lock the team before the membership (team -> member, matching change_role/remove_member/
-- transfer/apply_ownership) so leaving cannot deadlock with those mutation paths. The signature,
-- result and EXECUTE grant are unchanged from v0.9.0.
create or replace function public.leave_team(p_team_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  perform private.require_role(p_team_id, 'viewer');
  perform 1 from public.teams where id = p_team_id for update;
  delete from public.team_members where team_id = p_team_id and user_id = v_uid;
  perform private.audit(p_team_id, 'member.leave', v_uid::text);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Task 2.4 PART A: League Admin requests, account status, quotas and accountable Owner changes.
-- The v0.9.5 compatibility wrappers are PART B and are intentionally not defined here.
-- ---------------------------------------------------------------------------------------------

-- Shared ownership change. Locks the team first, then the target's membership, then the target's
-- League Admin row (fixed order), so concurrent transfers to one account serialize on that row's
-- quota. created_by and row_version are deliberately untouched: the team's editable shape does not
-- change.
create function private.apply_ownership(p_team_id text, p_target uuid, p_actor uuid, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_team public.teams%rowtype;
  v_admin public.league_admins%rowtype;
  v_prior_role text;
  v_previous_owner uuid;
  v_owned integer;
  v_email text;
begin
  select * into v_team from public.teams t where t.id = p_team_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  -- Revalidate a transfer caller under the lock: ownership may have changed since the caller's
  -- first require_team_owner check. App Admin reassignment has no owner to compare.
  if p_kind = 'transfer' and v_team.owned_by is distinct from p_actor then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  -- The current Owner is not an Eligible_Recipient; a self-transfer would only add a false audit row.
  if p_target = v_team.owned_by then
    return jsonb_build_object('ok', false, 'code', 'NOT_ELIGIBLE');
  end if;

  -- Cascade-safe lock order: team -> target membership -> target League Admin row. The auth-user
  -- delete cascade removes the membership first and league_admins second, so apply must never hold
  -- the account row while waiting for a membership the cascade holds (deadlock).
  select m.role into v_prior_role from public.team_members m
   where m.team_id = p_team_id and m.user_id = p_target
   for update;
  if not found then
    v_prior_role := null;
  end if;

  select * into v_admin from public.league_admins la where la.user_id = p_target for update;
  if not found or not coalesce(v_admin.active, false) then
    return jsonb_build_object('ok', false, 'code', 'NOT_ELIGIBLE');
  end if;

  v_owned := private.owned_count(p_target);
  if v_owned >= v_admin.team_quota then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'quota', v_admin.team_quota, 'owned', v_owned);
  end if;

  v_previous_owner := v_team.owned_by;

  insert into public.team_members (team_id, user_id, role)
  values (p_team_id, p_target, 'owner')
  on conflict (team_id, user_id) do update set role = 'owner';

  update public.teams set owned_by = p_target where id = p_team_id;

  select lower(btrim(u.email)) into v_email from auth.users u where u.id = p_target;

  perform private.audit(p_team_id,
    case when p_kind = 'transfer' then 'team.transfer' else 'team.reassign' end,
    v_email,
    jsonb_build_object(
      'previous_owner', v_previous_owner,
      'new_owner', p_target,
      'prior_role', v_prior_role,
      'actor', p_actor
    ));

  return jsonb_build_object(
    'ok', true,
    'owned_by_email', v_email,
    'previous_owner', v_previous_owner,
    'new_owner', p_target,
    'prior_role', v_prior_role
  );
end $$;
revoke all on function private.apply_ownership(text, uuid, uuid, text) from public, anon, authenticated, service_role;

-- The signed-in account's complete authorization status. No other account's rows are exposed.
create function public.account_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_admin public.league_admins%rowtype;
  v_request public.captain_account_requests%rowtype;
  v_league_admin jsonb;
  v_request_json jsonb;
begin
  select * into v_admin from public.league_admins la where la.user_id = v_uid;
  if found then
    v_league_admin := jsonb_build_object(
      'active', v_admin.active,
      'team_quota', v_admin.team_quota,
      'owned_count', private.owned_count(v_uid)
    );
  else
    v_league_admin := 'null'::jsonb;
  end if;

  select * into v_request from public.captain_account_requests r
   where r.user_id = v_uid
   order by r.created_at desc, r.id desc
   limit 1;
  if found then
    v_request_json := jsonb_build_object(
      'id', v_request.id,
      'status', v_request.status,
      'created_at', v_request.created_at
    );
  else
    v_request_json := 'null'::jsonb;
  end if;

  return jsonb_build_object(
    'is_app_admin', private.is_app_admin(v_uid),
    'league_admin', v_league_admin,
    'request', v_request_json
  );
end $$;
revoke all on function public.account_status() from public, anon, authenticated, service_role;

-- A Standard User asks for League Admin. Repeating while pending is idempotent.
create function public.request_league_admin(p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_email text;
  v_row public.captain_account_requests%rowtype;
begin
  if p_note is null or char_length(p_note) > 500 then perform private.invalid('note'); end if;
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = v_uid;
  if v_email is null or v_email = '' then perform private.invalid('account email'); end if;
  if private.is_league_admin(v_uid) then
    return jsonb_build_object('ok', true, 'status', 'approved', 'already_league_admin', true);
  end if;
  select * into v_row from public.captain_account_requests
   where user_id = v_uid and status = 'pending' for update;
  if v_row.id is not null then
    return jsonb_build_object('ok', true, 'request_id', v_row.id, 'status', v_row.status, 'created_at', v_row.created_at);
  end if;
  -- A concurrent request can win the partial unique index between the check and the insert.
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
revoke all on function public.request_league_admin(text) from public, anon, authenticated, service_role;

-- App Admin: every request, newest and pending first, with the account's current League Admin state.
create function public.admin_list_league_admin_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_app_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'request_id', r.id,
      'user_id', r.user_id,
      'email', r.email,
      'note', r.note,
      'status', r.status,
      'created_at', r.created_at,
      'decided_at', r.decided_at,
      'is_league_admin', private.is_league_admin(r.user_id)
    ) order by (r.status = 'pending') desc, r.created_at desc, r.id desc)
    from public.captain_account_requests r), '[]'::jsonb);
end $$;
revoke all on function public.admin_list_league_admin_requests() from public, anon, authenticated, service_role;

-- App Admin decides one request. Approval is the only path here that creates a League Admin row.
create function public.admin_decide_league_admin_request(p_request_id bigint, p_approve boolean) returns jsonb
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
    -- An existing quota is kept, including one an App Admin lowered; only revocation is cleared.
    insert into public.league_admins (user_id, active, team_quota, granted_by)
    values (v_row.user_id, true, 5, v_uid)
    on conflict (user_id) do update
      set active = true,
          revoked_at = null,
          revoked_by = null,
          updated_at = now();
  end if;
  update public.captain_account_requests
     set status = case when p_approve then 'approved' else 'declined' end,
         decided_at = now(), decided_by = v_uid
   where id = v_row.id
   returning * into v_row;
  -- v0.9.6 compatibility: keep the v0.9.5 audit action names, request-id target and detail keys so
  -- existing audit readers and the legacy wrapper tests keep their meaning. The decision itself is
  -- the League Admin row above; app_metadata is never an authorization source.
  perform private.audit(null,
    case when p_approve then 'captain_account.approve' else 'captain_account.decline' end,
    v_row.id::text, jsonb_build_object('email', v_row.email, 'request_id', v_row.id));
  return jsonb_build_object('ok', true, 'request_id', v_row.id, 'status', v_row.status,
                            'is_league_admin', private.is_league_admin(v_row.user_id));
end $$;
revoke all on function public.admin_decide_league_admin_request(bigint, boolean) from public, anon, authenticated, service_role;

-- App Admin grants or revokes an existing account by email. The email is the account identity here.
create function public.admin_set_league_admin(p_email text, p_grant boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_app_admin();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_target uuid;
begin
  if p_grant is null then perform private.invalid('decision'); end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254 then
    perform private.invalid('email');
  end if;
  select id into v_target from auth.users where lower(btrim(email)) = v_email;
  if v_target is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  -- Lock the open request before the League Admin row, the same order as
  -- admin_decide_league_admin_request, so the two paths cannot deadlock.
  update public.captain_account_requests
     set status = case when p_grant then 'approved' else 'declined' end,
         decided_at = now(), decided_by = v_uid
   where user_id = v_target and status = 'pending';
  perform private.lock_league_admin(v_target);
  if p_grant then
    insert into public.league_admins (user_id, active, team_quota, granted_by)
    values (v_target, true, 5, v_uid)
    on conflict (user_id) do update
      set active = true,
          revoked_at = null,
          revoked_by = null,
          updated_at = now();
  else
    update public.league_admins
       set active = false,
           revoked_at = now(),
           revoked_by = v_uid,
           updated_at = now()
     where user_id = v_target;
  end if;
  -- v0.9.6 compatibility: keep the v0.9.5 audit action names; target and details stay the email.
  perform private.audit(null,
    case when p_grant then 'captain_account.grant' else 'captain_account.revoke' end,
    v_email, jsonb_build_object('email', v_email));
  return jsonb_build_object('ok', true, 'user_id', v_target, 'email', v_email,
                            'is_league_admin', private.is_league_admin(v_target));
end $$;
revoke all on function public.admin_set_league_admin(text, boolean) from public, anon, authenticated, service_role;

-- App Admin sets one account's allocation. An account without a League Admin row is not eligible.
create function public.admin_set_team_quota(p_email text, p_quota integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_app_admin();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_target uuid;
  v_row public.league_admins%rowtype;
  v_owned integer;
begin
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or char_length(v_email) > 254 then
    perform private.invalid('email');
  end if;
  if p_quota is null or p_quota < 0 or p_quota > 50 then
    return jsonb_build_object('ok', false, 'code', 'INVALID');
  end if;
  select id into v_target from auth.users where lower(btrim(email)) = v_email;
  if v_target is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  select * into v_row from public.league_admins where user_id = v_target for update;
  if v_row.user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_ELIGIBLE');
  end if;
  update public.league_admins
     set team_quota = p_quota, updated_at = now()
   where user_id = v_target;
  v_owned := private.owned_count(v_target);
  perform private.audit(null, 'league_admin.quota', v_email,
    jsonb_build_object('email', v_email, 'team_quota', p_quota, 'owned_count', v_owned));
  return jsonb_build_object('ok', true, 'team_quota', p_quota, 'owned_count', v_owned);
end $$;
revoke all on function public.admin_set_team_quota(text, integer) from public, anon, authenticated, service_role;

-- App Admin: every account ever granted, with its live owned count. Revoked rows keep their quota.
create function public.admin_list_league_admins() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_app_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'user_id', la.user_id,
      'email', lower(btrim(u.email)),
      'active', la.active,
      'team_quota', la.team_quota,
      'owned_count', private.owned_count(la.user_id)
    ) order by lower(btrim(u.email)), la.user_id)
    from public.league_admins la
    join auth.users u on u.id = la.user_id), '[]'::jsonb);
end $$;
revoke all on function public.admin_list_league_admins() from public, anon, authenticated, service_role;

-- App Admin: ownership metadata only. Roster, lineup and game contents are never selected.
create function public.admin_list_team_ownership() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_app_admin();
  return coalesce((select jsonb_agg(jsonb_build_object(
      'team_id', t.id,
      'name', t.name,
      'owner_email', lower(btrim(u.email)),
      'owner_is_league_admin', private.is_league_admin(t.owned_by),
      'member_count', (select count(*)::integer from public.team_members m where m.team_id = t.id),
      'needs_review', (
        not private.is_league_admin(t.owned_by)
        or not exists (
          select 1 from public.team_members m
           where m.team_id = t.id and m.user_id = t.owned_by and m.role = 'owner'
        )
        or private.owned_count(t.owned_by) > coalesce(
          (select la.team_quota from public.league_admins la where la.user_id = t.owned_by),
          0
        )
      )
    ) order by t.id)
    from public.teams t
    left join auth.users u on u.id = t.owned_by
    where t.deleted_at is null), '[]'::jsonb);
end $$;
revoke all on function public.admin_list_team_ownership() from public, anon, authenticated, service_role;

-- The accountable Owner transfers to an eligible League Admin by email.
create function public.transfer_team_ownership(p_team_id text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_team_owner(p_team_id);
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_target uuid;
begin
  select id into v_target from auth.users where lower(btrim(email)) = v_email;
  if v_target is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  return private.apply_ownership(p_team_id, v_target, v_uid, 'transfer');
end $$;
revoke all on function public.transfer_team_ownership(text, text) from public, anon, authenticated, service_role;

-- App Admin resolves ownership problems with the same rules and effects as a transfer.
create function public.admin_reassign_team_owner(p_team_id text, p_email text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_app_admin();
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_target uuid;
begin
  select id into v_target from auth.users where lower(btrim(email)) = v_email;
  if v_target is null then return jsonb_build_object('ok', false, 'code', 'NOT_FOUND'); end if;
  return private.apply_ownership(p_team_id, v_target, v_uid, 'reassign');
end $$;
revoke all on function public.admin_reassign_team_owner(text, text) from public, anon, authenticated, service_role;

-- Clients may execute exactly these PART A functions. All checks live inside SECURITY DEFINER bodies.
grant execute on function
  public.account_status(),
  public.request_league_admin(text),
  public.admin_list_league_admin_requests(),
  public.admin_decide_league_admin_request(bigint, boolean),
  public.admin_set_league_admin(text, boolean),
  public.admin_set_team_quota(text, integer),
  public.admin_list_league_admins(),
  public.admin_list_team_ownership(),
  public.transfer_team_ownership(text, text),
  public.admin_reassign_team_owner(text, text)
to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Task 2.4 PART B: v0.9.5 compatibility wrappers (Q-23).
-- Old clients keep the v0.9.5 RPC names and result keys. League Admin authorization and the
-- account status answer come from the PART A functions above; no wrapper keeps a second grant source.
-- ---------------------------------------------------------------------------------------------

-- The old request RPC keeps its already_captain_account key for an existing League Admin.
create or replace function public.request_captain_account(p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
begin
  v_result := public.request_league_admin(p_note);
  if v_result ? 'already_league_admin' then
    v_result := (v_result - 'already_league_admin')
      || jsonb_build_object('already_captain_account', v_result -> 'already_league_admin');
  end if;
  return v_result;
end $$;

-- Same keys as v0.9.5. The two account flags come from account_status; request fields come from
-- the caller's latest request row, and the request-only keys stay absent when there is none.
create or replace function public.captain_account_request_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_account jsonb;
  v_is_captain_account boolean;
  v_is_app_admin boolean;
  v_row public.captain_account_requests%rowtype;
begin
  v_account := public.account_status();
  v_is_captain_account := coalesce((v_account #>> '{league_admin,active}')::boolean, false);
  v_is_app_admin := coalesce((v_account ->> 'is_app_admin')::boolean, false);

  select * into v_row from public.captain_account_requests
   where user_id = v_uid order by created_at desc, id desc limit 1;
  if v_row.id is null then
    return jsonb_build_object('ok', true, 'status', 'none',
                              'is_captain_account', v_is_captain_account,
                              'is_app_admin', v_is_app_admin);
  end if;
  return jsonb_build_object('ok', true, 'request_id', v_row.id, 'status', v_row.status, 'note', v_row.note,
                            'created_at', v_row.created_at, 'decided_at', v_row.decided_at,
                            'is_captain_account', v_is_captain_account,
                            'is_app_admin', v_is_app_admin);
end $$;

-- Map the League Admin flag back to the v0.9.5 name without changing any other key or row order.
create or replace function public.admin_list_captain_account_requests() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rows jsonb;
begin
  v_rows := public.admin_list_league_admin_requests();
  return coalesce((
    select jsonb_agg(
             (r.elem - 'is_league_admin')
               || jsonb_build_object('is_captain_account', r.elem -> 'is_league_admin')
             order by r.ord)
      from jsonb_array_elements(v_rows) with ordinality as r(elem, ord)
  ), '[]'::jsonb);
end $$;

-- The delegated App Admin check runs first. A successful approval clears the old allowlist source
-- for the request email and records the legacy can_create_teams flag, as v0.9.5 did; a decline or a
-- refusal changes no grant source. The flag is compatibility metadata only: is_team_admin answers
-- from the League Admin row.
create or replace function public.admin_decide_captain_account_request(p_request_id bigint, p_approve boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_user uuid;
  v_email text;
begin
  v_result := public.admin_decide_league_admin_request(p_request_id, p_approve);
  if p_approve and coalesce((v_result ->> 'ok')::boolean, false) then
    select r.user_id, r.email into v_user, v_email
      from public.captain_account_requests r where r.id = p_request_id;
    if v_user is not null then
      update auth.users
         set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('can_create_teams', true)
       where id = v_user;
    end if;
    if v_email is not null then
      delete from private.signup_allowlist a where a.email = v_email;
    end if;
  end if;
  if v_result ? 'is_league_admin' then
    v_result := (v_result - 'is_league_admin')
      || jsonb_build_object('is_captain_account', v_result -> 'is_league_admin');
  end if;
  return v_result;
end $$;

-- The delegated function preserves NOT_FOUND, malformed-input and App Admin behavior. v0.9.5 also
-- set the legacy can_create_teams flag and removed the allowlist source after a found account was
-- granted or revoked, so do that here. The flag is compatibility metadata only: is_team_admin answers
-- from the League Admin row.
create or replace function public.admin_set_captain_account(p_email text, p_grant boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_target uuid;
begin
  v_result := public.admin_set_league_admin(p_email, p_grant);
  if coalesce((v_result ->> 'ok')::boolean, false) then
    v_target := (v_result ->> 'user_id')::uuid;
    update auth.users
       set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('can_create_teams', p_grant)
     where id = v_target;
    delete from private.signup_allowlist a where a.email = v_result ->> 'email';
  end if;
  if v_result ? 'is_league_admin' then
    v_result := (v_result - 'is_league_admin')
      || jsonb_build_object('is_captain_account', v_result -> 'is_league_admin');
  end if;
  return v_result;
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