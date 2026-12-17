-- ScoreKeeper v0.9.5 database tests · 09 scheduled games (SK-10) and Captain-account administration (B-109).
-- Every role × every new write, plus another team's Captain and an App Admin. One transaction, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(82);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('95000000-0000-4000-8000-000000000001', 'v95.captain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000002', 'v95.cocaptain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000003', 'v95.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000004', 'v95.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000005', 'v95.other@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000006', 'v95.admin@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"is_app_admin": true}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000007', 'v95.applicant@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000008', 'v95.allowlisted@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000009', 'v95.declined@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('95000000-0000-4000-8000-000000000010', 'v95.nonowner.captain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into private.signup_allowlist (email, note) values
  ('v95.allowlisted@test.local', 'test both grant sources'),
  ('v95.declined@test.local', 'independent grant source');
insert into public.teams (id, name, created_by) values
  ('t95', 'Nine Five', '95000000-0000-4000-8000-000000000001'),
  ('t95x', 'Other Nine Five', '95000000-0000-4000-8000-000000000005'),
  ('t95full', 'Full Schedule', '95000000-0000-4000-8000-000000000001');
insert into public.team_members (team_id, user_id, role) values
  ('t95', '95000000-0000-4000-8000-000000000001', 'owner'),
  ('t95', '95000000-0000-4000-8000-000000000002', 'co_captain'),
  ('t95', '95000000-0000-4000-8000-000000000003', 'scorer'),
  ('t95', '95000000-0000-4000-8000-000000000004', 'viewer'),
  ('t95x', '95000000-0000-4000-8000-000000000005', 'owner'),
  ('t95full', '95000000-0000-4000-8000-000000000001', 'owner'),
  ('t95', '95000000-0000-4000-8000-000000000010', 'owner');
insert into public.scheduled_games (team_id, plan_id, opponent, game_date, side, profile_id, profile_version, created_by)
select 't95full', 'full-' || g, 'Full', '2026-06-01', 'away', 'seed-generic', 1, '95000000-0000-4000-8000-000000000001'
from generate_series(1, 200) g;

-- v0.9.6: migrate the legacy app_metadata/allowlist grants to League Admin rows and set owned_by
-- before any assertion. The non-owner Captain fixture deliberately has no legacy grant.
do $$ begin perform private.v096_backfill(); end $$;

-- ===== Scheduled games: Captain/Co-Captain writes, everyone reads, Scorer starts =====
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_scheduled_game('t95', 'plan-a', 0, 'Owls', '2026-06-01', '18:30', 'away', 'seed-generic', 1, '["p1","p2"]'::jsonb, '["p3"]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '1 a Co-Captain creates a scheduled game');
select is(public.save_scheduled_game('t95', 'plan-b', 0, 'Hawks', '2026-06-01', '20:30', 'home', 'seed-generic', 1, '["p2"]'::jsonb, '["p1"]'::jsonb, '["p3"]'::jsonb) ->> 'row_version', '1', '2 a second scheduled game starts at row version 1');
reset role;
select is((select concat_ws('|', opponent, game_date, game_time, side, profile_id, profile_version,
                  array_to_string(lineup, ','), array_to_string(bench, ','), array_to_string(not_attending, ','), status, row_version)
           from public.scheduled_games where team_id = 't95' and plan_id = 'plan-a'),
          'Owls|2026-06-01|18:30|away|seed-generic|1|p1,p2|p3||scheduled|1',
          '3 every scheduled field is stored as given');
set local role authenticated;
select throws_ok($$ insert into public.scheduled_games (team_id, plan_id, opponent, game_date, side, profile_id, profile_version, created_by)
                   values ('t95', 'direct', 'Direct', '2026-06-01', 'away', 'seed-generic', 1, '95000000-0000-4000-8000-000000000001') $$,
                '42501', null, '4 a client cannot insert a scheduled row directly');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_scheduled_game('t95', 'plan-c', 0, 'Nope', '2026-06-02', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) $$,
                '42501', 'FORBIDDEN', '5 a Scorer cannot create a scheduled game');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_scheduled_game('t95', 'plan-c', 0, 'Nope', '2026-06-02', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) $$,
                '42501', 'FORBIDDEN', '6 a Viewer cannot create a scheduled game');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_scheduled_game('t95', 'plan-c', 0, 'Nope', '2026-06-02', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) $$,
                '42501', 'FORBIDDEN', '7 another team''s Captain cannot write this team''s schedule');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_scheduled_game('t95', 'plan-a', 1, 'Owls', '2026-06-01', '19:00', 'away', 'seed-generic', 1, '["p1","p2"]'::jsonb, '["p3"]'::jsonb, '[]'::jsonb) ->> 'row_version', '2', '8 an edit with the current row version succeeds');
