-- Public rule templates. A template ID belongs to the catalog, not to a team.
create table public.rule_templates (
  template_id text not null check (template_id ~ '^template-[a-z0-9-]{1,70}$'),
  version integer not null check (version between 1 and 100000),
  body jsonb not null,
  published_at timestamptz not null default now(),
  primary key (template_id, version)
);

alter table public.rule_templates enable row level security;
create policy rule_templates_read on public.rule_templates for select to anon, authenticated using (true);
revoke all on public.rule_templates from public, anon, authenticated, service_role;
grant select on public.rule_templates to anon, authenticated;
create trigger rule_templates_insert_only before update or delete on public.rule_templates
  for each row execute function private.reject_change();

-- An App Admin can delegate a template, including its first publication, to an active League Admin.
create table public.rule_template_publishers (
  template_id text not null check (template_id ~ '^template-[a-z0-9-]{1,70}$'),
  user_id uuid not null references public.league_admins(user_id) on delete cascade,
  primary key (template_id, user_id)
);
alter table public.rule_template_publishers enable row level security;
revoke all on public.rule_template_publishers from public, anon, authenticated, service_role;

create function public.rule_template_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
begin
  return jsonb_build_object('is_app_admin', private.is_app_admin(v_uid), 'template_ids',
    coalesce((select jsonb_agg(template_id order by template_id) from public.rule_template_publishers
      where user_id = v_uid and private.is_league_admin(v_uid)), '[]'::jsonb));
end $$;

