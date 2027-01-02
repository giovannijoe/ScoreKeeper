-- ScoreKeeper v1.3.4 database tests · 16 started scheduled games (#125, D-110, Requirement 36).
-- The audited Co-Captain+ remove/repoint RPC: role refusals, row version and mutation idempotency,
-- invalid targets, the audit rows, and games/events left untouched. One transaction, rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(36);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('12500000-0000-4000-8000-000000000001', 'v134s.owner@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('12500000-0000-4000-8000-000000000002', 'v134s.cocaptain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('12500000-0000-4000-8000-000000000003', 'v134s.scorer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('12500000-0000-4000-8000-000000000004', 'v134s.viewer@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb),
  ('12500000-0000-4000-8000-000000000005', 'v134s.other@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into public.teams (id, name, created_by) values
  ('t125', 'Started schedule', '12500000-0000-4000-8000-000000000001'),
  ('t125x', 'Other team', '12500000-0000-4000-8000-000000000005');
insert into public.team_members (team_id, user_id, role) values
  ('t125', '12500000-0000-4000-8000-000000000001', 'owner'),
  ('t125', '12500000-0000-4000-8000-000000000002', 'co_captain'),
  ('t125', '12500000-0000-4000-8000-000000000003', 'scorer'),
  ('t125', '12500000-0000-4000-8000-000000000004', 'viewer'),
  ('t125x', '12500000-0000-4000-8000-000000000005', 'owner');

-- Fixtures: two started rows, a live unstarted row, a cancelled row and five target games.
insert into public.games (id, team_id, schema_version, engine, config, config_hash, head_hash, game_date, opponent, side, created_by)
values
  ('g-remove', 't125', 4, 'diamond-v4', '{"id":"g-remove"}'::jsonb, repeat('a', 64), repeat('b', 64), '2026-06-01', 'Old', 'away', '12500000-0000-4000-8000-000000000001'),
  ('g-old', 't125', 4, 'diamond-v4', '{"id":"g-old"}'::jsonb, repeat('a', 64), repeat('b', 64), '2026-06-01', 'Old', 'away', '12500000-0000-4000-8000-000000000001'),
  ('g-target', 't125', 4, 'diamond-v4', '{"id":"g-target"}'::jsonb, repeat('a', 64), repeat('b', 64), '2026-06-01', 'Target', 'away', '12500000-0000-4000-8000-000000000001'),
  ('g-discarded', 't125', 4, 'diamond-v4', '{"id":"g-discarded"}'::jsonb, repeat('a', 64), repeat('b', 64), '2026-06-01', 'Discarded', 'away', '12500000-0000-4000-8000-000000000001'),
  ('g-linked', 't125', 4, 'diamond-v4', '{"id":"g-linked"}'::jsonb, repeat('a', 64), repeat('b', 64), '2026-06-01', 'Linked', 'away', '12500000-0000-4000-8000-000000000001'),
  ('g-cancelled', 't125', 4, 'diamond-v4', '{"id":"g-cancelled"}'::jsonb, repeat('a', 64), repeat('b', 64), '2026-06-01', 'Cancelled', 'away', '12500000-0000-4000-8000-000000000001'),
  ('g-foreign', 't125x', 4, 'diamond-v4', '{"id":"g-foreign"}'::jsonb, repeat('a', 64), repeat('b', 64), '2026-06-01', 'Foreign', 'away', '12500000-0000-4000-8000-000000000005');
update public.games set discarded_at = now(), discarded_by = '12500000-0000-4000-8000-000000000001' where id = 'g-discarded';
insert into public.game_events (game_id, seq, team_id, event_id, at, action, payload_hash, chain_hash, device_id, created_by)
values
  ('g-old', 1, 't125', 'e-old-1', '2026-06-01T18:00:00.000Z', '{"type":"timer"}'::jsonb, repeat('c', 64), repeat('d', 64), 'dev-old', '12500000-0000-4000-8000-000000000001'),
  ('g-target', 1, 't125', 'e-target-1', '2026-06-01T18:00:00.000Z', '{"type":"timer"}'::jsonb, repeat('e', 64), repeat('f', 64), 'dev-target', '12500000-0000-4000-8000-000000000001');
insert into public.scheduled_games (team_id, plan_id, opponent, game_date, side, profile_id, profile_version, created_by, status, started_game_id, row_version, deleted_at)
values
  ('t125', 'plan-remove', 'Old', '2026-06-01', 'away', 'seed-generic', 1, '12500000-0000-4000-8000-000000000001', 'started', 'g-remove', 2, null),
  ('t125', 'plan-repoint', 'Old', '2026-06-01', 'away', 'seed-generic', 1, '12500000-0000-4000-8000-000000000001', 'started', 'g-old', 2, null),
  ('t125', 'plan-other', 'Linked', '2026-06-01', 'away', 'seed-generic', 1, '12500000-0000-4000-8000-000000000001', 'started', 'g-linked', 2, null),
  ('t125', 'plan-open', 'Open', '2026-06-02', 'away', 'seed-generic', 1, '12500000-0000-4000-8000-000000000001', 'scheduled', null, 1, null),
  ('t125', 'plan-cancelled', 'Cancelled', '2026-06-01', 'away', 'seed-generic', 1, '12500000-0000-4000-8000-000000000001', 'started', 'g-cancelled', 2, now());

create temporary table before_games on commit drop as select * from public.games;
create temporary table before_events on commit drop as select * from public.game_events;

-- Role refusals come before any mutation or row check.
reset role;
select set_config('request.jwt.claims', '{"sub":"12500000-0000-4000-8000-000000000003","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.manage_started_scheduled_game('t125', 'plan-remove', 2, 'remove', null, null) $$,
                '42501', 'FORBIDDEN', '1 a Scorer cannot remove a started scheduled game');
reset role;
select set_config('request.jwt.claims', '{"sub":"12500000-0000-4000-8000-000000000004","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.manage_started_scheduled_game('t125', 'plan-remove', 2, 'remove', null, null) $$,
                '42501', 'FORBIDDEN', '2 a Viewer cannot remove a started scheduled game');
reset role;
select set_config('request.jwt.claims', '{"sub":"12500000-0000-4000-8000-000000000005","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.manage_started_scheduled_game('t125', 'plan-remove', 2, 'remove', null, null) $$,
                '42501', 'FORBIDDEN', '3 another team''s Captain cannot touch this team''s started scheduled game');

reset role;
select set_config('request.jwt.claims', '{"sub":"12500000-0000-4000-8000-000000000002","role":"authenticated"}', true);
set local role authenticated;
select is(public.manage_started_scheduled_game('t125', 'plan-remove', 1, 'remove', null, null) ->> 'code',
          'ROW_VERSION_CONFLICT', '4 a stale expected row version is refused');
select is(public.manage_started_scheduled_game('t125', 'plan-open', 1, 'remove', null, null) ->> 'code',
          'NOT_STARTED', '5 a live, unstarted row is not a started scheduled game');
select is(public.manage_started_scheduled_game('t125', 'plan-missing', 0, 'remove', null, null) ->> 'code',
          'NOT_FOUND', '6 an unknown plan is refused');
select throws_ok($$ select public.manage_started_scheduled_game('t125', 'plan-remove', 2, 'cancel', null, null) $$,
                '22023', null, '7 an unknown operation is INVALID');
select throws_ok($$ select public.manage_started_scheduled_game('t125', 'plan-repoint', 2, 'repoint', null, null) $$,
                '22023', null, '8 a repoint without a target is INVALID');

-- Remove: one soft delete, one audit row, and no game/event write.
select is(public.manage_started_scheduled_game('t125', 'plan-remove', 2, 'remove', null, '12500000-0000-4000-8000-0000000000a1'::uuid) ->> 'ok',
          'true', '9 a Co-Captain removes a started scheduled game');
select is((select row_version from public.scheduled_games where team_id = 't125' and plan_id = 'plan-remove'),
          3::bigint, '10 remove increments the row version once');
select is((select concat_ws('|', status, started_game_id, (deleted_at is not null)::text)
             from public.scheduled_games where team_id = 't125' and plan_id = 'plan-remove'),
          'started|g-remove|true', '11 only the started row is soft-deleted; its game link stays');
select is(
  public.manage_started_scheduled_game('t125', 'plan-remove', 2, 'remove', null, '12500000-0000-4000-8000-0000000000a1'::uuid),
  (select jsonb_build_object('ok', true, 'plan_id', 'plan-remove', 'row_version', 3, 'status', 'started',
                             'started_game_id', 'g-remove', 'deleted_at', deleted_at)
     from public.scheduled_games where team_id = 't125' and plan_id = 'plan-remove'),
  '12 a retry of the same mutation returns its original result');
select is((select count(*)::int from public.scheduled_games where team_id = 't125' and plan_id = 'plan-remove' and row_version = 3),
          1, '13 the retry made no second write');
reset role; -- audit_log is Captain-readable; the test reads it as the database owner.
select is((select count(*)::int from public.audit_log where team_id = 't125' and action = 'schedule.remove_started' and target = 'plan-remove'),
          1, '14 the retry wrote one audit row, not two');
select is((select concat_ws('|', actor, details ->> 'old_game_id', coalesce(details ->> 'new_game_id', '<null>')) from public.audit_log
            where team_id = 't125' and action = 'schedule.remove_started' and target = 'plan-remove'),
          '12500000-0000-4000-8000-000000000002|g-remove|<null>', '15 the audit row names the actor, old game and a null new game');
select is((select count(*)::int from (
            (select * from before_games except select * from public.games)
            union all
            (select * from public.games except select * from before_games)) diff),
          0, '16 no game row was inserted, changed or deleted');
select is((select count(*)::int from (
            (select * from before_events except select * from public.game_events)
            union all
            (select * from public.game_events except select * from before_events)) diff),
          0, '17 no game event was inserted, changed or deleted');
select is((select row_version from public.scheduled_games where team_id = 't125' and plan_id = 'plan-other'),
          2::bigint, '18 every other scheduled row is untouched');
set local role authenticated;
select is(public.manage_started_scheduled_game('t125', 'plan-remove', 3, 'remove', null, '12500000-0000-4000-8000-0000000000a2'::uuid) ->> 'code',
          'ALREADY_REMOVED', '19 a second, different mutation cannot remove the row again');

-- Repoint: the target must belong to this team, not be discarded, and not be another live plan's game.
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 1, 'repoint', 'g-target', null) ->> 'code',
          'ROW_VERSION_CONFLICT', '20 a stale repoint is refused before the target check');
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 2, 'repoint', 'g-old', null) ->> 'code',
          'INVALID_TARGET', '21 the current game is not a different target');
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 2, 'repoint', 'g-foreign', null) ->> 'code',
          'INVALID_TARGET', '22 another team''s game is not a target');
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 2, 'repoint', 'g-discarded', null) ->> 'code',
          'INVALID_TARGET', '23 a discarded game is not a target');
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 2, 'repoint', 'g-linked', null) ->> 'code',
          'INVALID_TARGET', '24 a game that started another live scheduled row is not a target');
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 2, 'repoint', 'g-no-such-game', null) ->> 'code',
          'INVALID_TARGET', '25 a missing game is not a target');