select is(public.save_scheduled_game('t95', 'plan-a', 1, 'Owls', '2026-06-01', '19:00', 'away', 'seed-generic', 1, '["p1"]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'code', 'ROW_VERSION_CONFLICT', '9 a stale edit is a conflict, never an overwrite');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.scheduled_games where team_id = 't95'), 2, '10 a Viewer reads the team''s schedule');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.scheduled_games where team_id = 't95'), 0, '11 another team sees no schedule rows');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.start_scheduled_game('t95', 'plan-a', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95a","teamName":"Nine Five","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"}],"lineup":[{"slotId":"s1","playerId":"p1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'ok', 'true', '12 a Scorer starts the prepared game');
select is(public.start_scheduled_game('t95', 'plan-a', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95a","teamName":"Nine Five","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"}],"lineup":[{"slotId":"s1","playerId":"p1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'already_started', 'true', '13 an offline retry of the same plan and game id is idempotent');
select is(public.start_scheduled_game('t95', 'plan-a', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95a-other","teamName":"Nine Five","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'code', 'PLAN_ALREADY_STARTED', '14 a different game id cannot start the same plan');
reset role;
select is((select concat_ws('|', status, started_game_id, row_version) from public.scheduled_games where team_id = 't95' and plan_id = 'plan-a'), 'started|g95a|3', '15 starting links the plan to the one game');
select is((select count(*)::int from public.games where team_id = 't95'), 1, '16 all three start calls still leave exactly one game');
select is((select config ->> 'opponent' from public.games where id = 'g95a'), 'Owls', '17 the game carries the prepared opponent');
-- Same-id retry: same config returns the stored game; a different config is ID_TAKEN and changes nothing.
create temporary table v95_before_retry as
  select config, config_hash from public.games where id = 'g95a';
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.start_scheduled_game('t95', 'plan-a', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95a","teamName":"Nine Five","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"}],"lineup":[{"slotId":"s1","playerId":"p1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'created', 'false', '17b a same-id retry reports created=false');
select is(public.start_scheduled_game('t95', 'plan-a', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95a","teamName":"Nine Five","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"}],"lineup":[{"slotId":"s1","playerId":"p1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'config_hash', (select config_hash from public.games where id = 'g95a'), '17c a same-id retry returns the stored config hash');
select is(public.start_scheduled_game('t95', 'plan-a', 'dev-s', (select config from public.games where id = 'g95a')) ->> 'plan_row_version', '3', '17c2 a same-id retry returns the current plan row version');
select is(public.start_scheduled_game('t95', 'plan-a', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95a","teamName":"Nine Five","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'code', 'ID_TAKEN', '17d a same-id retry with a different config is ID_TAKEN');
select throws_ok($$ select public.start_scheduled_game('t95', 'plan-a', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95a","teamName":"Nine Five","opponent":"Wrong","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) $$,
                '22023', null, '17e a retry must still match the plan opponent, date and side');
reset role;
select is((select config from public.games where id = 'g95a'), (select config from v95_before_retry), '17f the refused retry did not change the game config');
select is((select config_hash from public.games where id = 'g95a'), (select config_hash from v95_before_retry), '17g the refused retry did not change the config hash');
select is((select concat_ws('|', status, started_game_id, row_version) from public.scheduled_games where team_id = 't95' and plan_id = 'plan-a'), 'started|g95a|3', '17h the refused retry did not change the plan');
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.start_scheduled_game('t95', 'plan-b', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95b","teamName":"Nine Five","opponent":"Wrong","date":"2026-06-01","side":"home","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) $$,
                '22023', null, '18 a game cannot start with a different opponent than its plan');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_scheduled_game('t95', 'plan-a', 3, 'Owls', '2026-06-01', '19:00', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, true) ->> 'code', 'ALREADY_STARTED', '19 a started plan cannot be edited or cancelled as scheduled metadata');
select is(public.save_scheduled_game('t95', 'plan-b', 1, 'Hawks', '2026-06-01', '20:30', 'home', 'seed-generic', 1, '["p2"]'::jsonb, '["p1"]'::jsonb, '["p3"]'::jsonb, true) ->> 'row_version', '2', '20 a Co-Captain cancels an unstarted plan');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.start_scheduled_game('t95', 'plan-b', 'dev-s', '{"schema":4,"engine":"diamond-v4","id":"g95b","teamName":"Nine Five","opponent":"Hawks","date":"2026-06-01","side":"home","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'code', 'PLAN_CANCELLED', '21 a cancelled plan cannot start');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.start_scheduled_game('t95', 'plan-b', 'dev-v', '{"schema":4,"engine":"diamond-v4","id":"g95v","teamName":"Nine Five","opponent":"Hawks","date":"2026-06-01","side":"home","roster":[],"lineup":[]}'::jsonb) $$,
                '42501', 'FORBIDDEN', '22 a Viewer cannot start a scheduled game');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_scheduled_game('t95full', 'one-too-many', 0, 'Full', '2026-06-02', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'code', 'QUOTA', '23 the schedule quota stops a 201st row');
reset role;
select is((select count(*)::int from public.games where team_id = 't95'), 1, '24 refused starts created no extra game');
select is((select count(*)::int from public.scheduled_games where team_id = 't95' and deleted_at is not null), 1, '25 only the cancelled plan is soft-deleted');

-- ===== Captain-account administration: App Admin only, both grant sources revoked =====
select is(array[private.is_app_admin('95000000-0000-4000-8000-000000000006'), private.is_app_admin('95000000-0000-4000-8000-000000000001')], array[true, false], '26 App Admin is app_metadata, not team ownership');
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.captain_account_request_status() ->> 'status', 'none', '27 an account with no request sees none');
select throws_ok($$ select public.admin_list_captain_account_requests() $$, '42501', 'FORBIDDEN', '28 a Scorer cannot list requests');
select throws_ok($$ select public.admin_set_captain_account('v95.applicant@test.local', true) $$, '42501', 'FORBIDDEN', '29 a Scorer cannot grant Captain accounts');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select is(public.request_captain_account('Please') ->> 'status', 'pending', '30 a signed-in account requests a Captain account');
select is(public.request_captain_account('Again') ->> 'request_id', public.request_captain_account('Again') ->> 'request_id', '31 repeating a pending request is idempotent');
select is((select count(*)::int from public.captain_account_requests where user_id = '95000000-0000-4000-8000-000000000007'), 1, '32 the requester sees their own row');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.captain_account_requests where user_id = '95000000-0000-4000-8000-000000000007'), 0, '33 another account cannot read the request');
select throws_ok($$ select public.admin_decide_captain_account_request(1, true) $$, '42501', 'FORBIDDEN', '34 a non-admin cannot decide a request');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(public.admin_list_captain_account_requests()) r
           where r ->> 'email' = 'v95.applicant@test.local' and r ->> 'note' = 'Please'), 1, '35 the App Admin sees the request and its note');
