-- Read-only troubleshooting queries for scripts/ops/game-diag.sh. Variables: game (id or prefix, may be empty) and recent (count).
-- Everything runs in one READ ONLY transaction that is rolled back: the database refuses any write. No player names or plays are
-- printed: only game metadata, who wrote which play ranges (device and account ids shortened to 8 characters) and scorer changes.
\set ON_ERROR_STOP on
\pset pager off
\pset footer off
begin transaction read only;
\echo '== Most recently changed games'
select g.id, t.name as team, g.game_date as date, g.opponent, g.status, g.version as plays, g.authority_epoch as epoch,
       left(g.scorer_device_id, 8) as scorer_device, left(g.scorer_user_id::text, 8) as scorer_account,
       to_char(g.updated_at, 'YYYY-MM-DD HH24:MI:SS TZ') as updated, (g.discarded_at is not null) as discarded
  from public.games g join public.teams t on t.id = g.team_id
 order by g.updated_at desc limit :recent;
select (:'game' <> '') as want_game \gset
\if :want_game
select count(*) > 0 as found, count(*) as matches from public.games where id = :'game' or starts_with(id, :'game') \gset
\if :found
select id as gid from public.games where id = :'game' or starts_with(id, :'game')
 order by (id = :'game') desc, updated_at desc limit 1 \gset
\echo
\echo '== Game' :'gid' '(' :matches 'id matches; the newest is shown)'
select g.id, t.name as team, t.id as team_id, g.game_date as date, g.side, g.opponent, g.status, g.us, g.them, g.result,
       g.version as plays, (select count(*) from public.game_events e where e.game_id = g.id) as plays_stored,
       g.authority_epoch as epoch, left(g.scorer_device_id, 8) as scorer_device, left(g.scorer_user_id::text, 8) as scorer_account,
       left(g.created_by::text, 8) as created_by, g.created_at, g.updated_at, g.reopened_at, g.discarded_at
  from public.games g join public.teams t on t.id = g.team_id where g.id = :'gid' \gx
\echo '== Who wrote the plays (consecutive runs by device and account)'
with e as (
  select seq, device_id, created_by, received_at,
         seq - row_number() over (partition by device_id, created_by order by seq) as run
    from public.game_events where game_id = :'gid')
select min(seq) as first_play, max(seq) as last_play, count(*) as plays, left(device_id, 8) as device, left(created_by::text, 8) as account,
       to_char(min(received_at), 'HH24:MI:SS') as first_received, to_char(max(received_at), 'HH24:MI:SS TZ') as last_received
  from e group by device_id, created_by, run order by first_play;
\echo '== Scorer changes, discards and reopenings (audit log)'
select to_char(a.at, 'YYYY-MM-DD HH24:MI:SS TZ') as at, a.action, left(a.actor::text, 8) as actor,
       a.details->>'epoch' as epoch, left(a.details->>'from_device', 8) as from_device, left(a.details->>'from_user', 8) as from_account,
       a.details->>'version' as plays_then
  from public.audit_log a
 where a.target = :'gid' or (a.action = 'schedule.start' and a.details->>'game_id' = :'gid')
 order by a.at, a.id;
\echo '== Scheduled plan that started it'
select plan_id, status, started_game_id from public.scheduled_games where started_game_id = :'gid';
\echo '== App error reports from the game''s accounts in the 24 hours around it (newest 15)'
select to_char(r.at, 'YYYY-MM-DD HH24:MI:SS TZ') as at, left(r.user_id::text, 8) as account, r.app_version, r.kind, r.message
  from public.client_error_reports r
 where r.user_id in (select created_by from public.game_events where game_id = :'gid' union select created_by from public.games where id = :'gid')
   and r.at between (select created_at - interval '12 hours' from public.games where id = :'gid')
                and (select updated_at + interval '12 hours' from public.games where id = :'gid')
 order by r.at desc limit 15;
\else
\echo
\echo '== No game id or prefix matches' :'game'
\endif
\endif
rollback;
