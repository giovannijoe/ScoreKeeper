-- ScoreKeeper v0.9.6 database tests · 10 League Admin, accountable Owner and the Q-17 permission matrix.
-- Test-first: this file is written before migration 20261216000100 and fails until it lands.
-- One transaction, rolled back. Covers requirements 1.1-1.5, 2.1-2.9, 3.1-3.6, 4.1-4.5, 5.1-5.4,
-- 6.1-6.7, 6.9, 7.1-7.5, 8.1-8.4, 9.1-9.5, 9.7 and 10.1-10.4. Real concurrent quota races are in
-- tests/v09/contract.ts (task 2.9); migration/backfill cases are added by task 2.2.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(371);

-- ===== People =====
insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('96000000-0000-4000-8000-000000000001', 'v96.admin@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"is_app_admin": true}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000002', 'v96.owner@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000003', 'v96.recipient@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000004', 'v96.carrgiancarlog@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000005', 'v96.cocaptain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000006', 'v96.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000007', 'v96.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000008', 'v96.other@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000009', 'v96.applicant@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000010', 'v96.declined@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000011', 'v96.revoked@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000012', 'v96.outsider@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000013', 'v96.quota@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000014', 'v96.pending2@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000021', 'v96.member1@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000022', 'v96.member2@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000023', 'v96.member3@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000024', 'v96.member4@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000025', 'v96.member5@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000026', 'v96.member6@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000027', 'v96.member7@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000028', 'v96.member8@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000029', 'v96.member9@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);

-- ===== 1. League Admin is one server-side source of truth (req 1.1-1.5) =====
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_league_admin('v96.owner@test.local', true) ->> 'ok', 'true', '1.1a an App Admin grants League Admin by email');
select is(public.admin_set_league_admin('v96.recipient@test.local', true) ->> 'ok', 'true', '1.1b a second League Admin is granted');
select is(public.admin_set_league_admin('v96.other@test.local', true) ->> 'ok', 'true', '1.1c another League Admin is granted');
select is(public.admin_set_league_admin('v96.revoked@test.local', true) ->> 'ok', 'true', '1.1d the future revoked account is granted');
select is(public.admin_set_league_admin('v96.quota@test.local', true) ->> 'ok', 'true', '1.1e the quota account is granted');
select is(public.admin_set_league_admin('nobody@test.local', true) ->> 'code', 'NOT_FOUND', '1.1f an unknown email is reported, not created');
select throws_ok($$ select public.admin_set_league_admin('not-an-email', true) $$, '22023', null, '1.1g a malformed email is refused before any write');
reset role;
select is(private.is_league_admin('96000000-0000-4000-8000-000000000002'), true, '1.1h an active row makes a League Admin');
select is(private.is_team_admin('96000000-0000-4000-8000-000000000002'), true, '1.2a is_team_admin answers from the League Admin row');
select is(private.is_captain_account('96000000-0000-4000-8000-000000000002'), true, '1.2b is_captain_account gives the same answer');
select is(private.is_team_admin('96000000-0000-4000-8000-000000000012'), false, '1.2c a Standard User is not a team admin');
select is(private.is_league_admin('96000000-0000-4000-8000-000000000001'), false, '1.3a App Admin is independent of League Admin');
select is(private.is_app_admin('96000000-0000-4000-8000-000000000002'), false, '1.3b a League Admin is not an App Admin');
select ok(not has_function_privilege('authenticated', 'private.is_league_admin(uuid)', 'EXECUTE'), '1.1i the League Admin helper is private');
select ok(not has_function_privilege('authenticated', 'private.owned_count(uuid)', 'EXECUTE'), '1.1j the ownership counter is private');
select ok(not has_function_privilege('authenticated', 'private.require_team_owner(text)', 'EXECUTE'), '1.1k the Owner guard is private');
select ok(not has_function_privilege('authenticated', 'private.apply_ownership(text,uuid,uuid,text)', 'EXECUTE'), '1.1l ownership changes are private');
select ok(not has_function_privilege('authenticated', 'private.v096_backfill()', 'EXECUTE'), '1.1m the backfill is private');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ insert into public.league_admins (user_id) values ('96000000-0000-4000-8000-000000000012') $$, '42501', null, '1.4a no direct insert of League Admin rows');
select throws_ok($$ update public.league_admins set active = false $$, '42501', null, '1.4b no direct update of League Admin rows');
select throws_ok($$ delete from public.league_admins $$, '42501', null, '1.4c no direct delete of League Admin rows');
select is((select count(*)::int from public.league_admins), 0, '1.5a a Standard User reads no League Admin rows');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.league_admins), 1, '1.5b a League Admin reads only their own row');
select is((select user_id from public.league_admins), '96000000-0000-4000-8000-000000000002'::uuid, '1.5c the visible row is their own');

-- ===== 2. Requests, approval, decline, grant and revocation (req 2.1-2.9) =====
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000009","role":"authenticated"}', true);
set local role authenticated;
select set_config('t.request', public.request_league_admin('Please')::text, true);
select is(current_setting('t.request')::jsonb ->> 'status', 'pending', '2.1a a Standard User requests League Admin access');
select is(public.request_league_admin('Again') ->> 'request_id', current_setting('t.request')::jsonb ->> 'request_id', '2.2a repeating a pending request is idempotent');
reset role;
select is((select count(*)::int from public.captain_account_requests where user_id = '96000000-0000-4000-8000-000000000009'), 1, '2.2b one pending request is stored');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.request_league_admin('') ->> 'status', 'approved', '2.3a an active League Admin needs no request');
reset role;
select is((select count(*)::int from public.captain_account_requests where user_id = '96000000-0000-4000-8000-000000000002'), 0, '2.3b no request row is created for a League Admin');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000010","role":"authenticated"}', true);
set local role authenticated;
select is(public.request_league_admin('Maybe') ->> 'status', 'pending', '2.1b a second account requests access');
select is(public.account_status() #>> '{request,status}', 'pending', '2.1c the account sees its own pending request');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000014","role":"authenticated"}', true);
set local role authenticated;
select is(public.request_league_admin('Grant by email') ->> 'status', 'pending', '2.1d a third account requests access');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(public.admin_list_league_admin_requests()) r
           where r ->> 'email' = 'v96.applicant@test.local' and r ->> 'note' = 'Please' and r ->> 'status' = 'pending'), 1,
          '2.4a the App Admin lists the pending request and its note');
select is(public.admin_decide_league_admin_request(
            (select (r ->> 'request_id')::bigint from jsonb_array_elements(public.admin_list_league_admin_requests()) r
              where r ->> 'email' = 'v96.applicant@test.local'), true) ->> 'status', 'approved', '2.4b the App Admin approves the request');
select is(public.admin_decide_league_admin_request(
            (select (r ->> 'request_id')::bigint from jsonb_array_elements(public.admin_list_league_admin_requests()) r
              where r ->> 'email' = 'v96.applicant@test.local'), true) ->> 'code', 'ALREADY_DECIDED', '2.4c a decided request is not decided twice');
select is(public.admin_decide_league_admin_request(
            (select (r ->> 'request_id')::bigint from jsonb_array_elements(public.admin_list_league_admin_requests()) r
              where r ->> 'email' = 'v96.declined@test.local'), false) ->> 'status', 'declined', '2.5a the App Admin declines the second request');
select is(public.admin_set_league_admin('v96.pending2@test.local', true) ->> 'ok', 'true', '2.6a the App Admin grants by email');
select is(public.admin_set_league_admin('v96.pending2@test.local', false) ->> 'ok', 'true', '2.7a the App Admin revokes by email');
reset role;
select is((select active from public.league_admins where user_id = '96000000-0000-4000-8000-000000000009'), true, '2.4d approval creates an active League Admin row');
select is((select team_quota from public.league_admins where user_id = '96000000-0000-4000-8000-000000000009'), 5, '3.1a approval uses the default Team Quota of 5');
select is((select status from public.captain_account_requests where user_id = '96000000-0000-4000-8000-000000000009'), 'approved', '2.4e the approved request is recorded as approved');
select is((select count(*)::int from public.league_admins where user_id = '96000000-0000-4000-8000-000000000010'), 0, '2.5b declining creates no League Admin row');
select is((select status from public.captain_account_requests where user_id = '96000000-0000-4000-8000-000000000010'), 'declined', '2.5c the declined request is recorded');
select is((select active from public.league_admins where user_id = '96000000-0000-4000-8000-000000000014'), false, '2.7b revocation sets the row inactive');
select is((select team_quota from public.league_admins where user_id = '96000000-0000-4000-8000-000000000014'), 5, '2.7c revocation keeps the Team Quota value');
select is((select revoked_at is not null from public.league_admins where user_id = '96000000-0000-4000-8000-000000000014'), true, '2.7d revocation records when it happened');
select is((select status from public.captain_account_requests where user_id = '96000000-0000-4000-8000-000000000014'), 'approved', '2.6b a direct grant decides the pending request as approved');
select is((select count(*)::int from public.audit_log where team_id is null and actor = '96000000-0000-4000-8000-000000000001' and (target = 'v96.applicant@test.local' or details ->> 'email' = 'v96.applicant@test.local')), 1, '2.9a approval writes one account audit entry naming the email');
select is((select count(*)::int from public.audit_log where team_id is null and actor = '96000000-0000-4000-8000-000000000001' and (target = 'v96.declined@test.local' or details ->> 'email' = 'v96.declined@test.local')), 1, '2.9b decline writes one account audit entry naming the email');
select is((select count(*)::int from public.audit_log where team_id is null and actor = '96000000-0000-4000-8000-000000000001' and (target = 'v96.pending2@test.local' or details ->> 'email' = 'v96.pending2@test.local')), 2, '2.9c direct grant and revocation are each audited');

