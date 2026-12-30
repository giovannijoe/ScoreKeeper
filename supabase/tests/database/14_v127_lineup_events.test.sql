-- ScoreKeeper v1.2.7 B-221 (#45, D-86): append_game_events accepts lineupMove and lineupAdd
-- and nothing else changed. The server checks the envelope only; the app's engine checks lineup legality.
-- Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(9);
insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('cccccccc-0000-4000-8000-000000000221', 'lu.owner@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('cccccccc-0000-4000-8000-000000000222', 'lu.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('cccccccc-0000-4000-8000-000000000223', 'lu.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into public.teams (id, name, created_by) values ('lu-team', 'Lineup', 'cccccccc-0000-4000-8000-000000000221');
insert into public.team_members (team_id, user_id, role) values
  ('lu-team', 'cccccccc-0000-4000-8000-000000000221', 'owner'), ('lu-team', 'cccccccc-0000-4000-8000-000000000222', 'scorer'), ('lu-team', 'cccccccc-0000-4000-8000-000000000223', 'viewer');
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000222","role":"authenticated"}', true);
set local role authenticated;
select public.create_game('lu-team', '{"schema":4,"engine":"diamond-v4","id":"lu-g1","teamName":"Lineup","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"},{"id":"p3","name":"Cy","number":"3"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"Lineup league","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-lu');
select is(public.append_game_events('lu-g1', 0, (select head_hash from public.games where id = 'lu-g1'), 1, 'dev-lu', '[{"id":"lu-e1","at":"2026-06-01T18:01:00.000Z","action":{"type":"lineupMove","slotId":"s1","position":2}},{"id":"lu-e2","at":"2026-06-01T18:02:00.000Z","action":{"type":"lineupAdd","slotId":"s3","playerId":"p3"}}]'::jsonb) ->> 'version', '2',
  'a lineup move and a late arrival are accepted');
select is((select action from public.game_events where game_id = 'lu-g1' and seq = 1), '{"type":"lineupMove","slotId":"s1","position":2}'::jsonb,
  'the move is stored exactly as sent, in its place in the play log');
select is((select action from public.game_events where game_id = 'lu-g1' and seq = 2), '{"type":"lineupAdd","slotId":"s3","playerId":"p3"}'::jsonb,
  'the late arrival is stored exactly as sent, in its place in the play log');
select is(public.append_game_events('lu-g1', 0, (select config_hash from public.games where id = 'lu-g1'), 1, 'dev-lu', '[{"id":"lu-e1","at":"2026-06-01T18:01:00.000Z","action":{"type":"lineupMove","slotId":"s1","position":2}},{"id":"lu-e2","at":"2026-06-01T18:02:00.000Z","action":{"type":"lineupAdd","slotId":"s3","playerId":"p3"}}]'::jsonb) ->> 'skipped', '2',
  'resending them after a lost response is skipped, not stored twice');
select throws_ok($$ select public.append_game_events('lu-g1', 2, (select head_hash from public.games where id = 'lu-g1'), 1, 'dev-lu', '[{"id":"lu-e3","at":"2026-06-01T18:03:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"lu-c1","action":{"type":"lineupMove","slotId":"s2","position":3}}]}}]'::jsonb) $$, '22023', null,
  'groups still hold plays and coed choices only: a lineup change cannot be grouped');
select throws_ok($$ select public.append_game_events('lu-g1', 2, (select head_hash from public.games where id = 'lu-g1'), 1, 'dev-lu', '[{"id":"lu-e3","at":"2026-06-01T18:03:00.000Z","action":{"type":"lineupSwap","slotId":"s2","position":1}}]'::jsonb) $$, '22023', null,
  'unknown play types are still refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000223","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.append_game_events('lu-g1', 2, (select head_hash from public.games where id = 'lu-g1'), 1, 'dev-lu', '[{"id":"lu-e3","at":"2026-06-01T18:03:00.000Z","action":{"type":"lineupMove","slotId":"s2","position":3}}]'::jsonb) $$, '42501', 'FORBIDDEN',
  'a viewer cannot change the lineup');
reset role;
select is((select version from public.games where id = 'lu-g1'), 2, 'the refused attempts changed nothing');
select ok((select prosecdef from pg_proc where oid = 'public.append_game_events(text,integer,text,integer,text,jsonb,jsonb)'::regprocedure),
  'the replaced function is still SECURITY DEFINER (its grants are checked by 01_privileges)');
select * from finish();
rollback;