select is((select concat_ws('|', started_game_id, row_version) from public.scheduled_games where team_id = 't125' and plan_id = 'plan-repoint'),
          'g-old|2', '26 every refused target left the row unchanged');
select is(public.manage_started_scheduled_game('t125', 'plan-cancelled', 2, 'repoint', 'g-target', null) ->> 'code',
          'ALREADY_REMOVED', '27 a cancelled started row cannot be repointed');
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 2, 'repoint', 'g-cancelled', '12500000-0000-4000-8000-0000000000b1'::uuid) ->> 'ok',
          'true', '28 a cancelled row does not make its old game a live target');
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 3, 'repoint', 'g-target', '12500000-0000-4000-8000-0000000000b2'::uuid) ->> 'ok',
          'true', '29 a Co-Captain repoints to another same-team game');
select is((select concat_ws('|', started_game_id, row_version) from public.scheduled_games where team_id = 't125' and plan_id = 'plan-repoint'),
          'g-target|4', '30 repoint changes only the link and increments the row version');
reset role; -- the audit assertions read the Captain-only audit log as the database owner.
select is((select concat_ws('|', details ->> 'old_game_id', details ->> 'new_game_id') from public.audit_log
            where team_id = 't125' and action = 'schedule.repoint_started' and target = 'plan-repoint' order by id desc limit 1),
          'g-cancelled|g-target', '31 the audit row records the old and new game IDs');
select is((select count(*)::int from public.audit_log where team_id = 't125' and action = 'schedule.repoint_started' and target = 'plan-repoint'),
          2, '32 both repoints are audited');
select is((select count(*)::int from (
            (select * from before_games except select * from public.games)
            union all
            (select * from public.games except select * from before_games)) diff),
          0, '33 repoint left every game row untouched');
select is((select count(*)::int from (
            (select * from before_events except select * from public.game_events)
            union all
            (select * from public.game_events except select * from before_events)) diff),
          0, '34 repoint left every game event untouched');
set local role authenticated;
select is(public.manage_started_scheduled_game('t125', 'plan-repoint', 3, 'repoint', 'g-target', '12500000-0000-4000-8000-0000000000b2'::uuid) ->> 'row_version',
          '4', '35 a repoint retry returns the original result without another write');
select is((select concat_ws('|', started_game_id, row_version) from public.scheduled_games where team_id = 't125' and plan_id = 'plan-other'),
          'g-linked|2', '36 the other live scheduled row still points at its own game');

select * from finish();
rollback;