select is(public.admin_decide_captain_account_request((select (r ->> 'request_id')::bigint from jsonb_array_elements(public.admin_list_captain_account_requests()) r where r ->> 'email' = 'v95.applicant@test.local'), true) ->> 'status', 'approved', '36 the App Admin approves the request');
select is(public.admin_decide_captain_account_request((select (r ->> 'request_id')::bigint from jsonb_array_elements(public.admin_list_captain_account_requests()) r where r ->> 'email' = 'v95.applicant@test.local'), true) ->> 'code', 'ALREADY_DECIDED', '37 a decided request is not decided twice');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select is(public.can_create_teams() ->> 'can_create_teams', 'true', '38 approval really grants team creation');
select is(public.captain_account_request_status() ->> 'is_captain_account', 'true', '39 the requester sees the approved state');
reset role;
select is((select count(*)::int from public.audit_log where action = 'captain_account.approve' and target = (select id::text from public.captain_account_requests where email = 'v95.applicant@test.local') and details ->> 'email' = 'v95.applicant@test.local'), 1, '39b the approval is audited');
insert into public.captain_account_requests (user_id, email, note)
values ('95000000-0000-4000-8000-000000000009', 'v95.declined@test.local', 'independent grant');
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_decide_captain_account_request((select (r ->> 'request_id')::bigint from jsonb_array_elements(public.admin_list_captain_account_requests()) r where r ->> 'email' = 'v95.declined@test.local'), false) ->> 'status', 'declined', '39c an App Admin declines a request');
reset role;
select is(private.is_captain_account('95000000-0000-4000-8000-000000000009'), true, '39d declining does not undo an independent Captain-account grant');
select is((select raw_app_meta_data ->> 'can_create_teams' from auth.users where id = '95000000-0000-4000-8000-000000000009'), 'true', '39e declining leaves app_metadata can_create_teams true');
select is((select count(*)::int from private.signup_allowlist where email = 'v95.declined@test.local'), 1, '39f declining leaves the independent allowlist row');
select is((select count(*)::int from public.audit_log where action = 'captain_account.decline' and details ->> 'email' = 'v95.declined@test.local'), 1, '39g the decline is audited');
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_captain_account('v95.allowlisted@test.local', true) ->> 'is_captain_account', 'true', '40 an App Admin grants by email');
select is(public.admin_set_captain_account('v95.allowlisted@test.local', false) ->> 'is_captain_account', 'false', '41 the same screen revokes it');
reset role;
select is((select count(*)::int from private.signup_allowlist where email = 'v95.allowlisted@test.local'), 0, '42 revoke removes the allowlist source too');
select is(private.is_captain_account('95000000-0000-4000-8000-000000000008'), false, '43 revocation really removes both ORed sources');
select is((select count(*)::int from public.audit_log where action = 'captain_account.grant' and target = 'v95.allowlisted@test.local'), 1, '43b a direct grant is audited');
select is((select count(*)::int from public.audit_log where action = 'captain_account.revoke' and target = 'v95.allowlisted@test.local'), 1, '43c a direct revoke is audited');
-- Both sources present at once: one revoke must clear both.
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"can_create_teams": true}'::jsonb
 where id = '95000000-0000-4000-8000-000000000008';