-- ===== 3. Account status and Team Quota (req 3.1-3.7) =====
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_team_quota('v96.quota@test.local', 7) ->> 'team_quota', '7', '3.2a an App Admin sets a custom Team Quota');
select is(public.admin_set_team_quota('v96.quota@test.local', 7) ->> 'owned_count', '0', '3.2b quota results carry the owned count');
select is(public.admin_set_team_quota('v96.quota@test.local', 0) ->> 'ok', 'true', '3.2c quota 0 is valid');
select is(public.admin_set_team_quota('v96.quota@test.local', 50) ->> 'ok', 'true', '3.2d quota 50 is valid');
select is(public.admin_set_team_quota('v96.quota@test.local', 51) ->> 'code', 'INVALID', '3.3a quota 51 is refused');
select is(public.admin_set_team_quota('v96.quota@test.local', -1) ->> 'code', 'INVALID', '3.3b a negative quota is refused');
select is(public.admin_set_team_quota('nobody@test.local', 5) ->> 'code', 'NOT_FOUND', '3.2e an unknown account is reported');
reset role;
select is((select team_quota from public.league_admins where user_id = '96000000-0000-4000-8000-000000000013'), 50, '3.3c a refused quota keeps the previous value');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_team_quota('v96.quota@test.local', 5) ->> 'team_quota', '5', '3.2f the quota account is reset to 5');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000013","role":"authenticated"}', true);
set local role authenticated;
select is(public.account_status() ->> 'is_app_admin', 'false', '3.7a account status separates App Admin');
select is(public.account_status() #>> '{league_admin,active}', 'true', '3.7b account status reports active League Admin');
select is(public.account_status() #>> '{league_admin,team_quota}', '5', '3.7c account status reports the Team Quota');
select is(public.account_status() #>> '{league_admin,owned_count}', '0', '3.7d account status reports the Owned Count');
select is(coalesce(public.account_status() -> 'request', 'null'::jsonb), 'null'::jsonb, '3.7e an account with no request has no request object');
select is(public.can_create_teams() ->> 'can_create_teams', 'true', '3.7f can_create_teams answers from League Admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.account_status() ->> 'is_app_admin', 'true', '3.7g an App Admin sees their own status');
select is(coalesce(public.account_status() -> 'league_admin', 'null'::jsonb), 'null'::jsonb, '3.7h App Admin status does not imply League Admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.account_status() #>> '{league_admin,active}', null, '3.7i a Standard User has no League Admin object');
select is(coalesce(public.account_status() -> 'request', 'null'::jsonb), 'null'::jsonb, '3.7j a Standard User with no request has none');
select is(public.can_create_teams() ->> 'can_create_teams', 'false', '3.7k a Standard User cannot create cloud teams');

-- ===== 4. Team creation within and over quota (req 4.1-4.5) =====
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000013","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('q1', 'Quota One') ->> 'created', 'true', '4.1a a League Admin creates within quota');
select is(public.create_team('q2', 'Quota Two') ->> 'created', 'true', '4.1b a second team');
select is(public.create_team('q3', 'Quota Three') ->> 'created', 'true', '4.1c a third team');
select is(public.create_team('q4', 'Quota Four') ->> 'created', 'true', '4.1d a fourth team');
select is(public.create_team('q5', 'Quota Five') ->> 'created', 'true', '4.1e a fifth team reaches the default quota');
select is(public.create_team('q5', 'Quota Five') ->> 'created', 'false', '4.5a repeating an own team id is idempotent');
select is(public.create_team('q6', 'Quota Six') ->> 'code', 'QUOTA', '4.2a a sixth team is refused at the quota');
select is(public.create_team('q6', 'Quota Six') ->> 'quota', '5', '4.2b the refusal reports the quota');
select is(public.create_team('q6', 'Quota Six') ->> 'owned', '5', '4.2c the refusal reports the owned count');
select is(public.account_status() #>> '{league_admin,owned_count}', '5', '4.2d the refused creation counted nothing');
select is(public.delete_team('q5') ->> 'ok', 'true', '4.1f an Owner deletes a team');
select is(public.account_status() #>> '{league_admin,owned_count}', '4', '3.4a a soft-deleted team does not count');
select is(public.create_team('q6', 'Quota Six') ->> 'created', 'true', '4.1g the freed allocation can be used');
select is(public.account_status() #>> '{league_admin,owned_count}', '5', '3.4b only non-deleted owned teams count');
reset role;
select is((select count(*)::int from public.teams where id = 'q6' and owned_by = '96000000-0000-4000-8000-000000000013'), 1, '4.1h the creator is the accountable Owner');
select is((select role from public.team_members where team_id = 'q6' and user_id = '96000000-0000-4000-8000-000000000013'), 'owner', '4.1i the creator is also a Captain member');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_team_quota('v96.quota@test.local', 0) ->> 'team_quota', '0', '3.6a an App Admin lowers the quota below the owned count');
select is(public.admin_set_team_quota('v96.quota@test.local', 0) ->> 'owned_count', '5', '3.6b the quota result reports the unchanged owned count');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000013","role":"authenticated"}', true);
set local role authenticated;
select is(public.account_status() #>> '{league_admin,team_quota}', '0', '3.6c the lower quota is stored');
select is(public.account_status() #>> '{league_admin,owned_count}', '5', '3.6d the owned teams are kept');
select is(public.create_team('q7', 'Quota Seven') ->> 'code', 'QUOTA', '4.2e a quota of 0 refuses new teams');
select is(public.create_team('q7', 'Quota Seven') ->> 'quota', '0', '4.2f the refusal reports the new quota');
reset role;
select is((select count(*)::int from public.teams where owned_by = '96000000-0000-4000-8000-000000000013' and deleted_at is null), 5, '3.6e lowering the quota removed no team');
select is((select count(*)::int from public.team_members where user_id = '96000000-0000-4000-8000-000000000013' and role = 'owner'), 6, '3.6f every owned team still has the account as Captain (five owned plus q5 deleted)');
-- Standard Users and revoked League Admins cannot create cloud teams.
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('n1', 'Nope') ->> 'code', 'NOT_TEAM_ADMIN', '4.3a a Standard User cannot create a cloud team');
reset role;
update auth.users set raw_app_meta_data = '{"can_create_teams": true}'::jsonb where id = '96000000-0000-4000-8000-000000000012';
select is(private.is_team_admin('96000000-0000-4000-8000-000000000012'), false, '4.3b app_metadata can_create_teams is no longer a source');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('n1', 'Nope') ->> 'code', 'NOT_TEAM_ADMIN', '4.3c legacy metadata does not grant creation');
reset role;
select is((select count(*)::int from public.teams where id = 'n1'), 0, '4.3d refused creation created nothing');
update auth.users set raw_app_meta_data = '{}'::jsonb where id = '96000000-0000-4000-8000-000000000012';

-- The Owner's teams used by the remaining sections (five: the default quota).
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('t96', 'Nine Six') ->> 'created', 'true', '4.1j the Owner creates the main test team');
select is(public.create_team('t96c', 'Carr Team') ->> 'created', 'true', '4.1k the Owner creates the Captain scenario team');
select is(public.create_team('t96tr', 'Transfer Data') ->> 'created', 'true', '4.1l the Owner creates the transfer fixture');
select is(public.create_team('t96m', 'Matrix') ->> 'created', 'true', '4.1m the Owner creates the permission matrix team');
select is(public.create_team('t96mt', 'Matrix Transfer') ->> 'created', 'true', '4.1n the Owner creates the transfer matrix team');
select is(public.create_team('t96over', 'Over') ->> 'code', 'QUOTA', '4.2g the Owner is also limited by the default quota');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('t96x', 'Other Team') ->> 'created', 'true', '4.1o another League Admin creates a team');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('t96r', 'Revoked Team') ->> 'created', 'true', '4.1p the future revoked account creates a team');
select is(public.create_team('t96r2', 'Revoked Team Two') ->> 'created', 'true', '4.1q and a second team');
reset role;
insert into public.team_members (team_id, user_id, role) values
  ('t96', '96000000-0000-4000-8000-000000000004', 'owner'),
  ('t96', '96000000-0000-4000-8000-000000000005', 'co_captain'),
  ('t96', '96000000-0000-4000-8000-000000000006', 'scorer'),
  ('t96', '96000000-0000-4000-8000-000000000007', 'viewer'),
  ('t96', '96000000-0000-4000-8000-000000000021', 'scorer'),
  ('t96c', '96000000-0000-4000-8000-000000000004', 'owner'),
  ('t96c', '96000000-0000-4000-8000-000000000006', 'scorer'),
  ('t96c', '96000000-0000-4000-8000-000000000007', 'viewer'),
  ('t96c', '96000000-0000-4000-8000-000000000022', 'viewer'),
  ('t96tr', '96000000-0000-4000-8000-000000000004', 'owner'),
  ('t96tr', '96000000-0000-4000-8000-000000000021', 'scorer'),
  ('t96x', '96000000-0000-4000-8000-000000000004', 'scorer'),
  ('t96r', '96000000-0000-4000-8000-000000000021', 'viewer'),
  ('t96m', '96000000-0000-4000-8000-000000000004', 'owner'),
  ('t96m', '96000000-0000-4000-8000-000000000005', 'co_captain'),
  ('t96m', '96000000-0000-4000-8000-000000000006', 'scorer'),
  ('t96m', '96000000-0000-4000-8000-000000000007', 'viewer'),
  ('t96m', '96000000-0000-4000-8000-000000000021', 'scorer'),
  ('t96m', '96000000-0000-4000-8000-000000000022', 'viewer'),
  ('t96m', '96000000-0000-4000-8000-000000000023', 'scorer'),
  ('t96m', '96000000-0000-4000-8000-000000000024', 'owner'),
  ('t96m', '96000000-0000-4000-8000-000000000025', 'viewer'),
  ('t96m', '96000000-0000-4000-8000-000000000026', 'scorer'),
  ('t96m', '96000000-0000-4000-8000-000000000027', 'viewer'),
  ('t96m', '96000000-0000-4000-8000-000000000028', 'owner'),
  ('t96mt', '96000000-0000-4000-8000-000000000004', 'owner');
-- Membership in another account's team does not count toward Owned_Count (req 3.5).
insert into public.team_members (team_id, user_id, role) values ('t96', '96000000-0000-4000-8000-000000000013', 'scorer');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000013","role":"authenticated"}', true);
set local role authenticated;
select is(public.account_status() #>> '{league_admin,owned_count}', '5', '3.5a membership in another account''s team does not count');
reset role;

-- ===== 5. Accountable Owner and the owner-membership guard (req 5.1-5.4) =====
select is(private.is_team_owner('t96', '96000000-0000-4000-8000-000000000002'), true, '5.1a the accountable Owner is recognised');
select is(private.is_team_owner('t96', '96000000-0000-4000-8000-000000000004'), false, '5.1b a second Captain is not the accountable Owner');
select throws_ok($$ update public.team_members set role = 'scorer' where team_id = 't96' and user_id = '96000000-0000-4000-8000-000000000002' $$,
                null, 'OWNER_MEMBERSHIP', '5.3a the Owner cannot be demoted, even directly');
select throws_ok($$ delete from public.team_members where team_id = 't96' and user_id = '96000000-0000-4000-8000-000000000002' $$,
                null, 'OWNER_MEMBERSHIP', '5.3b the Owner cannot be removed, even directly');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.change_role('t96', '96000000-0000-4000-8000-000000000002', 'scorer') $$,
                null, 'OWNER_MEMBERSHIP', '5.3c change_role cannot demote the Owner');
select throws_ok($$ select public.remove_member('t96', '96000000-0000-4000-8000-000000000002') $$,
                null, 'OWNER_MEMBERSHIP', '5.3d remove_member cannot remove the Owner');
select throws_ok($$ select public.leave_team('t96') $$, null, 'OWNER_MEMBERSHIP', '5.3e the Owner cannot leave their own team');
select is((select role from public.team_members where team_id = 't96' and user_id = '96000000-0000-4000-8000-000000000002'), 'owner', '5.2a the Owner remains a Captain after every refused change');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select is((select owned_by from public.teams where id = 't96'), '96000000-0000-4000-8000-000000000002'::uuid, '5.5a a member can see which account is the Owner');
select ok(not exists (select 1 from jsonb_array_elements(public.list_team_members('t96')) m where m ->> 'email' is not null), '5.5b a Viewer never sees member emails');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.teams where id = 't96'), 0, '5.5c a non-member cannot read the team or its Owner');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select ok(exists (select 1 from jsonb_array_elements(public.list_team_members('t96')) m where m ->> 'email' = 'v96.owner@test.local'), '5.5d a Captain sees member emails, including the Owner''s');
-- A cascade from removing the whole team is allowed (the Owner guard must not block cleanup).
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('t96scratch', 'Scratch') ->> 'created', 'true', '5.3f a scratch team is created');
reset role;
insert into public.team_members (team_id, user_id, role) values ('t96scratch', '96000000-0000-4000-8000-000000000021', 'viewer');
select lives_ok($$ delete from public.teams where id = 't96scratch' $$, '5.3g deleting the whole team cascades through the Owner guard');
select is((select count(*)::int from public.team_members where team_id = 't96scratch'), 0, '5.3h the cascade removed the memberships');

