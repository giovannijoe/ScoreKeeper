-- ScoreKeeper v0.9.0 · Milestone 2 · 3 of 3: invitation-only sign-up.
--
-- Supabase Auth calls this function (Before User Created hook, available on the Free plan) before it
-- creates any account. An account is created only for an email that has an open, unexpired
-- invitation, or that is on the bootstrap list (the first owner, added by hand in the SQL editor).
-- Existing users are not affected: the hook runs only when a NEW user would be created.
--
-- Enable it per project in the dashboard: Authentication > Hooks > Before User Created >
-- Postgres function `private.hook_before_user_created`. (Runbook, Milestone 5.)

create function private.hook_before_user_created(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_email text := lower(btrim(coalesce(event -> 'user' ->> 'email', '')));
begin
  if v_email <> '' and (
       exists (select 1 from private.signup_allowlist a where a.email = v_email)
       or exists (select 1 from public.team_invitations i
                  join public.teams t on t.id = i.team_id and t.deleted_at is null
                  where i.email = v_email and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())) then
    return '{}'::jsonb;
  end if;
  -- One answer for every refusal, so the response never says whether an invitation exists.
  return jsonb_build_object('error', jsonb_build_object('http_code', 403,
    'message', 'ScoreKeeper is invitation-only. Ask your team owner for an invitation.'));
end $$;

revoke all on function private.hook_before_user_created(jsonb) from public, anon, authenticated, service_role;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.hook_before_user_created(jsonb) to supabase_auth_admin;
