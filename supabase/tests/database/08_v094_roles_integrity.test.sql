-- ScoreKeeper v0.9.4 database tests · 08 Co-Captain role, team-wide discard rule, final-game lock (B-102, B-101, B-106).
-- Every role (Captain = owner, Co-Captain, Scorer, Viewer) against every write the migration changed, plus another team's Captain.
-- Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(80);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('94000000-0000-4000-8000-000000000001', 'v94.captain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('94000000-0000-4000-8000-000000000002', 'v94.cocaptain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('94000000-0000-4000-8000-000000000003', 'v94.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('94000000-0000-4000-8000-000000000004', 'v94.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('94000000-0000-4000-8000-000000000005', 'v94.other.captain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{"can_create_teams": true}'::jsonb, '{}'::jsonb),
  ('94000000-0000-4000-8000-000000000006', 'v94.scorer2@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('94000000-0000-4000-8000-000000000007', 'v94.nonowner.captain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into public.teams (id, name, created_by) values ('t94', 'Nine Four', '94000000-0000-4000-8000-000000000001'), ('t94x', 'Other', '94000000-0000-4000-8000-000000000005');
insert into public.team_members (team_id, user_id, role) values
  ('t94', '94000000-0000-4000-8000-000000000001', 'owner'), ('t94', '94000000-0000-4000-8000-000000000002', 'co_captain'), ('t94', '94000000-0000-4000-8000-000000000003', 'scorer'), ('t94', '94000000-0000-4000-8000-000000000004', 'viewer'), ('t94', '94000000-0000-4000-8000-000000000006', 'scorer'),
  ('t94', '94000000-0000-4000-8000-000000000007', 'owner'),
  ('t94x', '94000000-0000-4000-8000-000000000005', 'owner');

-- v0.9.6: migrate the legacy app_metadata grants to League Admin rows and set t94/t94x owned_by
-- before any assertion. The non-owner Captain fixture deliberately has no legacy grant.
do $$ begin perform private.v096_backfill(); end $$;

-- ===== Ranks, role values and the Captain-account wrapper =====
select is(array[private.role_rank('viewer'), private.role_rank('scorer'), private.role_rank('co_captain'), private.role_rank('owner'), private.role_rank('admin')], array[1, 2, 3, 4, 0], 'ranks: viewer 1, scorer 2, co_captain 3, owner (Captain) 4; anything else 0');
select is((select role from public.team_members where team_id = 't94' and user_id = '94000000-0000-4000-8000-000000000002'), 'co_captain', 'a membership can hold the co_captain role');
select throws_ok($$ insert into public.team_members (team_id, user_id, role) values ('t94x', '94000000-0000-4000-8000-000000000004', 'captain') $$, '23514', null, 'any other role value is still refused');
select throws_ok($$ insert into public.team_invitations (team_id, email, role, code_hash, expires_at, created_by) values ('t94', 'x@test.local', 'admin', repeat('a', 64), now() + interval '1 day', '94000000-0000-4000-8000-000000000001') $$, '23514', null, 'an invitation role is still checked');
select is(array[private.is_captain_account('94000000-0000-4000-8000-000000000001'), private.is_captain_account('94000000-0000-4000-8000-000000000002')], array[true, false], 'is_captain_account gives the same answer as is_team_admin');
select is(array[private.is_captain_account('94000000-0000-4000-8000-000000000005'), private.is_captain_account('94000000-0000-4000-8000-000000000003')], array[private.is_team_admin('94000000-0000-4000-8000-000000000005'), private.is_team_admin('94000000-0000-4000-8000-000000000003')], 'and it is only a wrapper for it');
select ok(not has_function_privilege('authenticated', 'private.is_captain_account(uuid)', 'EXECUTE'), 'signed-in users cannot call the wrapper directly');

-- ===== Roster, lineup and team writes: Co-Captain or Captain only =====
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_players('t94', '[{"player_id":"p1","name":"Ann","number":"7","category":"F","active":true,"expected_row_version":0}]'::jsonb) ->> 'ok', 'true', 'a Co-Captain saves roster players');
select is(public.update_team('t94', 1, 'Nine Four', '["p1"]'::jsonb, '{"lineup":["p1"],"bench":[]}'::jsonb) ->> 'row_version', '2', 'a Co-Captain updates the team and its default lineup');
select is(public.save_preset('t94', 'pre1', 0, 'Lefties', '["p1"]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', 'a Co-Captain saves a lineup preset');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.save_preset('t94', 'pre1', 1, 'Lefties', '["p1"]'::jsonb, '[]'::jsonb) ->> 'ok', 'true', 'the Captain still saves presets');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_players('t94', '[{"player_id":"p2","name":"Bob","number":"12","active":true,"expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', 'a Scorer cannot edit the roster');
select throws_ok($$ select public.update_team('t94', 2, 'Renamed', '["p1"]'::jsonb, null) $$, '42501', 'FORBIDDEN', 'a Scorer cannot edit the team or its default lineup');
select throws_ok($$ select public.save_preset('t94', 'pre2', 0, 'Mine', '["p1"]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', 'a Scorer cannot save a lineup preset');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_players('t94', '[{"player_id":"p2","name":"Bob","number":"12","active":true,"expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', 'a Viewer cannot edit the roster');
select throws_ok($$ select public.update_team('t94', 2, 'Renamed', '["p1"]'::jsonb, null) $$, '42501', 'FORBIDDEN', 'a Viewer cannot edit the team or its default lineup');
select throws_ok($$ select public.save_preset('t94', 'pre2', 0, 'Mine', '["p1"]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', 'a Viewer cannot save a lineup preset');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.save_players('t94', '[{"player_id":"p2","name":"Bob","number":"12","active":true,"expected_row_version":0}]'::jsonb) $$, '42501', 'FORBIDDEN', 'another teams Captain cannot edit the roster');
select throws_ok($$ select public.update_team('t94', 2, 'Renamed', '["p1"]'::jsonb, null) $$, '42501', 'FORBIDDEN', 'another teams Captain cannot edit the team or its default lineup');
select throws_ok($$ select public.save_preset('t94', 'pre2', 0, 'Mine', '["p1"]'::jsonb, '[]'::jsonb) $$, '42501', 'FORBIDDEN', 'another teams Captain cannot save a lineup preset');
reset role;
select is((select array[name, coalesce(team_type, '-')] from public.teams where id = 't94'), array['Nine Four', '-'], 'the refused team edits changed nothing');
select is((select count(*)::int from public.team_players where team_id = 't94'), 1, 'the refused roster edits added nobody');

-- ===== Captain only, unchanged: invitations, roles, members, team deletion, custom profiles =====
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.create_invitation('t94', 'new@test.local', 'viewer') $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot invite');
select throws_ok($$ select public.change_role('t94', '94000000-0000-4000-8000-000000000003', 'viewer') $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot change roles');
select throws_ok($$ select public.remove_member('t94', '94000000-0000-4000-8000-000000000004') $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot remove members');
select throws_ok($$ select public.delete_team('t94') $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot delete the team');
select throws_ok($$ select public.add_profile_version('t94', '{"profileId":"custom-94","version":1,"name":"Mine"}'::jsonb) $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot add a custom league profile');
select ok(not exists (select 1 from jsonb_array_elements(public.list_team_members('t94')) m where m ->> 'email' is not null), 'a Co-Captain does not see member emails (Captain only)');
select is((select count(*)::int from public.team_invitations), 0, 'a Co-Captain cannot list invitations');
select is((select count(*)::int from public.audit_log), 0, 'a Co-Captain cannot read the audit log');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_invitation('t94', 'new.cocaptain@test.local', 'co_captain') ->> 'ok', 'true', 'the Captain invites a Co-Captain');
select is(public.change_role('t94', '94000000-0000-4000-8000-000000000006', 'co_captain') ->> 'ok', 'true', 'the Captain makes a Scorer a Co-Captain');
select is(public.change_role('t94', '94000000-0000-4000-8000-000000000006', 'scorer') ->> 'ok', 'true', 'and back');
select throws_ok($$ select public.change_role('t94', '94000000-0000-4000-8000-000000000006', 'captain') $$, '22023', null, 'an unknown role is refused');
select is((select count(*)::int from jsonb_array_elements(public.list_team_members('t94')) m where m ->> 'role' = 'co_captain' and m ->> 'email' is not null), 1, 'the Captain sees the Co-Captain, with the email');

-- ===== Team-wide discard: Captain, Co-Captain, or the scorer who holds the game. Undiscard: Captain only =====
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_game('t94', '{"schema":4,"engine":"diamond-v4","id":"g94a","teamName":"Nine Four","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-s') ->> 'created', 'true', 'a Scorer still creates games (and holds them)');
select is(public.create_game('t94', '{"schema":4,"engine":"diamond-v4","id":"g94a","teamName":"Nine Four","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-s') ->> 'status', 'active', 'every game function now also reports the status');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_game('t94', '{"schema":4,"engine":"diamond-v4","id":"g94b","teamName":"Nine Four","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-s2') ->> 'created', 'true', 'a second Scorer creates another game');
select throws_ok($$ select public.discard_game('g94a', 0) $$, '42501', 'FORBIDDEN', 'a Scorer who does not hold the game cannot discard it');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.discard_game('g94a', 0) $$, '42501', 'FORBIDDEN', 'a Viewer cannot discard');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.discard_game('g94a', 0) $$, '42501', 'FORBIDDEN', 'another teams Captain cannot discard');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.discard_game('g94a', 0) ->> 'discarded', 'true', 'a Co-Captain discards a game for the team without holding it');
select throws_ok($$ select public.undiscard_game('g94a') $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot restore a discarded game');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.undiscard_game('g94a') ->> 'discarded', 'false', 'the Captain restores it');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.discard_game('g94b', 0) ->> 'discarded', 'true', 'the Scorer who holds a game can still discard it');
reset role;
select is((select count(*)::int from public.audit_log where target in ('g94a', 'g94b') and action in ('game.discard', 'game.undiscard')), 3, 'every discard and restore is audited');

-- ===== Final games: no silent reopening, no claim or take-over; reopening is logged =====
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.append_game_events('g94a', 0, (select head_hash from public.games where id = 'g94a'), 1, 'dev-s', '[{"id":"f1","at":"2026-06-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"r1","to":1,"rbi":false}],"scoringOrder":[]}},{"id":"f2","at":"2026-06-01T18:02:00.000Z","action":{"type":"endGame","reason":"regulation","treatment":"actual"}}]'::jsonb, '{"status":"complete","us":1,"them":0,"result":"W"}'::jsonb) ->> 'version', '2', 'the holder finishes the game');
select is(public.append_game_events('g94a', 2, (select head_hash from public.games where id = 'g94a'), 1, 'dev-s', '[{"id":"f3","at":"2026-06-01T18:03:00.000Z","action":{"type":"statResolve"}}]'::jsonb, '{"status":"complete","us":1,"them":0,"result":"W"}'::jsonb) ->> 'version', '3', 'the holder may still append a correction that keeps it Final');
select is(public.append_game_events('g94a', 3, (select head_hash from public.games where id = 'g94a'), 1, 'dev-s', '[{"id":"f4","at":"2026-06-01T18:04:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"r1","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb, '{"status":"active","us":2,"them":0}'::jsonb) ->> 'code', 'GAME_COMPLETE', 'an append cannot turn a Final game back to active');
select is(public.append_game_events('g94a', 3, (select head_hash from public.games where id = 'g94a'), 1, 'dev-s', '[{"id":"f4","at":"2026-06-01T18:04:00.000Z","action":{"type":"statResolve"}}]'::jsonb) ->> 'version', '4', 'an append without a summary keeps the game Final');
reset role;
select is((select array[status, version::text, us::text] from public.games where id = 'g94a'), array['complete', '4', '1'], 'the game is still Final with the last accepted summary');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select is(public.release_scoring('g94a', 'dev-s', 1, 4) ->> 'ok', 'true', 'the holder releases the Final game');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.claim_scoring('g94a', 'dev-s2', 1) ->> 'code', 'GAME_COMPLETE', 'nobody can claim a Final game');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.take_over_scoring('g94a', 'dev-c', 1) ->> 'code', 'GAME_COMPLETE', 'not even the Captain can take over a Final game');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.reopen_game('g94a', 4) $$, '42501', 'FORBIDDEN', 'the Scorer who finished it cannot reopen a Final game');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.reopen_game('g94a', 4) $$, '42501', 'FORBIDDEN', 'a Viewer cannot reopen a Final game');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.reopen_game('g94a', 4) $$, '42501', 'FORBIDDEN', 'another teams Captain cannot reopen a Final game');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.reopen_game('g94a', 3) ->> 'code', 'VERSION_CONFLICT', 'reopening is version-checked against the cloud log');
select is(public.reopen_game('g94a', 4) ->> 'reopened', 'true', 'a Co-Captain reopens the Final game');
select is(public.reopen_game('g94a', 4) ->> 'reopened', 'false', 'reopening an active game changes nothing');
select is(public.reopen_game('g94b', 0) ->> 'code', 'DISCARDED', 'a discarded game is not reopened');
reset role;
select is((select array[status, (reopened_by = '94000000-0000-4000-8000-000000000002')::text, (reopened_at is not null)::text] from public.games where id = 'g94a'), array['active', 'true', 'true'], 'the game records who reopened it and when');
select is((select count(*)::int from public.audit_log where target = 'g94a' and action = 'game.reopen' and actor = '94000000-0000-4000-8000-000000000002'), 1, 'and the audit log has exactly one reopening');
select is((select count(*)::int from public.game_events where game_id = 'g94a'), 4, 'reopening adds and changes no play');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
set local role authenticated;
select is(public.claim_scoring('g94a', 'dev-s2', 1) ->> 'status', 'active', 'once reopened, a Scorer claims it as usual');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.reopen_game('no-such-game', 0) $$, '42501', 'FORBIDDEN', 'an unknown game id gives nothing away');

