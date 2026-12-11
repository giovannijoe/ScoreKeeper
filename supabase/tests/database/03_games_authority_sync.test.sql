-- ScoreKeeper v0.9.0 database tests · 03 games: version checks, idempotency, hash chain, scoring authority
-- Generated layout, hand-reviewed. Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(83);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('aaaaaaaa-0000-4000-8000-000000000011', 'g.owner.a@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('aaaaaaaa-0000-4000-8000-000000000012', 'g.scorer.a@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('aaaaaaaa-0000-4000-8000-000000000013', 'g.scorer2.a@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('aaaaaaaa-0000-4000-8000-000000000014', 'g.viewer.a@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('bbbbbbbb-0000-4000-8000-000000000011', 'g.owner.b@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('bbbbbbbb-0000-4000-8000-000000000012', 'g.scorer.b@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);

insert into public.teams (id, name, created_by) values ('team-a', 'Alpha', 'aaaaaaaa-0000-4000-8000-000000000011'), ('team-b', 'Bravo', 'bbbbbbbb-0000-4000-8000-000000000011');
insert into public.team_members (team_id, user_id, role) values
  ('team-a', 'aaaaaaaa-0000-4000-8000-000000000011', 'owner'), ('team-a', 'aaaaaaaa-0000-4000-8000-000000000012', 'scorer'), ('team-a', 'aaaaaaaa-0000-4000-8000-000000000013', 'scorer'), ('team-a', 'aaaaaaaa-0000-4000-8000-000000000014', 'viewer'),
  ('team-b', 'bbbbbbbb-0000-4000-8000-000000000011', 'owner'), ('team-b', 'bbbbbbbb-0000-4000-8000-000000000012', 'scorer');

-- ===== Canonical JSON and hashes: the contract the client must reproduce (fixed test vectors) =====
select is(private.canonical_json('{"b":[1,{"z":true,"a":null}],"a":"x\"y é"}'::jsonb), '{"a":"x\"y é","b":[1,{"a":null,"z":true}]}',
  'canonical JSON sorts keys, keeps array order, no whitespace, same escapes as JSON.stringify');
select is(private.canonical_json('{"a":1,"9":2,"10":3,"B":[true,false,null]}'::jsonb), '{"10":3,"9":2,"B":[true,false,null],"a":1}',
  'keys sort by code point (integer-like keys too, unlike a plain JS object), uppercase before lowercase');

-- ===== Creating games =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_game('team-a', '{"schema":4,"engine":"diamond-v4","id":"g1","teamName":"Alpha","opponent":"Zed''s \"Best\" — Été","date":"2026-05-01","side":"home","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7,"coed":false},"policy":{"rbi":"explicit"},"league":{"name":"Thursday","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-sa-1') ->> 'created', 'true', 'a scorer creates a game; the creating device holds its authority');
select is((select config_hash from public.games where id = 'g1'), 'ef83a8b331a7c99900c2875dcaadc69c96e8c149af3e2234bacace14b1f2bce9', 'config hash = SHA-256 of the canonical config (test vector)');
select is((select head_hash from public.games where id = 'g1'), 'ef83a8b331a7c99900c2875dcaadc69c96e8c149af3e2234bacace14b1f2bce9', 'a new game''s head hash is its config hash (version 0)');
select is(public.create_game('team-a', '{"schema":4,"engine":"diamond-v4","id":"g1","teamName":"Alpha","opponent":"Zed''s \"Best\" — Été","date":"2026-05-01","side":"home","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7,"coed":false},"policy":{"rbi":"explicit"},"league":{"name":"Thursday","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-sa-1') ->> 'created', 'false', 'create_game is idempotent for the same id, config and team');
select is(public.create_game('team-a', '{"schema":4,"engine":"diamond-v4","id":"g1","teamName":"Alpha","opponent":"Someone else","date":"2026-05-01","side":"home","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7,"coed":false},"policy":{"rbi":"explicit"},"league":{"name":"Thursday","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-sa-1') ->> 'code', 'ID_TAKEN', 'the same id with a different config is refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.create_game('team-b', '{"schema":4,"engine":"diamond-v4","id":"g1","teamName":"Alpha","opponent":"Zed''s \"Best\" — Été","date":"2026-05-01","side":"home","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7,"coed":false},"policy":{"rbi":"explicit"},"league":{"name":"Thursday","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-sb') ->> 'code', 'ID_TAKEN', 'another team cannot reuse or hijack a game id');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000014","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.create_game('team-a', '{"schema":4,"engine":"diamond-v4","id":"g2","teamName":"Alpha","opponent":"Zed''s \"Best\" — Été","date":"2026-05-01","side":"home","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7,"coed":false},"policy":{"rbi":"explicit"},"league":{"name":"Thursday","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-va') $$, '42501', 'FORBIDDEN', 'a viewer cannot create games');
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.create_game('team-a', '{"schema":4,"engine":"diamond-v4","id":"g2","teamName":"Alpha","opponent":"Zed''s \"Best\" — Été","date":"2026-05-01","side":"home","roster":[{"id":"p1","name":"Ann","number":"7"},{"id":"p2","name":"Bob","number":"12"}],"lineup":[{"slotId":"s1","playerId":"p1"},{"slotId":"s2","playerId":"p2"}],"rules":{"innings":7,"coed":false},"policy":{"rbi":"explicit"},"league":{"name":"Thursday","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-sb') $$, '42501', 'FORBIDDEN', 'a scorer of team B cannot create games for team A');

-- ===== Appending: version-checked, hash-chained, idempotent =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.append_game_events('g1', 0, 'ef83a8b331a7c99900c2875dcaadc69c96e8c149af3e2234bacace14b1f2bce9', 1, 'dev-sa-1', '[{"id":"e1","at":"2026-05-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re1","to":1,"rbi":false}],"scoringOrder":[]}},{"id":"e2","at":"2026-05-01T18:02:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p2","movements":[{"runnerId":"re2","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb, '{"status":"active","us":1,"them":0}'::jsonb) ->> 'version', '2', 'the scoring device appends two plays');
select is((select head_hash from public.games where id = 'g1'), 'a2b9f30f9ecb90a94cd6df3dd5efd7691945f9a5bb07d8909274df86dfdf36ac', 'the head hash chains the plays (test vector)');
select is((select array_agg(chain_hash order by seq) from public.game_events where game_id = 'g1'), array['c32c0b740c7a00754556fe18f1de6a7f674cdc535f6dba19c171b73ecfc113ce', 'a2b9f30f9ecb90a94cd6df3dd5efd7691945f9a5bb07d8909274df86dfdf36ac'], 'every stored play carries its chain hash');
select is(public.append_game_events('g1', 0, 'ef83a8b331a7c99900c2875dcaadc69c96e8c149af3e2234bacace14b1f2bce9', 1, 'dev-sa-1', '[{"id":"e1","at":"2026-05-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re1","to":1,"rbi":false}],"scoringOrder":[]}},{"id":"e2","at":"2026-05-01T18:02:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p2","movements":[{"runnerId":"re2","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb) ->> 'skipped', '2', 'resending the same batch (lost response) is skipped, not duplicated');
select is((select count(*)::int from public.game_events where game_id = 'g1'), 2, 'still exactly two plays after the retry');
select is(public.append_game_events('g1', 0, 'ef83a8b331a7c99900c2875dcaadc69c96e8c149af3e2234bacace14b1f2bce9', 1, 'dev-sa-1', '[{"id":"e1","at":"2026-05-01T18:01:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re1","to":1,"rbi":false}],"scoringOrder":[]}},{"id":"e2","at":"2026-05-01T18:02:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p2","movements":[{"runnerId":"re2","to":1,"rbi":false}],"scoringOrder":[]}},{"id":"e3","at":"2026-05-01T18:03:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re3","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb) ->> 'appended', '1', 'a retry that also carries a new play appends only the new play');
select is((select version from public.games where id = 'g1'), 3, 'version = number of plays');
select is(public.append_game_events('g1', 1, 'c32c0b740c7a00754556fe18f1de6a7f674cdc535f6dba19c171b73ecfc113ce', 1, 'dev-sa-1', '[{"id":"e3","at":"2026-05-01T18:03:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re3","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb) ->> 'code', 'VERSION_CONFLICT', 'a different play at a taken position is a version conflict');
select is(public.append_game_events('g1', 1, 'c32c0b740c7a00754556fe18f1de6a7f674cdc535f6dba19c171b73ecfc113ce', 1, 'dev-sa-1', '[{"id":"e2","at":"2026-05-01T18:02:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p2","movements":[{"runnerId":"re2","to":1,"rbi":false}],"scoringOrder":[],"note":"edited"}}]'::jsonb) ->> 'code', 'EVENT_ID_REUSED', 'the same event id with different content is refused');
select is(public.append_game_events('g1', 3, '0000000000000000000000000000000000000000000000000000000000000000', 1, 'dev-sa-1', '[{"id":"e4","at":"2026-05-01T18:04:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"c1","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[],"scoringOrder":[]}},{"id":"c2","action":{"type":"coedChoice","choice":"bat"}}]}}]'::jsonb) ->> 'code', 'DIVERGED', 'a wrong base hash (local log changed underneath) is detected');
select is(public.append_game_events('g1', 9, '720fd864857b2c3fa1e351e58d3b7a432ac1d1bb8ecf6870be9f9ff8ed3471cd', 1, 'dev-sa-1', '[{"id":"e4","at":"2026-05-01T18:04:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"c1","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[],"scoringOrder":[]}},{"id":"c2","action":{"type":"coedChoice","choice":"bat"}}]}}]'::jsonb) ->> 'code', 'VERSION_CONFLICT', 'a device claiming more plays than the cloud has gets a conflict with the cloud version');
select is((public.append_game_events('g1', 9, '720fd864857b2c3fa1e351e58d3b7a432ac1d1bb8ecf6870be9f9ff8ed3471cd', 1, 'dev-sa-1', '[{"id":"e4","at":"2026-05-01T18:04:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"c1","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[],"scoringOrder":[]}},{"id":"c2","action":{"type":"coedChoice","choice":"bat"}}]}}]'::jsonb) ->> 'version')::int, 3, 'conflicts return the cloud version so the device can resolve');
select is(public.append_game_events('g1', 3, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e1","at":"2026-05-01T18:09:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re1","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb) ->> 'code', 'DUPLICATE', 'an event id already used in the game is refused');
select is(public.append_game_events('g1', 3, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e4","at":"2026-05-01T18:04:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"c1","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[],"scoringOrder":[]}},{"id":"c1","action":{"type":"coedChoice","choice":"bat"}}]}}]'::jsonb) ->> 'code', 'DUPLICATE', 'duplicate group child ids are refused');
select is(public.append_game_events('g1', 3, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e4","at":"2026-05-01T18:04:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"e2","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[],"scoringOrder":[]}}]}}]'::jsonb) ->> 'code', 'DUPLICATE', 'a group child cannot reuse an existing id');
select is(public.append_game_events('g1', 3, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e4","at":"2026-05-01T18:04:00.000Z","action":{"type":"group","label":"Two","children":[{"id":"c1","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[],"scoringOrder":[]}},{"id":"c2","action":{"type":"coedChoice","choice":"bat"}}]}}]'::jsonb) ->> 'version', '4', 'a valid atomic group is appended');
select throws_ok($$ select public.append_game_events('g1', 4, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e5","at":"2026-05-01T18:05:00.000Z","action":{"type":"undo","targetId":"e1"}}]'::jsonb) $$, '22023', null, 'undo may only target the latest active unit (engine rule)');
select is(public.append_game_events('g1', 4, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e5","at":"2026-05-01T18:05:00.000Z","action":{"type":"undo","targetId":"e4"}},{"id":"e6","at":"2026-05-01T18:06:00.000Z","action":{"type":"undo","targetId":"e3"}}]'::jsonb) ->> 'version', '6', 'undo of the latest unit, then of the one before, is accepted');
select is(public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e4","at":"2026-05-01T18:07:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re4","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb) ->> 'code', 'DUPLICATE', 'ids of undone plays are never reused');
select is(public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"c2","at":"2026-05-01T18:07:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"rc2","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb) ->> 'code', 'DUPLICATE', 'ids of group children are never reused');
select throws_ok($$ select public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"teleport"}}]'::jsonb) $$, '22023', null, 'unknown action types are refused');
select throws_ok($$ select public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"now","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) $$, '22023', null, 'an invalid timestamp is refused');
select throws_ok($$ select public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1',
  jsonb_build_array(jsonb_build_object('id', 'big', 'at', '2026-05-01T18:07:00.000Z', 'action', jsonb_build_object('type', 'play', 'note', repeat('x', 17000))))) $$,
  '22023', null, 'an event over 16 KB is refused');
select throws_ok($$ select public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1',
  (select jsonb_agg(jsonb_build_object('id', 'b' || g, 'at', '2026-05-01T18:07:00.000Z', 'action', jsonb_build_object('type', 'opponentOut'))) from generate_series(1, 201) g)) $$,
  '22023', null, 'a batch over 200 events is refused');
select throws_ok($$ select public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}},{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"teleport"}}]'::jsonb) $$, '22023', null, 'one bad event rejects the whole batch');
select throws_ok($$ select public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb, '{"status":"active","us":"5","them":0}'::jsonb) $$, '22023', null, 'a malformed score summary is refused');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select is(public.add_profile_version('team-a', '{"profileId":"lg1","version":1,"name":"League"}'::jsonb) ->> 'created', 'true', 'the team has a league profile (added by its owner)');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.game_events where game_id = 'g1'), 6, 'a rejected batch writes nothing (all or nothing)');

-- ===== One official scorer per game =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-2', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) ->> 'code', 'AUTHORITY', 'the same scorer on another device cannot append without taking over');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select is(public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) ->> 'code', 'AUTHORITY', 'not even the owner can append to a game held by someone else');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000013","role":"authenticated"}', true);
set local role authenticated;
select is(public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) ->> 'code', 'AUTHORITY', 'another scorer cannot append, even with the holder''s device id');
select is(public.claim_scoring('g1', 'dev-x', 1) ->> 'code', 'AUTHORITY_HELD', 'a held game cannot be claimed');
select throws_ok($$ select public.take_over_scoring('g1', 'dev-x', 1) $$, '42501', 'FORBIDDEN', 'a scorer cannot take over another scorer''s game');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000014","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) $$, '42501', 'FORBIDDEN', 'a viewer can never append');
select throws_ok($$ select public.take_over_scoring('g1', 'dev-va', 1) $$, '42501', 'FORBIDDEN', 'a viewer cannot take over scoring');
select is((select count(*)::int from public.game_events where game_id = 'g1'), 6, 'a viewer can read the play log');
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.append_game_events('g1', 6, '720fd864857b2c3fa1e351e58d3b7a432ac1d1bb8ecf6870be9f9ff8ed3471cd', 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) $$, '42501', 'FORBIDDEN', 'a member of another team cannot append');
select is((select count(*)::int from public.games where id = 'g1'), 0, 'team A''s game is invisible to team B');
select is((select count(*)::int from public.game_events where game_id = 'g1'), 0, 'team A''s play log is invisible to team B');
reset role;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.take_over_scoring('g1', 'dev-ob', 1) $$, '42501', 'FORBIDDEN', 'another team''s owner cannot take over');
select throws_ok($$ select public.discard_game('g1', 6) $$, '42501', 'FORBIDDEN', 'another team''s owner cannot discard');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is(public.take_over_scoring('g1', 'dev-sa-2', 1) ->> 'authority_epoch', '2', 'the same scorer takes over from another device (epoch + 1)');
select is(public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 1, 'dev-sa-1', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}}]'::jsonb) ->> 'code', 'AUTHORITY', 'the old device is locked out after a take-over');
select is(public.append_game_events('g1', 6, (select head_hash from public.games where id = 'g1'), 2, 'dev-sa-2', '[{"id":"e7","at":"2026-05-01T18:07:00.000Z","action":{"type":"endHalf","reason":"three-outs"}},{"id":"e8","at":"2026-05-01T18:08:00.000Z","action":{"type":"opponentRun","amount":2}}]'::jsonb) ->> 'version', '8', 'the new device continues the game');
select is(public.release_scoring('g1', 'dev-sa-2', 2, 7) ->> 'code', 'VERSION_CONFLICT', 'a device cannot release while the cloud lacks plays it has');
select is(public.release_scoring('g1', 'dev-sa-2', 2, 8) ->> 'ok', 'true', 'the holder hands off scoring when everything is in the cloud');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000013","role":"authenticated"}', true);
set local role authenticated;
select is(public.claim_scoring('g1', 'dev-x', 1) ->> 'code', 'AUTHORITY_CHANGED', 'a claim with an old epoch is refused');
select is(public.claim_scoring('g1', 'dev-x', 2) ->> 'authority_epoch', '3', 'another scorer claims the released game (epoch + 1)');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select is(public.take_over_scoring('g1', 'dev-oa', 2) ->> 'code', 'AUTHORITY_CHANGED', 'two take-overs cannot race: the epoch must match');
select is(public.take_over_scoring('g1', 'dev-oa', null) ->> 'code', 'AUTHORITY_CHANGED', 'a take-over without an epoch is refused');
select is(public.take_over_scoring('g1', 'dev-oa', 3) ->> 'authority_epoch', '4', 'the owner can take over any game');
select is(public.append_game_events('g1', 8, (select head_hash from public.games where id = 'g1'), 4, 'dev-oa', '[{"id":"e9","at":"2026-05-01T18:09:00.000Z","action":{"type":"opponentOut"}},{"id":"e10","at":"2026-05-01T18:10:00.000Z","action":{"type":"endGame","reason":"regulation","treatment":"actual"}}]'::jsonb, '{"status":"complete","us":1,"them":2,"result":"L"}'::jsonb) ->> 'version', '10', 'the owner finishes the game');
select is((select array[status, us::text, them::text, result] from public.games where id = 'g1'), array['complete', '1', '2', 'L'], 'the display summary is stored');
select is((select count(*)::int from public.audit_log where target = 'g1' and action in ('scoring.take_over', 'scoring.claim', 'scoring.release')), 4, 'every authority change is audited');

