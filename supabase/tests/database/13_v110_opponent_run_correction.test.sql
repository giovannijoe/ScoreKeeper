-- ScoreKeeper v1.1 database tests · 13 opponent-run corrections (B-227, D-72): append_game_events accepts the new event type, also
-- on a Final game that stays Final, and nothing else changed. Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);
insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('cccccccc-0000-4000-8000-000000000131', 'oc.owner@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('cccccccc-0000-4000-8000-000000000132', 'oc.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('cccccccc-0000-4000-8000-000000000133', 'oc.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into public.teams (id, name, created_by) values ('oc-team', 'Correct', 'cccccccc-0000-4000-8000-000000000131');
insert into public.team_members (team_id, user_id, role) values
  ('oc-team', 'cccccccc-0000-4000-8000-000000000131', 'owner'), ('oc-team', 'cccccccc-0000-4000-8000-000000000132', 'scorer'), ('oc-team', 'cccccccc-0000-4000-8000-000000000133', 'viewer');
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000132","role":"authenticated"}', true);
set local role authenticated;
select public.create_game('oc-team', '{"schema":4,"engine":"diamond-v4","id":"oc-g1","teamName":"Correct","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"Correction league","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-oc');
select is(public.append_game_events('oc-g1', 0, (select head_hash from public.games where id = 'oc-g1'), 1, 'dev-oc', '[{"id":"oc-e1","at":"2026-06-01T18:01:00.000Z","action":{"type":"opponentRun","amount":1}},{"id":"oc-e2","at":"2026-06-01T18:02:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) ->> 'version', '2',
  'the scorer records an opponent half');
select is(public.append_game_events('oc-g1', 2, (select head_hash from public.games where id = 'oc-g1'), 1, 'dev-oc', '[{"id":"oc-e3","at":"2026-06-01T18:03:00.000Z","action":{"type":"opponentRunsCorrection","inning":1,"runs":1,"note":"umpire card"}}]'::jsonb) ->> 'version', '3',
  'an opponent-run correction is accepted');
select is((select action from public.game_events where game_id = 'oc-g1' and seq = 3), '{"type":"opponentRunsCorrection","inning":1,"runs":1,"note":"umpire card"}'::jsonb,
  'it is stored exactly as sent, after the entries it corrects');
select is((select count(*)::integer from public.game_events where game_id = 'oc-g1'), 3, 'the corrected entries are still stored');
select is(public.append_game_events('oc-g1', 3, (select head_hash from public.games where id = 'oc-g1'), 1, 'dev-oc', '[{"id":"oc-e4","at":"2026-06-01T18:04:00.000Z","action":{"type":"endGame","reason":"umpire","treatment":"actual","note":"rain"}}]'::jsonb, '{"status":"complete","us":0,"them":3,"result":"L"}'::jsonb) ->> 'status', 'complete',
  'the holder finishes the game');
select is(public.append_game_events('oc-g1', 4, (select head_hash from public.games where id = 'oc-g1'), 1, 'dev-oc', '[{"id":"oc-e5","at":"2026-06-01T18:05:00.000Z","action":{"type":"opponentRunsCorrection","inning":1,"runs":0,"note":"scorebook check"}}]'::jsonb, '{"status":"complete","us":0,"them":0,"result":"T"}'::jsonb) ->> 'status', 'complete',
  'the holder may correct the opponent runs of a Final game, which stays Final with the new result');
select throws_ok($$ select public.append_game_events('oc-g1', 5, (select head_hash from public.games where id = 'oc-g1'), 1, 'dev-oc', '[{"id":"oc-e6","at":"2026-06-01T18:06:00.000Z","action":{"type":"opponentRunsFix","inning":1,"runs":2,"note":"x"}}]'::jsonb) $$,
  '22023', null, 'unknown event types are still refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000133","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.append_game_events('oc-g1', 5, (select head_hash from public.games where id = 'oc-g1'), 1, 'dev-oc', '[{"id":"oc-e6","at":"2026-06-01T18:06:00.000Z","action":{"type":"opponentRunsCorrection","inning":1,"runs":2,"note":"x"}}]'::jsonb) $$,
  '42501', null, 'a viewer cannot correct opponent runs');
reset role;
select is((select array[status, version::text, them::text, result] from public.games where id = 'oc-g1'), array['complete', '5', '0', 'T'],
  'the refused attempts changed nothing');
select * from finish();
rollback;
