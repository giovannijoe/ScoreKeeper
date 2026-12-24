-- Diamond Ledger: what the cloud knows about one game. For the Supabase SQL Editor (development project).
--
-- How to use:
--   1. Supabase dashboard > your project > SQL Editor > New query. Paste this whole file.
--   2. Put the game id between the quotes on the line marked <<< below. The phone's "Copy report"
--      (Account & sync > Sync details) shows it as "Game id: ...". The first few characters are enough.
--      Leave the quotes empty to list the 10 most recently changed games with their ids.
--   3. Press Run. Read the table top to bottom.
--
-- Read only: this is a single SELECT. It cannot change any game, play, team or account.
-- It shows no player names and no plays: only the game's summary, which device sent which plays,
-- scoring hand-offs and take-overs, and app errors. Device and account ids are shortened to 8 characters,
-- the same as in the phone's report, so you can match them.
with params as (
  select ''::text as game_id   -- <<< put the game id (or its first characters) between the quotes
),
matches as (
  select g.* from public.games g, params p
   where p.game_id <> '' and (g.id = p.game_id or starts_with(g.id, p.game_id))
),
pick as (
  select * from matches order by (id = (select game_id from params)) desc, updated_at desc limit 1
),
runs as (
  select e.seq, e.device_id, e.created_by, e.received_at,
         e.seq - row_number() over (partition by e.device_id, e.created_by order by e.seq) as run
    from public.game_events e join pick on e.game_id = pick.id
),
report (step, ord, happened_at, section, detail) as (
  -- No game chosen: the most recently changed games, newest first.
  select 1, row_number() over (order by g.updated_at desc)::float8, g.updated_at, 'Recent game',
         format('%s %s %s · %s · %s plays in the cloud · scorer: %s · game id: %s',
                t.name, case when g.side = 'home' then 'vs' else '@' end, coalesce(g.opponent, '?'), coalesce(g.game_date, '?'),
                g.version, coalesce('device ' || left(g.scorer_device_id, 8), 'nobody'), g.id)
    from public.games g join public.teams t on t.id = g.team_id
   where (select game_id from params) = ''
     and g.id in (select id from public.games order by updated_at desc limit 10)
  union all
  -- A game id was given but nothing matches.
  select 0, 0, null, 'Not found', format('No game id starts with "%s". Clear the quotes and run again to list recent games.', p.game_id)
    from params p where p.game_id <> '' and not exists (select 1 from matches)
  union all
  select 0, 1, null, 'Note', format('%s games start with "%s"; showing the newest. Paste more of the id to choose another.', (select count(*) from matches), p.game_id)
    from params p where (select count(*) from matches) > 1
  union all
  -- The game as the cloud holds it.
  select 2, 1, null, 'Game', format('%s %s %s · %s · game id: %s', t.name, case when g.side = 'home' then 'vs' else '@' end, coalesce(g.opponent, '?'), coalesce(g.game_date, '?'), g.id)
    from pick g join public.teams t on t.id = g.team_id
  union all
  select 2, 2, null, 'Status', format('%s · us %s, them %s%s', case when g.status = 'complete' then 'Final' else 'In progress' end,
                coalesce(g.us::text, '?'), coalesce(g.them::text, '?'), coalesce(' · ' || g.result, ''))
    from pick g
  union all
  select 2, 3, null, 'Plays in the cloud', format('%s%s', g.version,
                case when g.version = (select count(*) from public.game_events e where e.game_id = g.id) then ''
                     else format(' (but %s stored: tell Kiro)', (select count(*) from public.game_events e where e.game_id = g.id)) end)
    from pick g
  union all
  select 2, 4, null, 'Scorer now', case when g.scorer_device_id is null then 'Nobody (handed off). A Scorer can choose Score this game here.'
                else format('device %s, account %s (scoring turn %s)', left(g.scorer_device_id, 8), left(g.scorer_user_id::text, 8), g.authority_epoch) end
    from pick g
  union all
  select 2, 5, g.created_at, 'Created', format('by account %s', left(g.created_by::text, 8)) from pick g
  union all
  select 2, 6, g.updated_at, 'Last change', 'last play, score or scorer change' from pick g
  union all
  select 2, 7, g.reopened_at, 'Reopened', format('by account %s', coalesce(left(g.reopened_by::text, 8), '?')) from pick g where g.reopened_at is not null
  union all
  select 2, 8, g.discarded_at, 'Discarded', format('by account %s', coalesce(left(g.discarded_by::text, 8), '?')) from pick g where g.discarded_at is not null
  union all
  -- Which device sent which plays (consecutive plays from the same device and account are one line).
  select 3, min(seq), min(received_at), 'Plays sent',
         format('%s from device %s, account %s; last one received %s',
                case when min(seq) = max(seq) then format('play %s', min(seq)) else format('plays %s to %s (%s)', min(seq), max(seq), count(*)) end,
                left(device_id, 8), left(created_by::text, 8), to_char(max(received_at), 'HH24:MI:SS'))
    from runs group by device_id, created_by, run
  union all
  -- Scoring hand-offs, take-overs, reopenings and discards, in order.
  select 4, extract(epoch from a.at), a.at, 'Scoring change',
         format('%s by account %s%s',
                case a.action
                  when 'scoring.claim' then 'Scoring claimed (Score this game here)'
                  when 'scoring.release' then 'Scoring handed off'
                  when 'scoring.take_over' then format('Scoring taken over from device %s, account %s, at %s plays',
                                                       coalesce(left(a.details->>'from_device', 8), 'none'), coalesce(left(a.details->>'from_user', 8), 'none'), coalesce(a.details->>'version', '?'))
                  when 'game.reopen' then 'Final game reopened'
                  when 'game.discard' then 'Game discarded'
                  when 'game.undiscard' then 'Game restored after discard'
                  when 'schedule.start' then 'Game started from the scheduled game'
                  else a.action end,
                left(a.actor::text, 8), case when a.details ? 'epoch' then format(' (scoring turn %s)', a.details->>'epoch') else '' end)
    from public.audit_log a, pick g
   where a.target = g.id or (a.action = 'schedule.start' and a.details->>'game_id' = g.id)
  union all
  select 5, 1, null, 'Scheduled game', format('plan %s · %s', s.plan_id, s.status)
    from public.scheduled_games s join pick g on s.started_game_id = g.id
  union all
  -- App errors from the people who scored it, from 12 hours before the game was created to 12 hours after its last change.
  select 6, extract(epoch from r.at), r.at, 'App error', format('account %s · %s · %s', left(r.user_id::text, 8), r.app_version, r.message)
    from public.client_error_reports r, pick g
   where r.user_id in (select created_by from public.game_events e where e.game_id = g.id union select g.created_by)
     and r.at between g.created_at - interval '12 hours' and g.updated_at + interval '12 hours'
)
select section, to_char(happened_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS') as "time (UTC)", detail
  from report
 order by step, ord;
