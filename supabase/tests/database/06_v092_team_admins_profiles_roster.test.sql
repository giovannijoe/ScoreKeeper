-- ScoreKeeper v0.9.2 database tests · 06 team admins, invitation preview, owner-only profiles, roster status, team type
-- Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(52);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('ee111111-0000-4000-8000-000000000001', 'meta.admin@test.local',   now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('ee111111-0000-4000-8000-000000000002', 'listed.admin@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('ee111111-0000-4000-8000-000000000003', 'plain@test.local',        now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('ee111111-0000-4000-8000-000000000004', 'invitee@test.local',      now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('ee111111-0000-4000-8000-000000000005', 'captain@test.local',      now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('ee111111-0000-4000-8000-000000000006', 'flag.false@test.local',   now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": false}'::jsonb, '{}'::jsonb);
insert into private.signup_allowlist (email, note) values ('listed.admin@test.local', 'team admin');

-- v0.9.6: migrate the legacy app_metadata/allowlist grants to League Admin rows before any assertion.
do $$ begin perform private.v096_backfill(); end $$;

-- ===== Who may create a team =====
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.can_create_teams() ->> 'can_create_teams', 'false', 'an account that is not a team admin may not create teams');
select is(public.create_team('t-plain', 'Nope') ->> 'code', 'NOT_TEAM_ADMIN', 'create_team refuses it, with its own code');
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.can_create_teams() ->> 'can_create_teams', 'false', 'can_create_teams set to false is not an admin');
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.can_create_teams() ->> 'can_create_teams', 'true', 'an account with can_create_teams in its app metadata is a team admin');
select is(public.create_team('t-meta', 'Meta FC') ->> 'created', 'true', 'a team admin creates a team and becomes its owner');
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.can_create_teams() ->> 'can_create_teams', 'true', 'an account on the sign-up list is a team admin');
select is(public.create_team('t-listed', 'Listed FC') ->> 'ok', 'true', 'and creates a team');
reset role;
select is((select count(*)::int from public.teams where id = 't-plain'), 0, 'the refused request created nothing');
select is((select count(*)::int from public.team_members where team_id = 't-plain'), 0, 'and no membership');

-- ===== Preview an invitation before accepting it =====
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select set_config('sk.code', public.create_invitation('t-meta', 'invitee@test.local', 'co_captain') ->> 'code', true);
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.invitation_preview(current_setting('sk.code')) ->> 'team_name', 'Meta FC', 'the invited person sees the team name before accepting');
select is(public.invitation_preview(current_setting('sk.code')) ->> 'role', 'co_captain', 'and the role (v0.9.4: a Co-Captain, who edits the roster)');
select is(public.invitation_preview('not-a-real-code') ->> 'code', 'INVALID_INVITATION', 'an unknown code shows nothing');
reset role;
select is((select count(*)::int from public.team_members where team_id = 't-meta' and user_id = 'ee111111-0000-4000-8000-000000000004'), 0, 'a preview never adds the person to the team');
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.invitation_preview(current_setting('sk.code')) ->> 'code', 'INVALID_INVITATION', 'someone else cannot preview an invitation addressed to another email');
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.accept_invitation(current_setting('sk.code')) ->> 'role', 'co_captain', 'accepting still works exactly as before');
select is(public.invitation_preview(current_setting('sk.code')) ->> 'code', 'INVALID_INVITATION', 'a used invitation previews as invalid');

-- ===== League profiles: owner only, never built-in =====
select throws_ok($$ select public.add_profile_version('t-meta', '{"profileId":"custom-1","version":1,"name":"Mine"}'::jsonb) $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot add a league profile (Captain only)');
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.add_profile_version('t-meta', '{"profileId":"custom-1","version":1,"name":"Mine"}'::jsonb) ->> 'created', 'true', 'the team owner adds a custom profile');
select is(public.add_profile_version('t-meta', '{"profileId":"seed-whitby","version":9,"name":"Edited built-in"}'::jsonb) ->> 'code', 'BUILT_IN_PROFILE', 'a built-in profile id is refused, even for the owner');
reset role;
select is((select count(*)::int from public.league_profiles where team_id = 't-meta'), 1, 'only the custom profile was stored');

-- ===== Roster status =====
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_players('t-meta', '[{"player_id":"r1","name":"Ann","number":"1","category":"F","roster_status":"call_up","active":false,"expected_row_version":0},{"player_id":"r2","name":"Bo","active":true,"expected_row_version":0}]'::jsonb) ->> 'ok', 'true', 'a Co-Captain saves players with and without a roster status');
reset role;
select is((select roster_status || '/' || active::text from public.team_players where team_id = 't-meta' and player_id = 'r1'), 'call_up/true', 'a call-up is active: the status wins over a contradicting active flag');
select is((select coalesce(roster_status, 'none') || '/' || active::text from public.team_players where team_id = 't-meta' and player_id = 'r2'), 'none/true', 'a player saved without a status keeps none (derived from active)');
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_players('t-meta', '[{"player_id":"r1","name":"Ann 2","number":"1","category":"F","active":true,"expected_row_version":1}]'::jsonb) ->> 'ok', 'true', 'a v0.9.1 device edits the name without a status');
reset role;
select is((select roster_status from public.team_players where team_id = 't-meta' and player_id = 'r1'), 'call_up', 'and the call-up status is kept');
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_players('t-meta', '[{"player_id":"r1","name":"Ann 2","number":"1","category":"F","active":false,"expected_row_version":2}]'::jsonb) ->> 'ok', 'true', 'a v0.9.1 device marks the player inactive');
reset role;
select is((select coalesce(roster_status, 'none') || '/' || active::text from public.team_players where team_id = 't-meta' and player_id = 'r1'), 'none/false', 'the status then follows active (derived inactive)');
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_players('t-meta', '[{"player_id":"r2","name":"Bo","roster_status":"inactive","expected_row_version":1}]'::jsonb) ->> 'ok', 'true', 'a status of inactive');
select throws_ok($$ select public.save_players('t-meta', '[{"player_id":"r2","name":"Bo","roster_status":"bench","expected_row_version":2}]'::jsonb) $$, '22023', null, 'bench is a game-day choice, not a roster status: refused');
reset role;
select is((select active::text from public.team_players where team_id = 't-meta' and player_id = 'r2'), 'false', 'inactive sets active to false');