create function public.set_rule_template_publisher(p_template_id text, p_email text, p_grant boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := private.require_app_admin();
  v_recipient uuid;
begin
  if p_template_id is null or p_template_id !~ '^template-[a-z0-9-]{1,70}$' or p_grant is null then
    perform private.invalid('template publisher');
  end if;
  select id into v_recipient from auth.users where lower(email) = lower(btrim(p_email));
  if v_recipient is null or (p_grant and not private.is_league_admin(v_recipient)) then
    perform private.invalid('Select an active League Admin');
  end if;
  if p_grant then
    insert into public.rule_template_publishers (template_id, user_id) values (p_template_id, v_recipient) on conflict do nothing;
  else
    delete from public.rule_template_publishers where template_id = p_template_id and user_id = v_recipient;
  end if;
  perform private.audit(null, 'template.publisher', p_template_id, jsonb_build_object('actor', v_actor, 'user_id', v_recipient, 'granted', p_grant));
end $$;

create function public.publish_rule_template(p_profile jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_id text := p_profile ->> 'profileId';
  v_version integer;
  v_existing jsonb;
  v_gameplay jsonb := p_profile -> 'gameplay';
begin
  if not private.is_app_admin(v_uid) and not (
    private.is_league_admin(v_uid) and exists (
      select 1 from public.rule_template_publishers where template_id = v_id and user_id = v_uid
    )
  ) then
    raise exception 'FORBIDDEN' using errcode = '42501';
  end if;
  if v_id is null or v_id !~ '^template-[a-z0-9-]{1,70}$'
    or jsonb_typeof(p_profile) is distinct from 'object' or octet_length(p_profile::text) > 65536
    or jsonb_typeof(p_profile -> 'version') is distinct from 'number'
    or (p_profile ->> 'version') !~ '^[1-9][0-9]{0,5}$'
    or not coalesce(char_length(btrim(p_profile ->> 'name')) between 1 and 80, false)
    or jsonb_typeof(p_profile -> 'provenance') is distinct from 'string'
    or coalesce(p_profile ->> 'status', '') not in ('draft', 'partly-confirmed')
    or jsonb_typeof(p_profile -> 'fieldStatus') is distinct from 'object'
    or jsonb_typeof(p_profile -> 'notes') is distinct from 'object'
    or (p_profile ? 'basedOn' and coalesce(p_profile ->> 'basedOn', '') not in ('NSA', 'SPN', 'USSSA'))
    or jsonb_typeof(v_gameplay) is distinct from 'object'
    or not (v_gameplay ?& array['innings','runCap','openLastInning','fence','absence','reentry','coed','time','mercy','calledScore'])
    or jsonb_typeof(v_gameplay -> 'fence') is distinct from 'object'
    or jsonb_typeof(v_gameplay -> 'absence') is distinct from 'object'
    or jsonb_typeof(v_gameplay -> 'coed') is distinct from 'object'
    or jsonb_typeof(v_gameplay -> 'time') is distinct from 'object'
    or jsonb_typeof(v_gameplay -> 'mercy') is distinct from 'object'
  then perform private.invalid('rule template'); end if;
  v_version := (p_profile ->> 'version')::integer;
  if v_version > 100000 then perform private.invalid('rule template version'); end if;
  -- Scorekeeping preferences are team defaults or game choices.
  if exists (select 1 from jsonb_each(p_profile -> 'notes') where jsonb_typeof(value) <> 'string') then
    perform private.invalid('rule template notes');
  end if;
  select jsonb_object_agg(key, value) into p_profile from jsonb_each(p_profile)
    where key in ('profileId','version','name','provenance','status','basedOn','fieldStatus','notes','gameplay');
  p_profile := jsonb_set(p_profile, '{gameplay,roeEnabled}', 'false'::jsonb)
    || jsonb_build_object('extraErrorRbi', 'inherit');
  select body into v_existing from public.rule_templates where template_id = v_id and version = v_version;
  if found and v_existing = p_profile then return jsonb_build_object('ok', true, 'created', false); end if;
  if v_version <> coalesce((select max(version) from public.rule_templates where template_id = v_id),
       case when v_id like 'template-seed-%' then 1 else 0 end) + 1 then
    return jsonb_build_object('ok', false, 'code', 'PROFILE_VERSION_EXISTS');
  end if;
  insert into public.rule_templates (template_id, version, body) values (v_id, v_version, p_profile)
    on conflict do nothing;
  if not found then
    select body into v_existing from public.rule_templates where template_id = v_id and version = v_version;
    return case when v_existing = p_profile then jsonb_build_object('ok', true, 'created', false)
      else jsonb_build_object('ok', false, 'code', 'PROFILE_VERSION_EXISTS') end;
  end if;
  perform private.audit(null, 'template.publish', v_id, jsonb_build_object('version', v_version));
  return jsonb_build_object('ok', true, 'created', true);
end $$;

revoke all on function public.rule_template_access(), public.set_rule_template_publisher(text, text, boolean),
  public.publish_rule_template(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.rule_template_access(), public.set_rule_template_publisher(text, text, boolean),
  public.publish_rule_template(jsonb) to authenticated;

alter table public.teams add column roe_default boolean;

-- Keep the older update_team signature and its defaults for pilot devices.
create function public.update_team_with_roe(p_team_id text, p_expected_row_version bigint, p_name text,
  p_player_order jsonb, p_default_lineup jsonb, p_mutation_id uuid, p_team_type text, p_roe_default boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_result jsonb;
begin
  perform private.require_role(p_team_id, 'co_captain');
  v_result := private.mutation_result(v_uid, p_mutation_id, 'update_team_with_roe');
  if v_result is not null then return v_result; end if;
  perform 1 from public.teams where id = p_team_id for update;
  select result into v_result from public.client_mutations
    where user_id = v_uid and mutation_id = p_mutation_id and fn = 'update_team_with_roe';
  if v_result is not null then return v_result; end if;
  v_result := public.update_team(p_team_id, p_expected_row_version, p_name, p_player_order, p_default_lineup, null, p_team_type);
  if (v_result ->> 'ok')::boolean then
    update public.teams set roe_default = p_roe_default where id = p_team_id;
    return private.remember_mutation(v_uid, p_mutation_id, 'update_team_with_roe', v_result);
  end if;
  return v_result;
end $$;
revoke all on function public.update_team_with_roe(text, bigint, text, jsonb, jsonb, uuid, text, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.update_team_with_roe(text, bigint, text, jsonb, jsonb, uuid, text, boolean) to authenticated;
