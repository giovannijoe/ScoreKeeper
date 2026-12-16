-- ScoreKeeper v0.9.0 database tests · 02 teams, invitations, roles and cross-team isolation
-- Generated layout, hand-reviewed. Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(95);

-- Six people: team A's owner, scorer and viewer, team B's owner, an outsider and an invitee.
insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a.owner@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'a.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'a.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'b.owner@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('cccccccc-0000-4000-8000-000000000001', 'outsider@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('dddddddd-0000-4000-8000-000000000001', 'invitee@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'a.captain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);

-- v0.9.6: migrate the legacy app_metadata grant to League Admin rows before any assertion.
do $$ begin perform private.v096_backfill(); end $$;

-- ===== Teams and invitations (through the real functions) =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('team-a', 'Alpha') ->> 'created', 'true', 'a signed-in user creates a team and becomes its owner');
select is(public.create_team('team-a', 'Alpha') ->> 'created', 'false', 'create_team is idempotent for the same owner and id');
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_team('team-b', 'Bravo') ->> 'ok', 'true', 'owner B creates team B');
select is(public.create_team('team-a', 'Stolen') ->> 'code', 'ID_TAKEN', 'nobody can claim another owner''s team id');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select set_config('t.inv_s', public.create_invitation('team-a', '  A.Scorer@Test.LOCAL ', 'scorer')::text, true);
select set_config('t.inv_v', public.create_invitation('team-a', 'a.viewer@test.local', 'viewer')::text, true);
select ok(current_setting('t.inv_s')::jsonb ->> 'code' ~ '^[0-9a-f]{64}$', 'an invitation returns a one-time code once');
select is((select count(*)::int from public.team_invitations where email = 'a.scorer@test.local'), 1, 'invitation emails are normalized to lower case');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.accept_invitation(current_setting('t.inv_v')::jsonb ->> 'code') ->> 'code', 'INVALID_INVITATION', 'a code addressed to another email is refused');
select is(public.accept_invitation(current_setting('t.inv_s')::jsonb ->> 'code') ->> 'role', 'scorer', 'the invited scorer joins with the invited role');
select is(public.accept_invitation(current_setting('t.inv_s')::jsonb ->> 'code') ->> 'code', 'INVALID_INVITATION', 'an invitation is single use');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.accept_invitation(current_setting('t.inv_v')::jsonb ->> 'code') ->> 'role', 'viewer', 'the invited viewer joins');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select set_config('t.inv_i', public.create_invitation('team-a', 'invitee@test.local', 'viewer')::text, true);
reset role;
select set_config('request.jwt.claims', '', true);
update public.team_invitations set expires_at = now() - interval '1 minute' where email = 'invitee@test.local' and revoked_at is null;
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.accept_invitation(current_setting('t.inv_i')::jsonb ->> 'code') ->> 'code', 'INVALID_INVITATION', 'an expired invitation is refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select set_config('t.inv_r', public.create_invitation('team-a', 'invitee@test.local', 'viewer')::text, true);
select is(public.revoke_invitation((current_setting('t.inv_r')::jsonb ->> 'invitation_id')::uuid) ->> 'ok', 'true', 'the owner revokes an invitation');
reset role;
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.accept_invitation(current_setting('t.inv_r')::jsonb ->> 'code') ->> 'code', 'INVALID_INVITATION', 'a revoked invitation is refused');
select is((select count(*)::int from (select public.accept_invitation('wrong-' || g) from generate_series(1, 8) g) x), 8, 'eight more wrong codes');
select is(public.accept_invitation('anything') ->> 'code', 'RATE_LIMITED', 'redeeming codes is rate-limited after 10 failures an hour');
select is((select count(*)::int from public.teams), 0, 'failed attempts grant no access');

