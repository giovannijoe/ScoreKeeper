-- ScoreKeeper v1.3.4 database tests · 15 schedule limit (#147, NEW-13, D-110, Requirement 35): the 200-per-team limit in
-- save_scheduled_game counts only live (status scheduled, not deleted) rows. Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(11);

insert into auth.users (id, email, email_confirmed_at, aud, role, created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
values
  ('dddddddd-0000-4000-8000-000000000147', 'sq.captain@test.local', now(), 'authenticated', 'authenticated', now(), now(), '{}'::jsonb, '{}'::jsonb);
insert into public.teams (id, name, created_by) values
  ('sq-old', 'Old games', 'dddddddd-0000-4000-8000-000000000147'),
  ('sq-live', 'Live games', 'dddddddd-0000-4000-8000-000000000147');
insert into public.team_members (team_id, user_id, role) values
  ('sq-old', 'dddddddd-0000-4000-8000-000000000147', 'owner'),
  ('sq-live', 'dddddddd-0000-4000-8000-000000000147', 'owner');

-- One real game for the Started rows to point at (the link is a foreign key, not unique).
select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-000000000147","role":"authenticated"}', true);
set local role authenticated;
select public.create_game('sq-old', '{"schema":4,"engine":"diamond-v4","id":"sq-g1","teamName":"Old games","opponent":"Owls","date":"2026-06-01","side":"away","roster":[{"id":"p1","name":"Ann","number":"7"}],"lineup":[{"slotId":"s1","playerId":"p1"}],"rules":{"innings":7},"policy":{"rbi":"explicit"},"league":{"name":"League","hash":"abc"},"stat":{"basis":"v4"}}'::jsonb, 'dev-sq');
reset role;

-- sq-old: 100 Started and 100 soft-deleted rows. sq-live: 199 live rows and one Started row.
insert into public.scheduled_games (team_id, plan_id, opponent, game_date, side, profile_id, profile_version, created_by, status, started_game_id, deleted_at)
select 'sq-old', 'old-' || g, 'Old', '2026-06-01', 'away', 'seed-generic', 1, 'dddddddd-0000-4000-8000-000000000147',
       case when g <= 100 then 'started' else 'scheduled' end,
       case when g <= 100 then 'sq-g1' end,
       case when g > 100 then now() end
from generate_series(1, 200) g;
insert into public.scheduled_games (team_id, plan_id, opponent, game_date, side, profile_id, profile_version, created_by, status, started_game_id)
select 'sq-live', 'live-' || g, 'Live', '2026-06-01', 'away', 'seed-generic', 1, 'dddddddd-0000-4000-8000-000000000147',
       case when g = 200 then 'started' else 'scheduled' end, case when g = 200 then 'sq-g1' end
from generate_series(1, 200) g;

select set_config('request.jwt.claims', '{"sub":"dddddddd-0000-4000-8000-000000000147","role":"authenticated"}', true);
set local role authenticated;

select is(public.save_scheduled_game('sq-old', 'new-1', 0, 'Hawks', '2026-06-02', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true',
  '1 200 Started or deleted rows still accept a new scheduled game');
select is((select count(*)::int from public.scheduled_games where team_id = 'sq-old'), 201, '2 the new row was stored beside the 200 old rows');

select is(public.save_scheduled_game('sq-live', 'live-new-1', 0, 'Hawks', '2026-06-02', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true',
  '3 199 live rows and one Started row accept the 200th live scheduled game');
select is(public.save_scheduled_game('sq-live', 'live-new-2', 0, 'Hawks', '2026-06-03', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'code', 'QUOTA',
  '4 200 live rows refuse a 201st with QUOTA');
select is(public.save_scheduled_game('sq-live', 'live-new-2', 0, 'Hawks', '2026-06-03', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'detail', 'At most 200 scheduled games per team',
  '5 the refusal keeps its detail text');
select is((select count(*)::int from public.scheduled_games where team_id = 'sq-live' and plan_id = 'live-new-2'), 0, '6 the refused game was not stored');

select is(public.save_scheduled_game('sq-live', 'live-1', 1, 'Edited', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'row_version', '2',
  '7 editing an existing scheduled game at 200 live rows is unaffected');
select is(public.save_scheduled_game('sq-live', 'live-2', 1, 'Old', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, true) ->> 'row_version', '2',
  '8 cancelling an existing scheduled game at 200 live rows is unaffected');
select is(public.save_scheduled_game('sq-live', 'live-new-2', 0, 'Hawks', '2026-06-03', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'ok', 'true',
  '9 the cancelled row frees a place for a new scheduled game');
select is(public.save_scheduled_game('sq-live', 'live-new-3', 0, 'Hawks', '2026-06-04', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'code', 'QUOTA',
  '10 the limit applies again at 200 live rows');
select is(public.save_scheduled_game('sq-live', 'live-200', 1, 'Started', '2026-06-01', '', 'away', 'seed-generic', 1, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb) ->> 'code', 'ALREADY_STARTED',
  '11 a Started game is still not editable as scheduled metadata');

select * from finish();
rollback;
