-- ScoreKeeper v0.9.3 database tests · 07 courtesy runners (SK-11): append_game_events accepts the new play type and nothing else changed.
-- Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(8);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('cccccccc-0000-4000-8000-000000000071', 'cr.owner@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('cccccccc-0000-4000-8000-000000000072', 'cr.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('cccccccc-0000-4000-8000-000000000073', 'cr.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into public.teams (id, name, created_by) values ('cr-team', 'Courtesy', 'cccccccc-0000-4000-8000-000000000071');
insert into public.team_members (team_id, user_id, role) values
  ('cr-team', 'cccccccc-0000-4000-8000-000000000071', 'owner'), ('cr-team', 'cccccccc-0000-4000-8000-000000000072', 'scorer'), ('cr-team', 'cccccccc-0000-4000-8000-000000000073', 'viewer');

reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000072","role":"authenticated"}', true);
set local role authenticated;
select public.create_game('cr-team', '{"schema":4,"engine":"diamond-v4","id":"cr-g1","teamName":"Courtesy","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"},{"id":"p3","name":"Cy","number":"3"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"Courtesy league","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-cr');

select is(public.append_game_events('cr-g1', 0, (select head_hash from public.games where id = 'cr-g1'), 1, 'dev-cr', '[{"id":"cr-e1","at":"2026-06-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"cr-e1:b","to":1,"rbi":false}],"scoringOrder":[]}},{"id":"cr-e2","at":"2026-06-01T18:02:00.000Z","action":{"type":"courtesyRunner","runnerId":"cr-e1:b","playerId":"p3"}}]'::jsonb) ->> 'version', '2',
  'a courtesy-runner play is accepted after the play that put the runner on base');
select is((select action from public.game_events where game_id = 'cr-g1' and seq = 2), '{"type":"courtesyRunner","runnerId":"cr-e1:b","playerId":"p3"}'::jsonb,
  'it is stored exactly as sent, in its place in the play log');
select is(public.append_game_events('cr-g1', 0, (select config_hash from public.games where id = 'cr-g1'), 1, 'dev-cr', '[{"id":"cr-e1","at":"2026-06-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"cr-e1:b","to":1,"rbi":false}],"scoringOrder":[]}},{"id":"cr-e2","at":"2026-06-01T18:02:00.000Z","action":{"type":"courtesyRunner","runnerId":"cr-e1:b","playerId":"p3"}}]'::jsonb) ->> 'skipped', '2',
  'resending it after a lost response is skipped, not stored twice');
select throws_ok($$ select public.append_game_events('cr-g1', 2, (select head_hash from public.games where id = 'cr-g1'), 1, 'dev-cr', '[{"id":"cr-e3","at":"2026-06-01T18:03:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"cr-c1","action":{"type":"courtesyRunner","runnerId":"cr-e1:b","playerId":"p2"}}]}}]'::jsonb) $$, '22023', null,
  'groups still hold plays and coed choices only: a courtesy runner cannot be grouped');
select throws_ok($$ select public.append_game_events('cr-g1', 2, (select head_hash from public.games where id = 'cr-g1'), 1, 'dev-cr', '[{"id":"cr-e3","at":"2026-06-01T18:03:00.000Z","action":{"type":"courtesyWalker","runnerId":"cr-e1:b","playerId":"p2"}}]'::jsonb) $$, '22023', null,
  'unknown play types are still refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000073","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.append_game_events('cr-g1', 2, (select head_hash from public.games where id = 'cr-g1'), 1, 'dev-cr', '[{"id":"cr-e3","at":"2026-06-01T18:03:00.000Z","action":{"type":"courtesyRunner","runnerId":"cr-e1:b","playerId":"p2"}}]'::jsonb) $$, '42501', 'FORBIDDEN',
  'a viewer cannot record a courtesy runner');
reset role;
select is((select version from public.games where id = 'cr-g1'), 2, 'the refused attempts changed nothing');
select ok((select prosecdef from pg_proc where oid = 'public.append_game_events(text,integer,text,integer,text,jsonb,jsonb)'::regprocedure),
  'the replaced function is still SECURITY DEFINER (its grants are checked by 01_privileges)');

select * from finish();
rollback;
