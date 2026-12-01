-- v0.9.0 Milestone 5: the monthly checks in one query, for the project owner only (docs/cloud/runbook.md, M1).
-- Run it in the Supabase dashboard's SQL editor:   select * from private.ops_usage();
-- No client role can call it: it is in the private schema and EXECUTE is revoked from every API role.
create function private.ops_usage()
returns table (item text, value text)
language sql stable set search_path = '' as $$
  select 'database size', pg_catalog.pg_size_pretty(pg_catalog.pg_database_size(pg_catalog.current_database()))
  union all
  select 'database size, % of the Free plan''s 500 MB',
         round(100.0 * pg_catalog.pg_database_size(pg_catalog.current_database()) / (500.0 * 1024 * 1024), 1)::text
  union all select 'users', count(*)::text from auth.users
  union all select 'users signed in during the last 30 days', count(*)::text from auth.users u where u.last_sign_in_at > now() - interval '30 days'
  union all select 'teams', count(*)::text from public.teams
  union all select 'memberships', count(*)::text from public.team_members
  union all select 'pending invitations', count(*)::text from public.team_invitations i
             where i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  union all select 'games', count(*)::text from public.games
  union all select 'games in progress', count(*)::text from public.games g where g.status = 'active' and g.discarded_at is null
  union all select 'plays', count(*)::text from public.game_events
  union all select 'error reports, last 7 days', count(*)::text from public.client_error_reports r where r.at > now() - interval '7 days'
  union all select 'last error report', coalesce(max(r.at)::text, 'none') from public.client_error_reports r
  union all select 'last play received', coalesce(max(e.received_at)::text, 'none') from public.game_events e
$$;
revoke all on function private.ops_usage() from public, anon, authenticated, service_role;