-- ===== Roster, team, presets and profiles: version-checked, idempotent writes =====
-- v0.9.4 (D-07): roster, team and preset writes need Co-Captain or Captain, so the Captain makes them here. A Scorer's refusal for each
-- of them is in 08_v094_roles_integrity.
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_players('team-a', '[{"player_id":"p1","name":"Ann","number":"7","category":"F","active":true,"expected_row_version":0},{"player_id":"p2","name":"Bob","number":"12","category":"M","active":true,"expected_row_version":0}]'::jsonb, '00000000-0000-4000-8000-0000000000a1'::uuid) ->> 'ok', 'true', 'the Captain saves roster players');
select is(public.save_players('team-a', '[{"player_id":"p1","name":"Ann","number":"7","category":"F","active":true,"expected_row_version":0},{"player_id":"p2","name":"Bob","number":"12","category":"M","active":true,"expected_row_version":0}]'::jsonb, '00000000-0000-4000-8000-0000000000a1'::uuid) -> 'row_versions' ->> 'p1', '1', 'a retried mutation returns the stored result and writes nothing twice');
select is(public.save_players('team-a', '[{"player_id":"p1","name":"Ann B","number":"7","category":"F","active":true,"expected_row_version":0}]'::jsonb) ->> 'code', 'ROW_VERSION_CONFLICT', 'a stale roster edit is a conflict, never a silent overwrite');
select throws_ok($$ select public.save_players('team-a', '[{"player_id":"p9","name":"X","active":"yes","expected_row_version":0}]'::jsonb) $$, '22023', null, 'malformed player rows are refused before anything is written');
select is((select name from public.team_players where team_id = 'team-a' and player_id = 'p1'), 'Ann', 'the conflicting edit changed nothing');
select is(public.update_team('team-a', 1, 'Alpha', '["p1","p2"]'::jsonb, null) ->> 'row_version', '2', 'the Captain updates the team with the expected version');
select is(public.update_team('team-a', 1, 'Alpha 2', '["p2","p1"]'::jsonb, null) ->> 'code', 'ROW_VERSION_CONFLICT', 'a stale team update is a conflict');
select is(public.save_preset('team-a', 'pre1', 0, 'Default', '["p1","p2"]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', 'the Captain saves a lineup preset');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.add_profile_version('team-a', '{"profileId":"lg1","version":1,"name":"League"}'::jsonb) ->> 'created', 'true', 'the team owner adds a league profile version');
select is(public.add_profile_version('team-a', '{"profileId":"lg1","version":1,"name":"League"}'::jsonb) ->> 'created', 'false', 'the same profile version again is a no-op');
select is(public.add_profile_version('team-a', '{"profileId":"lg1","version":1,"name":"Changed"}'::jsonb) ->> 'code', 'PROFILE_VERSION_EXISTS', 'a saved profile version can never be changed');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.create_invitation('team-a', 'x@test.local', 'viewer') $$, '42501', 'FORBIDDEN', 'a scorer cannot invite');
select throws_ok($$ select public.change_role('team-a', 'aaaaaaaa-0000-4000-8000-000000000003', 'scorer') $$, '42501', 'FORBIDDEN', 'a scorer cannot change roles');
select throws_ok($$ select public.delete_team('team-a') $$, '42501', 'FORBIDDEN', 'a scorer cannot delete the team');