-- ===== Discard and undiscard =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000013","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.discard_game('g1', 10) $$, '42501', 'FORBIDDEN', 'a scorer who does not hold the game cannot discard it');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select is(public.discard_game('g1', 9) ->> 'code', 'VERSION_CONFLICT', 'discard is version-checked');
select is(public.discard_game('g1', 10) ->> 'discarded', 'true', 'the owner discards the game for the team (soft)');
select is(public.append_game_events('g1', 10, (select head_hash from public.games where id = 'g1'), 4, 'dev-oa', '[{"id":"e11","at":"2026-05-01T18:11:00.000Z","action":{"type":"play","outcome":"1B","batterId":"p1","movements":[{"runnerId":"re11","to":1,"rbi":false}],"scoringOrder":[]}}]'::jsonb) ->> 'code', 'DISCARDED', 'a discarded game accepts no plays');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.games where id = 'g1' and discarded_at is not null), 1, 'members still see a discarded game (so it can be restored)');
select throws_ok($$ select public.undiscard_game('g1') $$, '42501', 'FORBIDDEN', 'only an owner can restore a discarded game');
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000011","role":"authenticated"}', true);
set local role authenticated;
select is(public.undiscard_game('g1') ->> 'discarded', 'false', 'the owner restores it');

-- ===== Immutability, even for the database owner =====
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ update public.games set config = '{}'::jsonb where id = 'g1' $$, '55000', null, 'a game''s config can never change');
select throws_ok($$ update public.games set team_id = 'team-b' where id = 'g1' $$, '55000', null, 'a game can never move to another team');
select throws_ok($$ update public.game_events set action = '{}'::jsonb where game_id = 'g1' $$, '55000', null, 'plays can never be edited');
select throws_ok($$ delete from public.game_events where game_id = 'g1' $$, '55000', null, 'plays can never be deleted');
select throws_ok($$ delete from public.game_event_ids where game_id = 'g1' $$, '55000', null, 'used ids can never be released');
select throws_ok($$ delete from public.league_profiles where team_id = 'team-a' $$, '55000', null, 'league profile versions can never be deleted');
select lives_ok($$ delete from public.teams where id = 'team-a' $$, 'an administrator can still purge a whole team (cascade through games and plays)');
select is((select count(*)::int from public.game_events where team_id = 'team-a'), 0, 'the purge removed the team''s plays');
select is((select count(*)::int from public.league_profiles where team_id = 'team-a'), 0, 'the purge removed the team''s league profiles');

-- ===== Error reports (basic monitoring) =====
reset role;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000012","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from (select public.report_client_error('0.9.0', 'sync', 'boom ' || g) from generate_series(1, 20) g) x), 20, 'a signed-in user can report errors');
select is(public.report_client_error('0.9.0', 'sync', 'one too many') ->> 'code', 'RATE_LIMITED', 'error reports are rate-limited (20 an hour)');
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.report_client_error('0.9.0', 'x', 'y') $$, '42501', null, 'signed-out users cannot write error reports');

reset role;
select * from finish();
rollback;