-- ===== Team type, and a lineup that disappears =====
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select is(public.update_team('t-meta', 1, 'Meta FC', '["r1","r2"]'::jsonb, null, null, 'coed') ->> 'row_version', '2', 'a Co-Captain sets the team type with the usual version check');
select is(public.update_team('t-meta', 2, 'Meta FC', '["r1","r2"]'::jsonb, null) ->> 'row_version', '3', 'the six-argument call a v0.9.1 device makes still works');
select throws_ok($$ select public.update_team('t-meta', 3, 'Meta FC', '["r1","r2"]'::jsonb, null, null, 'mixed') $$, '22023', null, 'an unknown team type is refused');
reset role;
select is((select team_type from public.teams where id = 't-meta'), 'coed', 'and the six-argument call left the type as it was');
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.update_team('t-meta', 3, 'Meta FC', '["r1","r2"]'::jsonb, '{"lineup":["r1"],"bench":[]}'::jsonb) ->> 'row_version', '4', 'the owner saves a default lineup');
select is(public.update_team('t-meta', 4, 'Meta FC', '["r1","r2"]'::jsonb, null) ->> 'row_version', '5', 'a later save without one clears it');
reset role;
select is((select count(*)::int from public.audit_log where team_id = 't-meta' and action = 'team.default_lineup_cleared'), 1, 'and exactly that is recorded in the audit log, so the cause can be found');

-- ===== An owner keeps the team they have, even after losing the admin flag =====
-- v0.9.6 revocation is the League Admin row (Q-19), not the legacy app_metadata flag. Setting
-- revoked_at in the same statement keeps the league_admins_revoked check constraint satisfied.
update public.league_admins set active=false, revoked_at=now() where user_id='ee111111-0000-4000-8000-000000000001';
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.can_create_teams() ->> 'can_create_teams', 'false', 'when the admin flag is removed, creating teams stops');
select is(public.create_team('t-meta', 'Meta FC') ->> 'created', 'false', 'but a retry for a team the owner already created is still an idempotent success');
select is(public.create_team('t-meta-2', 'Second') ->> 'code', 'NOT_TEAM_ADMIN', 'and a new team is refused');

-- ===== Q-17: a non-owner Captain cannot delete the team or manage Captains =====
-- Q-17 / Requirement 9.3/9.4: the Captain role is team-scoped; only the accountable Owner (owned_by)
-- may delete the team or grant/remove the Captain role. ee...005 is a team_members 'owner' row
-- but is neither t-meta's creator/owned_by nor an active League Admin.
reset role;
select is(private.is_league_admin('ee111111-0000-4000-8000-000000000005'), false, 'Q-17 a non-owner Captain is not automatically a League Admin');
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select set_config('sk.captain_invite', public.create_invitation('t-meta', 'captain@test.local', 'owner')::text, true);
select is(current_setting('sk.captain_invite')::jsonb ->> 'ok', 'true', 'Q-17 the accountable Owner can invite a Captain');
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select is(public.accept_invitation(current_setting('sk.captain_invite')::jsonb ->> 'code') ->> 'role', 'owner', 'Q-17 the non-owner Captain holds the Captain team role');
select throws_ok($$ select public.delete_team('t-meta') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot delete the team');
select throws_ok($$ select public.create_invitation('t-meta', 'another.captain@test.local', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot invite a Captain');
select throws_ok($$ select public.change_role('t-meta', 'ee111111-0000-4000-8000-000000000004', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot promote to Captain');
select throws_ok($$ select public.change_role('t-meta', 'ee111111-0000-4000-8000-000000000005', 'scorer') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot demote a Captain');
select throws_ok($$ select public.remove_member('t-meta', 'ee111111-0000-4000-8000-000000000005') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot remove a Captain');
reset role;
select set_config('request.jwt.claims', '{"sub":"ee111111-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.change_role('t-meta', 'ee111111-0000-4000-8000-000000000005', 'scorer') ->> 'ok', 'true', 'Q-17 the accountable Owner can demote a Captain');
select is(public.change_role('t-meta', 'ee111111-0000-4000-8000-000000000005', 'owner') ->> 'ok', 'true', 'Q-17 the accountable Owner can promote to Captain');
select is(public.remove_member('t-meta', 'ee111111-0000-4000-8000-000000000005') ->> 'ok', 'true', 'Q-17 the accountable Owner can remove a non-owner Captain');
select is(public.delete_team('t-meta') ->> 'ok', 'true', 'Q-17 the accountable Owner can delete the team');

reset role;
select * from finish();
rollback;