-- ===== A viewer reads but never writes =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is((select array_agg(id order by id) from public.teams), array['team-a'], 'a viewer sees exactly their own team');
select is((select count(*)::int from public.team_members), 3, 'a viewer sees their team''s members only');
select is((select count(*)::int from public.team_players), 2, 'a viewer sees the roster');
select is((select count(*)::int from public.team_invitations), 0, 'only owners can list invitations');
select ok(not exists (select 1 from jsonb_array_elements(public.list_team_members('team-a')) m where m ->> 'email' is not null), 'non-owners never see member emails');
select throws_ok($$ select public.save_players('team-a', '[{"player_id": "p3", "name": "Cy", "number": "1", "expected_row_version": 0}]'::jsonb) $$, '42501', 'FORBIDDEN', 'a viewer cannot edit the roster');
select throws_ok($$ select public.update_team('team-a', 2, 'X', '[]'::jsonb, null) $$, '42501', 'FORBIDDEN', 'a viewer cannot edit the team');
select throws_ok($$ select public.save_preset('team-a', 'pre2', 0, 'X', '[]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', 'a viewer cannot save presets');
select throws_ok($$ select public.list_team_members('team-b') $$, '42501', 'FORBIDDEN', 'a member of A cannot list team B''s members');

reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select ok(public.list_team_members('team-a') @> '[{"email":"a.owner@test.local","role":"owner"},{"email":"a.viewer@test.local","role":"viewer"}]'::jsonb, 'owners see member emails');
select ok((select count(*) from public.team_invitations where team_id = 'team-a') > 0, 'owners see their team''s invitations');
select throws_ok($$ select code_hash from public.team_invitations $$, '42501', null, 'not even an owner can read code hashes');
select ok((select count(*) from public.audit_log where team_id = 'team-a' and action = 'invitation.accept') = 2, 'owners see the team audit trail');

-- ===== Cross-team attacks: owner of team B against team A =====
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select array_agg(id order by id) from public.teams), array['team-b'], 'owner B sees only team B');
select is((select count(*)::int from public.teams where id = 'team-a'), 0, 'filtering on team A''s id returns nothing');
select is((select count(*)::int from public.team_members where team_id = 'team-a'), 0, 'team A''s members are invisible to B');
select is((select count(*)::int from public.team_players where team_id = 'team-a'), 0, 'team A''s roster is invisible to B');
select is((select count(*)::int from public.lineup_presets where team_id = 'team-a'), 0, 'team A''s presets are invisible to B');
select is((select count(*)::int from public.league_profiles where team_id = 'team-a'), 0, 'team A''s league profiles are invisible to B');
select is((select count(*)::int from public.audit_log where team_id = 'team-a'), 0, 'team A''s audit trail is invisible to B');
select is((select count(*)::int from public.team_invitations where team_id = 'team-a'), 0, 'team A''s invitations are invisible to B');
select throws_ok($$ select public.save_players('team-a', '[{"player_id": "p3", "name": "Cy", "number": "1", "expected_row_version": 0}]'::jsonb) $$, '42501', 'FORBIDDEN', 'B cannot edit A''s roster through a function');
select throws_ok($$ select public.update_team('team-a', 2, 'Pwned', '[]'::jsonb, null) $$, '42501', 'FORBIDDEN', 'B cannot rename team A');
select throws_ok($$ select public.add_profile_version('team-a', '{"profileId":"x","version":1}'::jsonb) $$, '42501', 'FORBIDDEN', 'B cannot add A''s league profiles');
select throws_ok($$ select public.create_invitation('team-a', 'b.owner@test.local', 'owner') $$, '42501', 'FORBIDDEN', 'B cannot invite themselves into A');
select throws_ok($$ select public.change_role('team-a', 'bbbbbbbb-0000-4000-8000-000000000001', 'owner') $$, '42501', 'FORBIDDEN', 'B cannot make themselves A''s owner');
select throws_ok($$ select public.remove_member('team-a', 'aaaaaaaa-0000-4000-8000-000000000001') $$, '42501', 'FORBIDDEN', 'B cannot remove A''s owner');
select throws_ok($$ select public.delete_team('team-a') $$, '42501', 'FORBIDDEN', 'B cannot delete team A');
select throws_ok($$ select public.revoke_invitation((current_setting('t.inv_r')::jsonb ->> 'invitation_id')::uuid) $$, '42501', 'FORBIDDEN', 'B cannot revoke A''s invitations');
select throws_ok($$ insert into public.team_members (team_id, user_id, role) values ('team-a', 'bbbbbbbb-0000-4000-8000-000000000001', 'owner') $$, '42501', null, 'no direct insert into memberships');
select throws_ok($$ update public.teams set name = 'Pwned' where id = 'team-a' $$, '42501', null, 'no direct update of teams');
select throws_ok($$ delete from public.team_players where team_id = 'team-a' $$, '42501', null, 'no direct delete of players');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ update public.teams set name = 'Direct' where id = 'team-a' $$, '42501', null, 'not even the owner can bypass the functions');
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.teams), 0, 'an outsider sees no teams');
select is((select count(*)::int from public.team_players), 0, 'an outsider sees no players');
select throws_ok($$ select public.leave_team('team-a') $$, '42501', 'FORBIDDEN', 'an outsider cannot even leave a team they are not in');

-- ===== Signed-out (anon) =====
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select count(*) from public.teams $$, '42501', null, 'signed-out users cannot read teams');
select throws_ok($$ select count(*) from public.team_players $$, '42501', null, 'signed-out users cannot read rosters');
select throws_ok($$ select public.create_team('t-anon', 'X') $$, '42501', null, 'signed-out users cannot call write functions');
select throws_ok($$ select public.accept_invitation('x') $$, '42501', null, 'signed-out users cannot redeem invitations');