-- ===== Review additions: take-over, invitation revoke and the last Captain =====
reset role;
select set_config('t.inv94', (select id::text from public.team_invitations where email = 'new.cocaptain@test.local'), true);
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.take_over_scoring('g94a', 'dev-k', 2) $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot take over another person''s game (Captain or the same person only)');
select throws_ok($$ select public.revoke_invitation(current_setting('t.inv94')::uuid) $$, '42501', 'FORBIDDEN', 'a Co-Captain cannot revoke an invitation');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
-- v0.9.5's last-Captain rule raised 55000 (LAST_OWNER). Since v0.9.6 the accountable Owner's
-- membership is protected first: the guard raises 42501 OWNER_MEMBERSHIP (Requirement 5.3, Q-17).
select throws_ok($$ select public.change_role('t94', '94000000-0000-4000-8000-000000000001', 'co_captain') $$, '42501', 'OWNER_MEMBERSHIP', 'the last Captain cannot step down to Co-Captain');

-- ===== Q-17: a non-owner Captain cannot delete the team or manage Captains =====
-- Q-17 / Requirements 9.3/9.4: ...007 holds the Captain team role in t94 but is neither the
-- creator/owned_by nor a League Admin. Only the accountable Owner keeps delete and Captain management.
reset role;
select is(private.is_league_admin('94000000-0000-4000-8000-000000000007'), false, 'Q-17 a non-owner Captain is not automatically a League Admin');
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.delete_team('t94') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot delete the team');
select throws_ok($$ select public.create_invitation('t94', 'v94.q17.owner@test.local', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot invite a Captain');
select throws_ok($$ select public.change_role('t94', '94000000-0000-4000-8000-000000000006', 'owner') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot promote to Captain');
select throws_ok($$ select public.change_role('t94', '94000000-0000-4000-8000-000000000007', 'scorer') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot demote a Captain');
select throws_ok($$ select public.remove_member('t94', '94000000-0000-4000-8000-000000000001') $$, '42501', 'FORBIDDEN', 'Q-17 a non-owner Captain cannot remove a Captain');
reset role;
select set_config('request.jwt.claims', '{"sub":"94000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_invitation('t94', 'v94.q17.owner@test.local', 'owner') ->> 'ok', 'true', 'Q-17 the accountable Owner can invite a Captain');
select is(public.change_role('t94', '94000000-0000-4000-8000-000000000006', 'owner') ->> 'ok', 'true', 'Q-17 the accountable Owner can promote to Captain');
select is(public.change_role('t94', '94000000-0000-4000-8000-000000000006', 'scorer') ->> 'ok', 'true', 'Q-17 the accountable Owner can demote a Captain');
select is(public.remove_member('t94', '94000000-0000-4000-8000-000000000007') ->> 'ok', 'true', 'Q-17 the accountable Owner can remove a non-owner Captain');
select is(public.delete_team('t94') ->> 'ok', 'true', 'Q-17 the accountable Owner can delete the team');

reset role;
select * from finish();
rollback;