insert into private.signup_allowlist (email, note) values ('v95.allowlisted@test.local', 'both sources before revoke');
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_captain_account('v95.allowlisted@test.local', false) ->> 'is_captain_account', 'false', '43d revoking an account with both sources removes the capability');
reset role;
select is((select coalesce(raw_app_meta_data ->> 'can_create_teams', '') from auth.users where id = '95000000-0000-4000-8000-000000000008'), 'false', '43e revoke clears app_metadata can_create_teams');
select is((select count(*)::int from private.signup_allowlist where email = 'v95.allowlisted@test.local'), 0, '43f revoke clears the allowlist row when both sources were present');
select is((select count(*)::int from public.audit_log where action = 'captain_account.revoke' and target = 'v95.allowlisted@test.local'), 2, '43g the second revoke is audited too');
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select is(public.request_captain_account() ->> 'status', 'approved', '44 an existing Captain account needs no second request');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_captain_account('nobody@test.local', true) ->> 'code', 'NOT_FOUND', '45 an unknown email is reported, not silently created');
select throws_ok($$ select public.admin_set_captain_account('not-an-email', true) $$, '22023', null, '46 a malformed email is refused before any write');
reset role;
select is((select count(*)::int from public.team_members where user_id = '95000000-0000-4000-8000-000000000007'), 0, '47 a Captain account grants no team membership or role');
select is((select count(*)::int from public.captain_account_requests where status = 'pending'), 0, '48 the approved request is no longer pending');
select is((select count(*)::int from public.captain_account_requests where status = 'approved'), 1, '49 one request is approved');
select is((select count(*)::int from public.captain_account_requests where decided_by = '95000000-0000-4000-8000-000000000006'), 2, '50 both decisions are attributed to the App Admin');
select is((select count(*)::int from public.scheduled_games), 202, '51 the scheduling tests left only their own two rows plus the quota fixture');

-- ===== Q-17: a non-owner Captain cannot delete the team or manage Captains =====
-- Q-17 / Requirements 9.3/9.4: ...010 holds the Captain team role in t95 but is neither the
-- creator/owned_by nor a League Admin. Only the accountable Owner keeps delete and Captain management.
-- Placed after every count assertion so the fixtures and audit/request visibility above are unchanged.
reset role;
select is(private.is_league_admin('95000000-0000-4000-8000-000000000010'), false, 'Q-17 a non-owner Captain is not automatically a League Admin');
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000010","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.delete_team('t95') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot delete the team');
select throws_ok($$ select public.create_invitation('t95', 'v95.q17.owner@test.local', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot invite a Captain');
select throws_ok($$ select public.change_role('t95', '95000000-0000-4000-8000-000000000003', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot promote to Captain');
select throws_ok($$ select public.change_role('t95', '95000000-0000-4000-8000-000000000010', 'scorer') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot demote a Captain');
select throws_ok($$ select public.remove_member('t95', '95000000-0000-4000-8000-000000000001') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot remove a Captain');
reset role;
select set_config('request.jwt.claims', '{"sub":"95000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_invitation('t95', 'v95.q17.owner@test.local', 'owner') ->> 'ok', 'true', 'Q-17 the accountable Owner can invite a Captain');
select is(public.change_role('t95', '95000000-0000-4000-8000-000000000003', 'owner') ->> 'ok', 'true', 'Q-17 the accountable Owner can promote to Captain');
select is(public.change_role('t95', '95000000-0000-4000-8000-000000000003', 'scorer') ->> 'ok', 'true', 'Q-17 the accountable Owner can demote a Captain');
select is(public.remove_member('t95', '95000000-0000-4000-8000-000000000010') ->> 'ok', 'true', 'Q-17 the accountable Owner can remove a non-owner Captain');
select is(public.delete_team('t95') ->> 'ok', 'true', 'Q-17 the accountable Owner can delete the team');

reset role;
select * from finish();
rollback;