-- An auth-user delete cascades to the Owner membership. The parent auth.users row is already gone,
-- so the guard must allow the cascade; the team row remains because owned_by deliberately has no FK.
insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values ('96000000-0000-4000-8000-000000000040', 'v96.authcascade@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into public.teams (id, name, created_by, owned_by)
values ('t96auth', 'Auth Cascade', '96000000-0000-4000-8000-000000000040', '96000000-0000-4000-8000-000000000040');
insert into public.team_members (team_id, user_id, role)
values ('t96auth', '96000000-0000-4000-8000-000000000040', 'owner');
select lives_ok($$ delete from auth.users where id = '96000000-0000-4000-8000-000000000040' $$, '5.3i deleting the auth user cascades through the Owner guard');
select is((select count(*)::int from public.team_members where team_id = 't96auth'), 0, '5.3j the auth-user cascade removed the Owner membership');
select is((select count(*)::int from public.teams where id = 't96auth' and owned_by = '96000000-0000-4000-8000-000000000040'), 1, '5.3k the team remains with its unreferenced Owner');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select r ->> 'owner_email' from jsonb_array_elements(public.admin_list_team_ownership()) r
           where r ->> 'team_id' = 't96auth'), null, '5.3l the deleted Owner leaves owner_email SQL NULL');
select is((select r ->> 'needs_review' from jsonb_array_elements(public.admin_list_team_ownership()) r
           where r ->> 'team_id' = 't96auth'), 'true', '5.3m the retained team with an unreferenced Owner needs review');
reset role;

-- ===== 6. Revocation and quota changes preserve teams (req 8.1-8.4) =====
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_set_team_quota('v96.revoked@test.local', 1) ->> 'team_quota', '1', '6.1a an App Admin lowers a quota below the owned count');
select is(public.admin_set_league_admin('v96.revoked@test.local', false) ->> 'ok', 'true', '6.1b the App Admin revokes League Admin');
reset role;
select is((select active from public.league_admins where user_id = '96000000-0000-4000-8000-000000000011'), false, '6.1c the revoked row is inactive');
select is((select team_quota from public.league_admins where user_id = '96000000-0000-4000-8000-000000000011'), 1, '6.1d revocation keeps the quota');
select is((select count(*)::int from public.teams where owned_by = '96000000-0000-4000-8000-000000000011' and deleted_at is null), 2, '6.2a revocation keeps every owned team');
select is((select role from public.team_members where team_id = 't96r' and user_id = '96000000-0000-4000-8000-000000000011'), 'owner', '6.2b the Owner keeps their Captain membership');
select is((select role from public.team_members where team_id = 't96r' and user_id = '96000000-0000-4000-8000-000000000021'), 'viewer', '6.2c other memberships are unchanged');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(public.admin_list_team_ownership()) r
           where r ->> 'team_id' = 't96r' and r ->> 'owner_email' = 'v96.revoked@test.local'
             and r ->> 'owner_is_league_admin' = 'false' and r ->> 'needs_review' = 'true'
             and (r ->> 'member_count')::int = 2), 1, '6.5a the App Admin sees a revoked Owner''s team flagged for review');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select is(public.update_team('t96r', (select row_version from public.teams where id = 't96r'), 'Revoked Team', '[]'::jsonb, null) ->> 'ok', 'true', '6.3a a revoked Owner keeps Owner actions on existing teams');
