-- ScoreKeeper v0.9.5 · development-only first App Admin bootstrap (B-109).
--
-- NEVER run this file against production. Production bootstraps its own administrator with explicit SQL
-- (docs/cloud/runbook.md, S2 step 7 / D1). deploy.yml applies this file only when TARGET=development,
-- after the migrations of the same commit.
--
-- Idempotent, and safe on every development deploy:
--   1. Lets diamond.scorekeeper@gmail.com sign up while sign-up is invitation-only, if the account does not exist yet.
--   2. Once the account exists, grants app_metadata is_app_admin=true and can_create_teams=true.
--   3. Removes the allowlist row once the app_metadata admin flag is present. private.is_team_admin ORs the allowlist
--      with can_create_teams, so leaving the row would make a later revocation ineffective.
begin;

insert into private.signup_allowlist (email, note)
values ('diamond.scorekeeper@gmail.com', 'v0.9.5 development App Admin bootstrap')
on conflict (email) do nothing;

update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
                           || jsonb_build_object('is_app_admin', true)
                           || case when coalesce(raw_app_meta_data ->> 'is_app_admin', '') = 'true'
                                   then '{}'::jsonb
                                   else jsonb_build_object('can_create_teams', true)
                              end
 where lower(btrim(email)) = 'diamond.scorekeeper@gmail.com';

delete from private.signup_allowlist a
 where a.email = 'diamond.scorekeeper@gmail.com'
   and exists (select 1 from auth.users u
                where lower(btrim(u.email)) = a.email
                  and coalesce(u.raw_app_meta_data ->> 'is_app_admin', '') = 'true');

commit;
