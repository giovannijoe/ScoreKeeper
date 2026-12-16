-- ScoreKeeper v0.9.6 · development-only first App Admin bootstrap (B-109, B-205).
--
-- NEVER run this file against production. Production bootstraps its own administrator with explicit SQL
-- (docs/cloud/runbook.md, S2 step 7 / D1). deploy.yml applies this file only when TARGET=development,
-- after the migrations of the same commit.
--
-- Idempotent, and safe on every development deploy:
--   1. Lets diamond.scorekeeper@gmail.com sign up while sign-up is invitation-only, if the account does not exist yet.
--   2. Once the account exists, grants app_metadata is_app_admin=true.
--   3. Makes that account a League Admin through public.league_admins, the sole source of the ability to create
--      cloud teams. A new row gets the default quota of 5. An existing row is reactivated by clearing its
--      revocation fields while keeping its team_quota and granted_at/granted_by values.
--   4. Removes the allowlist row once the app_metadata admin flag is present. The allowlist only permits
--      sign-up; it no longer grants team creation.
begin;

insert into private.signup_allowlist (email, note)
values ('diamond.scorekeeper@gmail.com', 'v0.9.6 development App Admin bootstrap')
on conflict (email) do nothing;

update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || jsonb_build_object('is_app_admin', true)
 where lower(btrim(email)) = 'diamond.scorekeeper@gmail.com';

insert into public.league_admins (user_id, active, team_quota, granted_by)
select u.id, true, 5, null
  from auth.users u
 where lower(btrim(u.email)) = 'diamond.scorekeeper@gmail.com'
on conflict (user_id) do update
  set active = true,
      revoked_at = null,
      revoked_by = null,
      updated_at = now();

delete from private.signup_allowlist a
 where a.email = 'diamond.scorekeeper@gmail.com'
   and exists (select 1 from auth.users u
                where lower(btrim(u.email)) = a.email
                  and coalesce(u.raw_app_meta_data ->> 'is_app_admin', '') = 'true');

commit;