-- ===== Q-17: a non-owner Captain cannot delete the team or manage Captains =====
-- Q-17 / Requirement 9.3/9.4: the Captain role is team-scoped; only the accountable Owner (owned_by)
-- may delete the team or grant/remove the Captain role. aaaa...004 is a team_members 'owner' row
-- but is neither team-a's creator/owned_by nor an active League Admin.
reset role;
select is(private.is_league_admin('aaaaaaaa-0000-4000-8000-000000000004'), false, 'Q-17 a non-owner Captain is not automatically a League Admin');
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select set_config('t.inv_c', public.create_invitation('team-a', 'a.captain@test.local', 'owner')::text, true);
select is(current_setting('t.inv_c')::jsonb ->> 'ok', 'true', 'Q-17 the accountable Owner can invite a Captain');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.accept_invitation(current_setting('t.inv_c')::jsonb ->> 'code') ->> 'role', 'owner', 'Q-17 the non-owner Captain holds the Captain team role');
select throws_ok($$ select public.delete_team('team-a') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot delete the team');
select throws_ok($$ select public.create_invitation('team-a', 'another.captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot invite a Captain');
select throws_ok($$ select public.change_role('team-a', 'aaaaaaaa-0000-4000-8000-000000000003', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot promote to Captain');
select throws_ok($$ select public.change_role('team-a', 'aaaaaaaa-0000-4000-8000-000000000004', 'scorer') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot demote a Captain');
select throws_ok($$ select public.remove_member('team-a', 'aaaaaaaa-0000-4000-8000-000000000004') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot remove a Captain');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.change_role('team-a', 'aaaaaaaa-0000-4000-8000-000000000003', 'owner') ->> 'ok', 'true', 'Q-17 the accountable Owner can promote to Captain');
select is(public.change_role('team-a', 'aaaaaaaa-0000-4000-8000-000000000003', 'viewer') ->> 'ok', 'true', 'Q-17 the accountable Owner can demote from Captain');
select is(public.remove_member('team-a', 'aaaaaaaa-0000-4000-8000-000000000004') ->> 'ok', 'true', 'Q-17 the accountable Owner can remove a non-owner Captain');

-- ===== Membership management and the last owner =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
-- v0.9.2's last-Captain rule raised 55000 from the LAST_OWNER trigger. Since v0.9.6 the accountable
-- Owner's membership is protected first: the guard raises 42501 OWNER_MEMBERSHIP (Requirement 5.3, Q-17).
select throws_ok($$ select public.leave_team('team-a') $$, '42501', 'OWNER_MEMBERSHIP', 'the last owner cannot leave');
select throws_ok($$ select public.change_role('team-a', 'aaaaaaaa-0000-4000-8000-000000000001', 'viewer') $$, '42501', 'OWNER_MEMBERSHIP', 'the last owner cannot demote themselves');
select is(public.create_invitation('team-a', 'a.viewer@test.local', 'scorer') ->> 'code', 'ALREADY_MEMBER', 'inviting an existing member is refused');
select is(public.change_role('team-a', 'aaaaaaaa-0000-4000-8000-000000000002', 'viewer') ->> 'ok', 'true', 'the owner demotes the scorer');
select is(public.revoke_invitation((current_setting('t.inv_r')::jsonb ->> 'invitation_id')::uuid) ->> 'code', 'NOT_OPEN', 'revoking an invitation twice changes nothing');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_players('team-a', '[{"player_id": "p3", "name": "Cy", "number": "1", "expected_row_version": 0}]'::jsonb) $$, '42501', 'FORBIDDEN', 'a demoted scorer loses write access immediately');
select is(public.leave_team('team-a') ->> 'ok', 'true', 'a member can leave');
select is((select count(*)::int from public.teams), 0, 'after leaving, the team is invisible');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.remove_member('team-a', 'aaaaaaaa-0000-4000-8000-000000000003') ->> 'ok', 'true', 'the owner removes the viewer');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.team_players), 0, 'a removed member loses read access immediately');

-- ===== Soft delete =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
-- Q-17 / Requirement 9.3/9.4: the accountable Owner's positive delete case (the non-owner Captain was refused above).
select is(public.delete_team('team-a') ->> 'ok', 'true', 'the owner deletes the team');
select is((select count(*)::int from public.teams), 0, 'a deleted team is hidden, even from its owner');
select throws_ok($$ select public.update_team('team-a', 2, 'Back', '[]'::jsonb, null) $$, '42501', 'FORBIDDEN', 'a deleted team accepts no writes');
reset role;
select set_config('request.jwt.claims', '', true);
select ok((select deleted_at is not null from public.teams where id = 'team-a'), 'the team row is kept for recovery (soft delete)');

reset role;
select * from finish();
rollback;