select is(public.save_players('t96r', '[{"player_id":"rp1","name":"Ann","expected_row_version":0}]'::jsonb) ->> 'ok', 'true', '6.3b a revoked Owner still edits the roster');
select is(public.create_team('r-new', 'Nope') ->> 'code', 'NOT_TEAM_ADMIN', '6.4a a revoked League Admin cannot create teams');
select is(public.can_create_teams() ->> 'can_create_teams', 'false', '6.4b the client sees creation as unavailable');
select is(public.transfer_team_ownership('t96r2', 'v96.recipient@test.local') ->> 'ok', 'true', '6.3c a revoked Owner can transfer an existing team away');
select is(public.account_status() #>> '{league_admin,active}', 'false', '6.3d account status shows the revoked state');
select is(public.account_status() #>> '{league_admin,owned_count}', '1', '6.3e the transferred team leaves the owned count');
reset role;
select is((select owned_by from public.teams where id = 't96r2'), '96000000-0000-4000-8000-000000000003'::uuid, '6.3f the recipient now owns the transferred team');
select is((select role from public.team_members where team_id = 't96r2' and user_id = '96000000-0000-4000-8000-000000000011'), 'owner', '6.3g the previous Owner keeps Captain membership');

-- ===== 7. Transfer and App Admin reassignment (req 6.1-6.9, 7.1-7.5) =====
-- Fixture data whose preservation the transfer must prove.
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_players('t96tr', '[{"player_id":"tp1","name":"Ann","number":"7","expected_row_version":0}]'::jsonb) ->> 'ok', 'true', '7.0a the transfer fixture has a roster');
select is(public.save_preset('t96tr', 'tpre', 0, 'Default', '["tp1"]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '7.0b the fixture has a saved lineup');
select is(public.add_profile_version('t96tr', '{"profileId":"tprof","version":1,"name":"Transfer League"}'::jsonb) ->> 'created', 'true', '7.0c the fixture has a rule profile');
select is(public.save_scheduled_game('t96tr', 'tplan', 0, 'Owls', '2026-06-01', '18:30', 'away', 'seed-generic', 1, '["tp1"]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '7.0d the fixture has a scheduled game');
select is(public.create_game('t96tr', '{"schema":4,"engine":"diamond-v4","id":"g96tr","teamName":"Transfer Data","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"tp1","name":"Ann","number":"7"}],"lineup":[{"slotId":"s1","playerId":"tp1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-tr') ->> 'created', 'true', '7.0e the fixture has a game');
select is(public.append_game_events('g96tr', 0, (select head_hash from public.games where id = 'g96tr'), 1, 'dev-tr', '[{"id":"etr1","at":"2026-06-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"tp1","movements":[],"scoringOrder":[]}}]'::jsonb) ->> 'version', '1', '7.0f the fixture has a play');
select is(public.transfer_team_ownership('t96tr', 'v96.outsider@test.local') ->> 'code', 'NOT_ELIGIBLE', '6.5a a Standard User is not an eligible recipient');
select is(public.transfer_team_ownership('t96tr', 'v96.revoked@test.local') ->> 'code', 'NOT_ELIGIBLE', '6.5b a revoked League Admin is not eligible');
select is(public.transfer_team_ownership('t96tr', 'nobody@test.local') ->> 'code', 'NOT_FOUND', '6.1a an unknown email is reported');
select is(public.transfer_team_ownership('t96tr', 'v96.quota@test.local') ->> 'code', 'QUOTA', '6.6a a recipient with no allocation is refused');
select is(public.transfer_team_ownership('t96tr', 'v96.quota@test.local') ->> 'quota', '0', '6.6b the refusal reports the recipient quota');
reset role;
select is((select owned_by from public.teams where id = 't96tr'), '96000000-0000-4000-8000-000000000002'::uuid, '6.5c a refused transfer changes nothing');
create temporary table v96_before_transfer as
select
  (select jsonb_agg(to_jsonb(p) order by p.player_id) from public.team_players p where p.team_id = 't96tr') as players,
  (select jsonb_agg(to_jsonb(lp) order by lp.preset_id) from public.lineup_presets lp where lp.team_id = 't96tr') as presets,
  (select jsonb_agg(to_jsonb(pr) order by pr.profile_id, pr.version) from public.league_profiles pr where pr.team_id = 't96tr') as profiles,
  (select jsonb_agg(to_jsonb(sg) order by sg.plan_id) from public.scheduled_games sg where sg.team_id = 't96tr') as plans,
  (select jsonb_agg(to_jsonb(g) order by g.id) from public.games g where g.team_id = 't96tr') as games,
  (select jsonb_agg(to_jsonb(ge) order by ge.seq) from public.game_events ge where ge.game_id = 'g96tr') as events,
  (select jsonb_agg(to_jsonb(tm) order by tm.user_id) from public.team_members tm where tm.team_id = 't96tr' and tm.user_id <> '96000000-0000-4000-8000-000000000003') as members,
  (select created_by from public.teams where id = 't96tr') as created_by;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.transfer_team_ownership('t96tr', 'v96.recipient@test.local') ->> 'owned_by_email', 'v96.recipient@test.local', '6.1b the Owner transfers to an eligible League Admin');
reset role;
select is((select owned_by from public.teams where id = 't96tr'), '96000000-0000-4000-8000-000000000003'::uuid, '6.1c the recipient is the accountable Owner');
select is((select role from public.team_members where team_id = 't96tr' and user_id = '96000000-0000-4000-8000-000000000003'), 'owner', '6.2a the new Owner is a Captain member');
select is((select role from public.team_members where team_id = 't96tr' and user_id = '96000000-0000-4000-8000-000000000002'), 'owner', '6.3a the previous Owner stays a Captain');
select is((select created_by from public.teams where id = 't96tr'), (select created_by from v96_before_transfer), '5.4a created_by never changes');
select is((select jsonb_agg(to_jsonb(p) order by p.player_id) from public.team_players p where p.team_id = 't96tr'), (select players from v96_before_transfer), '6.4a the roster is unchanged');
select is((select jsonb_agg(to_jsonb(lp) order by lp.preset_id) from public.lineup_presets lp where lp.team_id = 't96tr'), (select presets from v96_before_transfer), '6.4b saved lineups are unchanged');
select is((select jsonb_agg(to_jsonb(pr) order by pr.profile_id, pr.version) from public.league_profiles pr where pr.team_id = 't96tr'), (select profiles from v96_before_transfer), '6.4c rule profiles are unchanged');
select is((select jsonb_agg(to_jsonb(sg) order by sg.plan_id) from public.scheduled_games sg where sg.team_id = 't96tr'), (select plans from v96_before_transfer), '6.4d scheduled games are unchanged');
select is((select jsonb_agg(to_jsonb(g) order by g.id) from public.games g where g.team_id = 't96tr'), (select games from v96_before_transfer), '6.4e games are unchanged');
select is((select jsonb_agg(to_jsonb(ge) order by ge.seq) from public.game_events ge where ge.game_id = 'g96tr'), (select events from v96_before_transfer), '6.4f game events are unchanged');
select is((select jsonb_agg(to_jsonb(tm) order by tm.user_id) from public.team_members tm where tm.team_id = 't96tr' and tm.user_id <> '96000000-0000-4000-8000-000000000003'), (select members from v96_before_transfer), '6.4g other memberships are unchanged');
select is((select count(*)::int from public.audit_log a where a.team_id = 't96tr' and a.action = 'team.transfer'
             and (to_jsonb(a)::text like '%96000000-0000-4000-8000-000000000002%' or to_jsonb(a)::text like '%v96.owner@test.local%')
             and (to_jsonb(a)::text like '%96000000-0000-4000-8000-000000000003%' or to_jsonb(a)::text like '%v96.recipient@test.local%')), 1, '6.9a one audit entry names the team, previous Owner and new Owner');
-- Non-Owners cannot transfer, including a Captain of the team.
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.transfer_team_ownership('t96tr', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '6.7a a Captain who is not the Owner cannot transfer');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000021","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.transfer_team_ownership('t96tr', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '6.7b a Scorer cannot transfer');
reset role;
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(public.admin_list_league_admins()) r
           where r ->> 'email' = 'v96.owner@test.local' and (r ->> 'team_quota')::int = 5 and (r ->> 'owned_count')::int = 4), 1,
          '7.5a the App Admin lists League Admins with quota and owned count');
select is((select count(*)::int from jsonb_array_elements(public.admin_list_league_admins()) r
           where r ->> 'email' = 'v96.revoked@test.local' and r ->> 'active' = 'false' and (r ->> 'team_quota')::int = 1), 1,
          '7.5b the list includes revoked League Admins and their kept quota');
select is((select array_agg(k order by k collate "C") from jsonb_object_keys(
             (select r from jsonb_array_elements(public.admin_list_team_ownership()) r where r ->> 'team_id' = 't96tr')) k),
          array['member_count', 'name', 'needs_review', 'owner_email', 'owner_is_league_admin', 'team_id'], '7.2a the ownership list returns metadata only, no roster, lineup or game contents');
select is((select count(*)::int from jsonb_array_elements(public.admin_list_team_ownership()) r
           where r ->> 'team_id' = 't96tr' and r ->> 'owner_email' = 'v96.recipient@test.local'
             and r ->> 'owner_is_league_admin' = 'true' and r ->> 'needs_review' = 'false'
             and (r ->> 'member_count')::int = 4), 1, '7.1a the ownership list shows the new Owner and member count');
select is(public.admin_reassign_team_owner('t96tr', 'v96.outsider@test.local') ->> 'code', 'NOT_ELIGIBLE', '7.4a reassignment refuses an ineligible target');
select is(public.admin_reassign_team_owner('t96tr', 'v96.quota@test.local') ->> 'code', 'QUOTA', '7.4b reassignment refuses a target with no allocation');
select is(public.admin_reassign_team_owner('t96tr', 'v96.owner@test.local') ->> 'ok', 'true', '7.3a the App Admin reassigns the team back to the original Owner');
reset role;
select is((select owned_by from public.teams where id = 't96tr'), '96000000-0000-4000-8000-000000000002'::uuid, '7.3b reassignment changes the accountable Owner');
select is((select role from public.team_members where team_id = 't96tr' and user_id = '96000000-0000-4000-8000-000000000003'), 'owner', '7.3c the previous Owner remains a Captain member');
select is((select role from public.team_members where team_id = 't96tr' and user_id = '96000000-0000-4000-8000-000000000002'), 'owner', '7.3d the new Owner is a Captain member');
select is((select created_by from public.teams where id = 't96tr'), (select created_by from v96_before_transfer), '7.3e reassignment does not change created_by');
select is((select count(*)::int from public.audit_log a where a.team_id = 't96tr' and a.action = 'team.reassign'
             and (to_jsonb(a)::text like '%96000000-0000-4000-8000-000000000003%' or to_jsonb(a)::text like '%v96.recipient@test.local%')
             and (to_jsonb(a)::text like '%96000000-0000-4000-8000-000000000002%' or to_jsonb(a)::text like '%v96.owner@test.local%')), 1, '7.3f reassignment is audited with both Owners');
-- Call the private helper directly as the database role. The wrapper checks are irrelevant here: after the
-- reassignment, stale actor ...03 is no longer the Owner, so the helper's own lock-time check must refuse.
reset role;
select throws_ok($$ select private.apply_ownership('t96tr', '96000000-0000-4000-8000-000000000008', '96000000-0000-4000-8000-000000000003', 'transfer') $$,
                '42501', 'FORBIDDEN', '7.3g the helper rejects a stale transfer actor under the team lock');

-- ===== 8. Permission matrix: every action × Captain-not-Owner, Co-Captain, Scorer, Viewer, outsider, Owner =====
-- A discarded game and a live game are shared by the role probes.
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-open","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"mp1","name":"Ann"}],"lineup":[{"slotId":"s1","playerId":"mp1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-m') ->> 'created', 'true', '8.0a the matrix has a live game');
select is(public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-disc","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"mp1","name":"Ann"}],"lineup":[{"slotId":"s1","playerId":"mp1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-m') ->> 'created', 'true', '8.0b the matrix has a second game');
select is(public.discard_game('g96m-disc', 0) ->> 'discarded', 'true', '8.0c the second game starts discarded');

-- --- carrgiancarlog: Captain role in this team, not its Owner (req 9.1-9.4, 9.7) ---
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.update_team('t96m', (select row_version from public.teams where id = 't96m'), 'Matrix', '[]'::jsonb, null) ->> 'ok', 'true', '8.2a a Captain edits the team name and type');
select is(public.save_players('t96m', '[{"player_id":"c-p","name":"Captain Player","expected_row_version":0}]'::jsonb) ->> 'ok', 'true', '8.2b a Captain edits the roster');
select is(public.save_preset('t96m', 'c-pre', 0, 'Captain Preset', '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '8.2c a Captain saves a lineup');
select is(public.save_scheduled_game('t96m', 'c-plan', 0, 'Owls', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '8.2d a Captain schedules a game');
select is(public.reopen_game('g96m-open', 0) ->> 'ok', 'true', '8.2e a Captain may reopen (an active game is unchanged)');
select is(public.add_profile_version('t96m', '{"profileId":"c-prof","version":1,"name":"Captain Profile"}'::jsonb) ->> 'created', 'true', '8.2f a Captain manages rule profiles');
select is(public.create_invitation('t96m', 'c-viewer@test.local', 'viewer') ->> 'ok', 'true', '8.2g a Captain invites a Viewer');
select is(public.change_role('t96m', '96000000-0000-4000-8000-000000000021', 'co_captain') ->> 'ok', 'true', '8.2h a Captain changes a non-Captain role');
select is(public.remove_member('t96m', '96000000-0000-4000-8000-000000000026') ->> 'ok', 'true', '8.2i a Captain removes a non-Captain');
select is(public.undiscard_game('g96m-disc') ->> 'ok', 'true', '8.2j a Captain restores a discarded game');
select throws_ok($$ select public.create_invitation('t96m', 'c-captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', '8.3a a Captain cannot invite a Captain (Q-17)');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000022', 'owner') $$, '42501', 'FORBIDDEN', '8.3b a Captain cannot promote to Captain (Q-17)');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000024', 'scorer') $$, '42501', 'FORBIDDEN', '8.3c a Captain cannot demote a Captain (Q-17)');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000028') $$, '42501', 'FORBIDDEN', '8.3d a Captain cannot remove a Captain (Q-17)');
select throws_ok($$ select public.delete_team('t96m') $$, '42501', 'FORBIDDEN', '8.3e a Captain cannot delete the team (Q-17)');
select throws_ok($$ select public.transfer_team_ownership('t96mt', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '8.3f a Captain cannot transfer ownership (Q-17)');
select is(public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-c","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-c') ->> 'created', 'true', '8.4a a Captain starts an unscheduled game');

-- --- Co-Captain ---
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select is(public.update_team('t96m', (select row_version from public.teams where id = 't96m'), 'Matrix', '[]'::jsonb, null) ->> 'ok', 'true', '8.5a a Co-Captain edits the team');
select is(public.save_players('t96m', '[{"player_id":"k-p","name":"Co-Captain Player","expected_row_version":0}]'::jsonb) ->> 'ok', 'true', '8.5b a Co-Captain edits the roster');
select is(public.save_preset('t96m', 'k-pre', 0, 'Co-Captain Preset', '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '8.5c a Co-Captain saves a lineup');
select is(public.save_scheduled_game('t96m', 'k-plan', 0, 'Owls', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '8.5d a Co-Captain schedules a game');
select is(public.reopen_game('g96m-open', 0) ->> 'ok', 'true', '8.5e a Co-Captain may reopen');
select throws_ok($$ select public.add_profile_version('t96m', '{"profileId":"k-prof","version":1,"name":"Co-Captain Profile"}'::jsonb) $$, '42501', 'FORBIDDEN', '8.6a a Co-Captain cannot manage rule profiles');
select throws_ok($$ select public.create_invitation('t96m', 'k-viewer@test.local', 'viewer') $$, '42501', 'FORBIDDEN', '8.6b a Co-Captain cannot invite');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000021', 'scorer') $$, '42501', 'FORBIDDEN', '8.6c a Co-Captain cannot change roles');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000027') $$, '42501', 'FORBIDDEN', '8.6d a Co-Captain cannot remove members');
select throws_ok($$ select public.undiscard_game('g96m-disc') $$, '42501', 'FORBIDDEN', '8.6e a Co-Captain cannot restore a discarded game');
select throws_ok($$ select public.create_invitation('t96m', 'k-captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', '8.6f a Co-Captain cannot invite a Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000022', 'owner') $$, '42501', 'FORBIDDEN', '8.6g a Co-Captain cannot promote to Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000024', 'scorer') $$, '42501', 'FORBIDDEN', '8.6h a Co-Captain cannot demote a Captain');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000028') $$, '42501', 'FORBIDDEN', '8.6i a Co-Captain cannot remove a Captain');
select throws_ok($$ select public.delete_team('t96m') $$, '42501', 'FORBIDDEN', '8.6j a Co-Captain cannot delete the team');
select throws_ok($$ select public.transfer_team_ownership('t96mt', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '8.6k a Co-Captain cannot transfer ownership');
select is(public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-k","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-k') ->> 'created', 'true', '8.7a a Co-Captain starts a game');

-- --- Scorer ---
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.update_team('t96m', (select row_version from public.teams where id = 't96m'), 'Matrix', '[]'::jsonb, null) $$, '42501', 'FORBIDDEN', '8.8a a Scorer cannot edit the team');
select throws_ok($$ select public.save_players('t96m', '[{"player_id":"s-p","name":"Scorer Player","expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', '8.8b a Scorer cannot edit the roster');
select throws_ok($$ select public.save_preset('t96m', 's-pre', 0, 'Scorer Preset', '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', '8.8c a Scorer cannot save a lineup');
select throws_ok($$ select public.save_scheduled_game('t96m', 's-plan', 0, 'Owls', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', '8.8d a Scorer cannot schedule a game');
select throws_ok($$ select public.reopen_game('g96m-open', 0) $$, '42501', 'FORBIDDEN', '8.8e a Scorer cannot reopen');
select throws_ok($$ select public.add_profile_version('t96m', '{"profileId":"s-prof","version":1,"name":"Scorer Profile"}'::jsonb) $$, '42501', 'FORBIDDEN', '8.8f a Scorer cannot manage rule profiles');
select throws_ok($$ select public.create_invitation('t96m', 's-viewer@test.local', 'viewer') $$, '42501', 'FORBIDDEN', '8.8g a Scorer cannot invite');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000021', 'scorer') $$, '42501', 'FORBIDDEN', '8.8h a Scorer cannot change roles');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000027') $$, '42501', 'FORBIDDEN', '8.8i a Scorer cannot remove members');
select throws_ok($$ select public.undiscard_game('g96m-disc') $$, '42501', 'FORBIDDEN', '8.8j a Scorer cannot restore a discarded game');
select throws_ok($$ select public.create_invitation('t96m', 's-captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', '8.8k a Scorer cannot invite a Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000022', 'owner') $$, '42501', 'FORBIDDEN', '8.8l a Scorer cannot promote to Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000024', 'scorer') $$, '42501', 'FORBIDDEN', '8.8m a Scorer cannot demote a Captain');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000028') $$, '42501', 'FORBIDDEN', '8.8n a Scorer cannot remove a Captain');
select throws_ok($$ select public.delete_team('t96m') $$, '42501', 'FORBIDDEN', '8.8o a Scorer cannot delete the team');
select throws_ok($$ select public.transfer_team_ownership('t96mt', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '8.8p a Scorer cannot transfer ownership');
select is(public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-s","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-s') ->> 'created', 'true', '8.9a a Scorer starts a game and holds it');

-- --- Viewer ---
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.update_team('t96m', (select row_version from public.teams where id = 't96m'), 'Matrix', '[]'::jsonb, null) $$, '42501', 'FORBIDDEN', '8.10a a Viewer cannot edit the team');
select throws_ok($$ select public.save_players('t96m', '[{"player_id":"v-p","name":"Viewer Player","expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', '8.10b a Viewer cannot edit the roster');
select throws_ok($$ select public.save_preset('t96m', 'v-pre', 0, 'Viewer Preset', '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', '8.10c a Viewer cannot save a lineup');
select throws_ok($$ select public.save_scheduled_game('t96m', 'v-plan', 0, 'Owls', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', '8.10d a Viewer cannot schedule a game');
select throws_ok($$ select public.reopen_game('g96m-open', 0) $$, '42501', 'FORBIDDEN', '8.10e a Viewer cannot reopen');
select throws_ok($$ select public.add_profile_version('t96m', '{"profileId":"v-prof","version":1,"name":"Viewer Profile"}'::jsonb) $$, '42501', 'FORBIDDEN', '8.10f a Viewer cannot manage rule profiles');
select throws_ok($$ select public.create_invitation('t96m', 'v-viewer@test.local', 'viewer') $$, '42501', 'FORBIDDEN', '8.10g a Viewer cannot invite');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000021', 'scorer') $$, '42501', 'FORBIDDEN', '8.10h a Viewer cannot change roles');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000027') $$, '42501', 'FORBIDDEN', '8.10i a Viewer cannot remove members');
select throws_ok($$ select public.undiscard_game('g96m-disc') $$, '42501', 'FORBIDDEN', '8.10j a Viewer cannot restore a discarded game');
select throws_ok($$ select public.create_invitation('t96m', 'v-captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', '8.10k a Viewer cannot invite a Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000022', 'owner') $$, '42501', 'FORBIDDEN', '8.10l a Viewer cannot promote to Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000024', 'scorer') $$, '42501', 'FORBIDDEN', '8.10m a Viewer cannot demote a Captain');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000028') $$, '42501', 'FORBIDDEN', '8.10n a Viewer cannot remove a Captain');
select throws_ok($$ select public.delete_team('t96m') $$, '42501', 'FORBIDDEN', '8.10o a Viewer cannot delete the team');
select throws_ok($$ select public.transfer_team_ownership('t96mt', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '8.10p a Viewer cannot transfer ownership');
select throws_ok($$ select public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-v","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-v') $$, '42501', 'FORBIDDEN', '8.10q a Viewer cannot start a game');

-- --- Outsider (signed in, no membership) ---
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.update_team('t96m', (select row_version from public.teams where id = 't96m'), 'Matrix', '[]'::jsonb, null) $$, '42501', 'FORBIDDEN', '8.11a an outsider cannot edit the team');
select throws_ok($$ select public.save_players('t96m', '[{"player_id":"n-p","name":"Outsider Player","expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', '8.11b an outsider cannot edit the roster');
select throws_ok($$ select public.save_preset('t96m', 'n-pre', 0, 'Outsider Preset', '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', '8.11c an outsider cannot save a lineup');
select throws_ok($$ select public.save_scheduled_game('t96m', 'n-plan', 0, 'Owls', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', '8.11d an outsider cannot schedule a game');
select throws_ok($$ select public.reopen_game('g96m-open', 0) $$, '42501', 'FORBIDDEN', '8.11e an outsider cannot reopen');
select throws_ok($$ select public.add_profile_version('t96m', '{"profileId":"n-prof","version":1,"name":"Outsider Profile"}'::jsonb) $$, '42501', 'FORBIDDEN', '8.11f an outsider cannot manage rule profiles');
select throws_ok($$ select public.create_invitation('t96m', 'n-viewer@test.local', 'viewer') $$, '42501', 'FORBIDDEN', '8.11g an outsider cannot invite');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000021', 'scorer') $$, '42501', 'FORBIDDEN', '8.11h an outsider cannot change roles');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000027') $$, '42501', 'FORBIDDEN', '8.11i an outsider cannot remove members');
select throws_ok($$ select public.undiscard_game('g96m-disc') $$, '42501', 'FORBIDDEN', '8.11j an outsider cannot restore a discarded game');
select throws_ok($$ select public.create_invitation('t96m', 'n-captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', '8.11k an outsider cannot invite a Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000022', 'owner') $$, '42501', 'FORBIDDEN', '8.11l an outsider cannot promote to Captain');
select throws_ok($$ select public.change_role('t96m', '96000000-0000-4000-8000-000000000024', 'scorer') $$, '42501', 'FORBIDDEN', '8.11m an outsider cannot demote a Captain');
select throws_ok($$ select public.remove_member('t96m', '96000000-0000-4000-8000-000000000028') $$, '42501', 'FORBIDDEN', '8.11n an outsider cannot remove a Captain');
select throws_ok($$ select public.delete_team('t96m') $$, '42501', 'FORBIDDEN', '8.11o an outsider cannot delete the team');
select throws_ok($$ select public.transfer_team_ownership('t96mt', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '8.11p an outsider cannot transfer ownership');
select throws_ok($$ select public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-n","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-n') $$, '42501', 'FORBIDDEN', '8.11q an outsider cannot start a game');

-- --- Owner: the remaining Owner-only actions, after every refusal above ---
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.update_team('t96m', (select row_version from public.teams where id = 't96m'), 'Matrix', '[]'::jsonb, null) ->> 'ok', 'true', '8.12a the Owner edits the team');
select is(public.save_players('t96m', '[{"player_id":"o-p","name":"Owner Player","expected_row_version":0}]'::jsonb) ->> 'ok', 'true', '8.12b the Owner edits the roster');
select is(public.save_preset('t96m', 'o-pre', 0, 'Owner Preset', '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '8.12c the Owner saves a lineup');
select is(public.save_scheduled_game('t96m', 'o-plan', 0, 'Owls', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '8.12d the Owner schedules a game');
select is(public.reopen_game('g96m-open', 0) ->> 'ok', 'true', '8.12e the Owner may reopen');
select is(public.add_profile_version('t96m', '{"profileId":"o-prof","version":1,"name":"Owner Profile"}'::jsonb) ->> 'created', 'true', '8.12f the Owner manages rule profiles');
select is(public.create_invitation('t96m', 'o-viewer@test.local', 'viewer') ->> 'ok', 'true', '8.12g the Owner invites a Viewer');
select is(public.change_role('t96m', '96000000-0000-4000-8000-000000000023', 'co_captain') ->> 'ok', 'true', '8.12h the Owner changes a non-Captain role');
select is(public.remove_member('t96m', '96000000-0000-4000-8000-000000000025') ->> 'ok', 'true', '8.12i the Owner removes a non-Captain');
select is(public.undiscard_game('g96m-disc') ->> 'ok', 'true', '8.12j the Owner restores a discarded game');
select is(public.create_invitation('t96m', 'o-captain@test.local', 'owner') ->> 'ok', 'true', '8.13a the Owner invites a Captain');
select is(public.change_role('t96m', '96000000-0000-4000-8000-000000000022', 'owner') ->> 'ok', 'true', '8.13b the Owner promotes a member to Captain');
select is(public.change_role('t96m', '96000000-0000-4000-8000-000000000022', 'scorer') ->> 'ok', 'true', '8.13c the Owner demotes a Captain');
select is(public.change_role('t96m', '96000000-0000-4000-8000-000000000024', 'scorer') ->> 'ok', 'true', '8.13d the Owner demotes another Captain');
select is(public.remove_member('t96m', '96000000-0000-4000-8000-000000000028') ->> 'ok', 'true', '8.13e the Owner removes a Captain');
select is(public.create_game('t96m', '{"schema":4,"engine":"diamond-v4","id":"g96m-o","teamName":"Matrix","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-o') ->> 'created', 'true', '8.14a the Owner starts a game');
select is(public.transfer_team_ownership('t96mt', 'v96.other@test.local') ->> 'ok', 'true', '8.14b the Owner transfers ownership');
select is(public.delete_team('t96m') ->> 'ok', 'true', '8.14c the Owner deletes the team');
reset role;
select is((select deleted_at is not null from public.teams where id = 't96m'), true, '8.14d the Owner deletion is a soft delete');
select is((select owned_by from public.teams where id = 't96mt'), '96000000-0000-4000-8000-000000000008'::uuid, '8.14e the Owner transfer took effect');

-- ===== 9. The carrgiancarlog scenario: Captain, not Owner, not League Admin (req 9.5) =====
select is(private.is_league_admin('96000000-0000-4000-8000-000000000004'), false, '9.1a carrgiancarlog is not a League Admin');
select is(private.is_team_admin('96000000-0000-4000-8000-000000000004'), false, '9.1b carrgiancarlog has no account-level team-admin capability');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(coalesce(public.account_status() -> 'league_admin', 'null'::jsonb), 'null'::jsonb, '9.1c the account view shows no League Admin status');
select is(public.save_players('t96c', '[{"player_id":"cp1","name":"Ann","expected_row_version":0}]'::jsonb) ->> 'ok', 'true', '9.2a carrgiancarlog saves the roster');
select is(public.save_scheduled_game('t96c', 'cplan', 0, 'Owls', '2026-06-01', '18:30', 'away', 'seed-generic', 1, '["cp1"]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '9.2b carrgiancarlog schedules a game');
select is(public.start_scheduled_game('t96c', 'cplan', 'dev-carr', '{"schema":4,"engine":"diamond-v4","id":"g96c","teamName":"Carr Team","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"cp1","name":"Ann"}],"lineup":[{"slotId":"s1","playerId":"cp1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb) ->> 'ok', 'true', '9.2c carrgiancarlog starts the scheduled game');
select is(public.append_game_events('g96c', 0, (select head_hash from public.games where id = 'g96c'), 1, 'dev-carr', '[{"id":"ce1","at":"2026-06-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"cp1","movements":[],"scoringOrder":[]}}]'::jsonb) ->> 'version', '1', '9.2d carrgiancarlog records a play');
select is(public.create_invitation('t96c', 'carr-viewer@test.local', 'viewer') ->> 'ok', 'true', '9.2e carrgiancarlog invites a Viewer');
select is(public.change_role('t96c', '96000000-0000-4000-8000-000000000006', 'co_captain') ->> 'ok', 'true', '9.2f carrgiancarlog promotes a Scorer to Co-Captain');
select is(public.remove_member('t96c', '96000000-0000-4000-8000-000000000022') ->> 'ok', 'true', '9.2g carrgiancarlog removes a Viewer');
select is(public.create_team('carr-own', 'No') ->> 'code', 'NOT_TEAM_ADMIN', '9.3a carrgiancarlog cannot create a cloud team');
select throws_ok($$ select public.delete_team('t96c') $$, '42501', 'FORBIDDEN', '9.3b carrgiancarlog cannot delete the team');
select throws_ok($$ select public.transfer_team_ownership('t96c', 'v96.other@test.local') $$, '42501', 'FORBIDDEN', '9.3c carrgiancarlog cannot transfer ownership');
select throws_ok($$ select public.create_invitation('t96c', 'carr-captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', '9.3d carrgiancarlog cannot invite a Captain');
select throws_ok($$ select public.change_role('t96c', '96000000-0000-4000-8000-000000000006', 'owner') $$, '42501', 'FORBIDDEN', '9.3e carrgiancarlog cannot promote to Captain');
reset role;
select is((select count(*)::int from public.team_players where team_id = 't96c' and player_id = 'cp1'), 1, '9.4a Roster Players are unchanged by the Captain actions');
select is((select count(*)::int from public.team_players where team_id = 't96c'), 1, '9.4b no role action created, removed or renamed a Roster Player');

-- ===== 10. Isolation across teams, League Admin and App Admin (req 10.1-10.4) =====
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.team_players where team_id = 't96'), 0, '10.2a a League Admin who is not a member reads no roster');
select is((select count(*)::int from public.games where team_id = 't96'), 0, '10.2b a League Admin who is not a member reads no games');
select is((select count(*)::int from public.teams where id = 't96'), 0, '10.2c a League Admin who is not a member reads no team row');
select throws_ok($$ select public.save_players('t96', '[{"player_id":"x-p","name":"X","expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', '10.2d a League Admin cannot write a team they do not belong to');
select throws_ok($$ select public.update_team('t96', (select row_version from public.teams where id = 't96'), 'Stolen', '[]'::jsonb, null) $$, '42501', 'FORBIDDEN', '10.2e a League Admin cannot rename another team');
select throws_ok($$ select public.list_team_members('t96') $$, '42501', 'FORBIDDEN', '10.2f a League Admin cannot list another team''s members');
select throws_ok($$ select public.transfer_team_ownership('t96', 'v96.owner@test.local') $$, '42501', 'FORBIDDEN', '10.2g a League Admin cannot transfer a team they do not own');
select throws_ok($$ select public.delete_team('t96') $$, '42501', 'FORBIDDEN', '10.2h a League Admin cannot delete a team they do not own');
-- App Admin has no team data access without membership.
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.team_players where team_id = 't96'), 0, '10.3a an App Admin reads no roster without membership');
select is((select count(*)::int from public.lineup_presets where team_id = 't96'), 0, '10.3b an App Admin reads no lineups without membership');
select is((select count(*)::int from public.scheduled_games where team_id = 't96'), 0, '10.3c an App Admin reads no schedule without membership');
select is((select count(*)::int from public.games where team_id = 't96'), 0, '10.3d an App Admin reads no games without membership');
select throws_ok($$ select public.list_team_members('t96') $$, '42501', 'FORBIDDEN', '10.3e an App Admin cannot list members without membership');
select throws_ok($$ select public.save_players('t96', '[{"player_id":"a-p","name":"Admin","expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', '10.3f an App Admin cannot edit a roster without membership');
select throws_ok($$ select public.create_game('t96', '{"schema":4,"engine":"diamond-v4","id":"g96-admin","teamName":"Nine Six","opponent":"Owls","date":"2026-06-01","side":"away","roster":[],"lineup":[],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-a') $$, '42501', 'FORBIDDEN', '10.3g an App Admin cannot score without membership');
-- One account, two teams, different roles.
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is((select array_agg(id order by id) from public.teams), array['t96', 't96c', 't96mt', 't96tr', 't96x'], '10.1a a member sees exactly the live teams they belong to (the Owner''s deleted matrix team is hidden)');
select is((select role from public.team_members where team_id = 't96x' and user_id = '96000000-0000-4000-8000-000000000004'), 'scorer', '10.4a the same account is only a Scorer in another team');
select throws_ok($$ select public.save_scheduled_game('t96x', 'x-plan', 0, 'Owls', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', '10.4b the Scorer role in t96x does not inherit Captain power from t96c');
select is(public.save_scheduled_game('t96c', 'c-plan-2', 0, 'Hawks', '2026-06-02', '', 'home', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', '10.4c the same account remains a Captain in its own team');

-- ===== 11. Every App Admin function refuses non-admins (req 2.8) =====
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.admin_list_league_admin_requests() $$, '42501', 'FORBIDDEN', '11.1a a Standard User cannot list requests');
select throws_ok($$ select public.admin_decide_league_admin_request(1, true) $$, '42501', 'FORBIDDEN', '11.1b a Standard User cannot decide a request');
select throws_ok($$ select public.admin_set_league_admin('x@test.local', true) $$, '42501', 'FORBIDDEN', '11.1c a Standard User cannot grant League Admin');
select throws_ok($$ select public.admin_set_team_quota('x@test.local', 5) $$, '42501', 'FORBIDDEN', '11.1d a Standard User cannot set a quota');
select throws_ok($$ select public.admin_list_league_admins() $$, '42501', 'FORBIDDEN', '11.1e a Standard User cannot list League Admins');
select throws_ok($$ select public.admin_list_team_ownership() $$, '42501', 'FORBIDDEN', '11.1f a Standard User cannot list team ownership');
select throws_ok($$ select public.admin_reassign_team_owner('t96', 'x@test.local') $$, '42501', 'FORBIDDEN', '11.1g a Standard User cannot reassign ownership');
select throws_ok($$ select public.admin_list_captain_account_requests() $$, '42501', 'FORBIDDEN', '11.1h the v0.9.5 wrapper refuses a Standard User');
select throws_ok($$ select public.admin_decide_captain_account_request(1, true) $$, '42501', 'FORBIDDEN', '11.1i the v0.9.5 decision wrapper refuses a Standard User');
select throws_ok($$ select public.admin_set_captain_account('x@test.local', true) $$, '42501', 'FORBIDDEN', '11.1j the v0.9.5 grant wrapper refuses a Standard User');
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.admin_list_league_admin_requests() $$, '42501', 'FORBIDDEN', '11.2a a League Admin who is not App Admin cannot list requests');
select throws_ok($$ select public.admin_decide_league_admin_request(1, true) $$, '42501', 'FORBIDDEN', '11.2b a League Admin cannot decide a request');
select throws_ok($$ select public.admin_set_league_admin('x@test.local', true) $$, '42501', 'FORBIDDEN', '11.2c a League Admin cannot grant League Admin');
select throws_ok($$ select public.admin_set_team_quota('x@test.local', 5) $$, '42501', 'FORBIDDEN', '11.2d a League Admin cannot set a quota');
select throws_ok($$ select public.admin_list_league_admins() $$, '42501', 'FORBIDDEN', '11.2e a League Admin cannot list League Admins');
select throws_ok($$ select public.admin_list_team_ownership() $$, '42501', 'FORBIDDEN', '11.2f a League Admin cannot list team ownership');
select throws_ok($$ select public.admin_reassign_team_owner('t96', 'x@test.local') $$, '42501', 'FORBIDDEN', '11.2g a League Admin cannot reassign ownership');
select throws_ok($$ select public.admin_list_captain_account_requests() $$, '42501', 'FORBIDDEN', '11.2h the v0.9.5 wrapper refuses a League Admin');
select throws_ok($$ select public.admin_decide_captain_account_request(1, true) $$, '42501', 'FORBIDDEN', '11.2i the v0.9.5 decision wrapper refuses a League Admin');
select throws_ok($$ select public.admin_set_captain_account('x@test.local', true) $$, '42501', 'FORBIDDEN', '11.2j the v0.9.5 grant wrapper refuses a League Admin');
reset role;
select is((select count(*)::int from public.league_admins where user_id = '96000000-0000-4000-8000-000000000012'), 0, '11.2k the refused admin calls changed nothing');

-- ===== 12. Migration backfill (req 11.1-11.8) =====
-- New people are created after the migration, so the tests call the same idempotent backfill explicitly.
-- The fixture covers both legacy grant sources, a creator-owner, an earliest Captain, the no-Captain edge,
-- seven owned teams (transitional quota) and an owner who must not become a League Admin by ownership alone.
reset role;
insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('96000000-0000-4000-8000-000000000030', 'v96.bfcreator@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000031', 'v96.bfearliest@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000032', 'v96.bflater@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000033', 'v96.bfearly@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000034', 'v96.bfnocap@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000035', 'v96.bfseven@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000036', 'v96.bfowneronly@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000037', 'v96.bfallowlisted@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000038', 'v96.bfover@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('96000000-0000-4000-8000-000000000039', 'v96.bfnocapla@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb);
insert into private.signup_allowlist (email, note) values ('v96.bfallowlisted@test.local', 'backfill OR-source fixture');

insert into public.teams (id, name, created_by) values
  ('bf-creator', 'Backfill Creator', '96000000-0000-4000-8000-000000000030'),
  ('bf-earliest', 'Backfill Earliest', '96000000-0000-4000-8000-000000000031'),
  ('bf-nocap', 'Backfill No Captain', '96000000-0000-4000-8000-000000000034'),
  ('bf-owneronly', 'Backfill Owner Only', '96000000-0000-4000-8000-000000000036'),
  ('bf-nocap-la', 'Backfill No Captain League Admin', '96000000-0000-4000-8000-000000000039');
insert into public.teams (id, name, created_by)
select 'bf-seven-' || g, 'Backfill Seven ' || g, '96000000-0000-4000-8000-000000000035'
from generate_series(1, 7) as g;
-- 51 live teams for a legacy-granted account: the transitional quota must cap at the table limit.
insert into public.teams (id, name, created_by)
select 'bf-over-' || g, 'Backfill Over ' || g, '96000000-0000-4000-8000-000000000038'
from generate_series(1, 51) as g;

insert into public.team_members (team_id, user_id, role, joined_at) values
  -- The creator is a Captain, so the creator wins even though another Captain joined earlier.
  ('bf-creator', '96000000-0000-4000-8000-000000000030', 'owner', '2026-01-01T00:00:00Z'),
  ('bf-creator', '96000000-0000-4000-8000-000000000031', 'owner', '2025-01-01T00:00:00Z'),
  -- The creator is only a Viewer: the earliest-joined Captain wins.
  ('bf-earliest', '96000000-0000-4000-8000-000000000031', 'viewer', '2024-01-01T00:00:00Z'),
  ('bf-earliest', '96000000-0000-4000-8000-000000000032', 'owner', '2026-01-01T00:00:00Z'),
  ('bf-earliest', '96000000-0000-4000-8000-000000000033', 'owner', '2025-01-01T00:00:00Z'),
  -- No Captain at all: the creator is retained and the team is flagged.
  ('bf-nocap', '96000000-0000-4000-8000-000000000034', 'scorer', '2024-01-01T00:00:00Z'),
  ('bf-owneronly', '96000000-0000-4000-8000-000000000036', 'owner', '2024-01-01T00:00:00Z'),
  -- The creator is an active League Admin after the backfill, but has no Captain membership.
  ('bf-nocap-la', '96000000-0000-4000-8000-000000000039', 'scorer', '2024-01-01T00:00:00Z');
insert into public.team_members (team_id, user_id, role, joined_at)
select 'bf-seven-' || g, '96000000-0000-4000-8000-000000000035', 'owner', '2024-01-01T00:00:00Z'
from generate_series(1, 7) as g;
insert into public.team_members (team_id, user_id, role, joined_at)
select 'bf-over-' || g, '96000000-0000-4000-8000-000000000038', 'owner', '2024-01-01T00:00:00Z'
from generate_series(1, 51) as g;

-- Checksums of every table the backfill must leave untouched (team_members, games, game_events, team_players).
create temporary table v96_before_backfill as
select
  (select md5(coalesce(string_agg(md5(to_jsonb(m)::text), '|' order by m.team_id, m.user_id), ''))
     from public.team_members m) as team_members,
  (select md5(coalesce(string_agg(md5(to_jsonb(g)::text), '|' order by g.id), ''))
     from public.games g) as games,
  (select md5(coalesce(string_agg(md5(to_jsonb(e)::text), '|' order by e.game_id, e.seq), ''))
     from public.game_events e) as game_events,
  (select md5(coalesce(string_agg(md5(to_jsonb(p)::text), '|' order by p.team_id, p.player_id), ''))
     from public.team_players p) as team_players;

select set_config('t.backfill1', private.v096_backfill()::text, true);

select is((select owned_by from public.teams where id = 'bf-creator'), '96000000-0000-4000-8000-000000000030'::uuid, '12.1a the creator wins when the creator is a Captain');
select is((select owned_by from public.teams where id = 'bf-earliest'), '96000000-0000-4000-8000-000000000033'::uuid, '12.1b otherwise the earliest-joined Captain wins');
select is((select owned_by from public.teams where id = 'bf-nocap'), '96000000-0000-4000-8000-000000000034'::uuid, '12.1c a team with no Captain keeps its creator as Owner');
select ok(current_setting('t.backfill1')::jsonb -> 'needs_review' ? 'bf-nocap', '12.1d the no-Captain team is listed as needs_review');
select is((select team_quota from public.league_admins where user_id = '96000000-0000-4000-8000-000000000035'), 7, '12.2a a legacy grant with seven owned teams gets transitional quota 7');
select is(private.owned_count('96000000-0000-4000-8000-000000000035'), 7, '12.2b all seven backfilled owned teams count');
select is((select team_quota from public.league_admins where user_id = '96000000-0000-4000-8000-000000000038'), 50, '12.2c 51 live owned teams cap the transitional quota at 50 instead of aborting');
select is(private.owned_count('96000000-0000-4000-8000-000000000038'), 51, '12.2d every one of the 51 owned teams is kept');
select is((select count(*)::int from public.league_admins where user_id = '96000000-0000-4000-8000-000000000036'), 0, '12.3a owning a team alone does not make a League Admin');
select is(private.is_league_admin('96000000-0000-4000-8000-000000000037'), true, '12.4a the old allowlist source is preserved as League Admin');
select is((select team_quota from public.league_admins where user_id = '96000000-0000-4000-8000-000000000037'), 5, '12.4b a migrated League Admin with no owned teams gets the default quota');
select is((select md5(coalesce(string_agg(md5(to_jsonb(m)::text), '|' order by m.team_id, m.user_id), '')) from public.team_members m),
          (select team_members from v96_before_backfill), '12.5a the backfill leaves every team_members row unchanged');
select is((select md5(coalesce(string_agg(md5(to_jsonb(g)::text), '|' order by g.id), '')) from public.games g),
          (select games from v96_before_backfill), '12.5b the backfill leaves every games row unchanged');
select is((select md5(coalesce(string_agg(md5(to_jsonb(e)::text), '|' order by e.game_id, e.seq), '')) from public.game_events e),
          (select game_events from v96_before_backfill), '12.5c the backfill leaves every game_events row unchanged');
select is((select md5(coalesce(string_agg(md5(to_jsonb(p)::text), '|' order by p.team_id, p.player_id), '')) from public.team_players p),
          (select team_players from v96_before_backfill), '12.5d the backfill leaves every team_players row unchanged');

-- needs_review also covers an active League Admin over quota and a no-Captain backfill whose
-- creator is an active League Admin.
select set_config('request.jwt.claims', '{"sub":"96000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(public.admin_list_team_ownership()) r
           where r ->> 'team_id' = 'bf-over-1' and r ->> 'owner_is_league_admin' = 'true'
             and r ->> 'needs_review' = 'true'), 1,
          '12.7a an active League Admin whose quota is below owned_count is flagged needs_review');
select is((select count(*)::int from public.team_members
           where team_id = 'bf-nocap-la' and user_id = '96000000-0000-4000-8000-000000000039' and role = 'owner'), 0,
          '12.7b the no-Captain backfill case has no Owner membership');
select is((select count(*)::int from jsonb_array_elements(public.admin_list_team_ownership()) r
           where r ->> 'team_id' = 'bf-nocap-la' and r ->> 'owner_is_league_admin' = 'true'
             and r ->> 'needs_review' = 'true'), 1,
          '12.7c a no-Captain team whose creator is an active League Admin is flagged needs_review');
reset role;

-- A second run on the same data changes neither League Admin rows nor owner assignments.
create temporary table v96_after_backfill as
select
  (select jsonb_agg(to_jsonb(la) order by la.user_id) from public.league_admins la) as league_admins,
  (select jsonb_agg(jsonb_build_object('id', t.id, 'owned_by', t.owned_by) order by t.id) from public.teams t) as owners;
select set_config('t.backfill2', private.v096_backfill()::text, true);
select is(current_setting('t.backfill2')::jsonb -> 'needs_review', '[]'::jsonb, '12.6a a second backfill has no needs_review rows');
select is((select jsonb_agg(to_jsonb(la) order by la.user_id) from public.league_admins la),
          (select league_admins from v96_after_backfill), '12.6b a second backfill changes no League Admin row');
select is((select jsonb_agg(jsonb_build_object('id', t.id, 'owned_by', t.owned_by) order by t.id) from public.teams t),
          (select owners from v96_after_backfill), '12.6c a second backfill changes no team Owner');

select * from finish();
rollback;