-- ScoreKeeper v0.9.0 database tests · 01 privileges, RLS coverage and function hardening
-- Generated layout, hand-reviewed. Runs inside one transaction and rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(20);

-- Inventory: exactly the planned tables, every one with Row Level Security on.
select is((select array_agg(n.nspname || '.' || c.relname order by n.nspname || '.' || c.relname collate "C")
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p')), array['private.rate_events', 'private.signup_allowlist', 'public.audit_log', 'public.captain_account_requests', 'public.client_error_reports', 'public.client_mutations', 'public.game_event_ids', 'public.game_events', 'public.games', 'public.league_admins', 'public.league_profiles', 'public.lineup_presets', 'public.rule_template_publishers', 'public.rule_templates', 'public.scheduled_games', 'public.team_invitations', 'public.team_members', 'public.team_players', 'public.teams']::text[], 'public and private hold exactly the planned tables');
select is((select array_agg(n.nspname || '.' || c.relname order by n.nspname || '.' || c.relname collate "C")
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and not c.relrowsecurity), null::text[], 'every table has Row Level Security enabled');
select is((select count(*)::int from pg_policies where schemaname in ('public', 'private') and cmd <> 'SELECT'), 0,
  'no INSERT, UPDATE or DELETE policy exists: clients can only read');
select is((select count(*)::int from pg_policies where schemaname in ('public', 'private') and not ('authenticated' = any (roles))), 0,
  'every SELECT policy includes signed-in users');

-- Table privileges.
select is((select array_agg(n.nspname || '.' || c.relname order by n.nspname || '.' || c.relname collate "C")
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and has_table_privilege('authenticated', c.oid, 'SELECT')), array['public.audit_log', 'public.captain_account_requests', 'public.game_events', 'public.games', 'public.league_admins', 'public.league_profiles', 'public.lineup_presets', 'public.rule_templates', 'public.scheduled_games', 'public.team_members', 'public.team_players', 'public.teams']::text[],
  'signed-in users may SELECT exactly the team tables (filtered by RLS)');
select is((select array_agg(n.nspname || '.' || c.relname order by n.nspname || '.' || c.relname collate "C")
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and has_table_privilege('authenticated', c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')), null::text[],
  'signed-in users cannot write any table directly');
select is((select array_agg(n.nspname || '.' || c.relname order by n.nspname || '.' || c.relname collate "C")
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))), array['public.rule_templates']::text[],
  'signed-out users can only read the public rule catalog');
select is((select array_agg(n.nspname || '.' || c.relname order by n.nspname || '.' || c.relname collate "C")
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and (has_table_privilege('service_role', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') or has_any_column_privilege('service_role', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))), null::text[],
  'service_role has no privilege on any table (no component uses a secret key)');
select ok(has_column_privilege('authenticated', 'public.team_invitations', 'email', 'SELECT'), 'owners can list invitation emails (RLS limits rows to owners)');
select ok(not has_column_privilege('authenticated', 'public.team_invitations', 'code_hash', 'SELECT'), 'nobody can read invitation code hashes');
select is((select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname in ('public', 'private') and c.relkind = 'S'
             and (has_sequence_privilege('authenticated', c.oid, 'USAGE, SELECT, UPDATE') or has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE'))), 0,
  'no client role can use any sequence');

-- Function privileges and hardening.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'EXECUTE')), 0,
  'signed-out users (anon, and so PUBLIC) can execute no function in public or private');
select is((select array_agg(n.nspname || '.' || p.proname order by n.nspname || '.' || p.proname collate "C")
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and has_function_privilege('authenticated', p.oid, 'EXECUTE')), array['private.has_team_role', 'private.role_rank', 'public.accept_invitation', 'public.account_status', 'public.add_profile_version', 'public.admin_decide_captain_account_request', 'public.admin_decide_league_admin_request', 'public.admin_list_captain_account_requests', 'public.admin_list_league_admin_requests', 'public.admin_list_league_admins', 'public.admin_list_team_ownership', 'public.admin_reassign_team_owner', 'public.admin_set_captain_account', 'public.admin_set_league_admin', 'public.admin_set_team_quota', 'public.append_game_events', 'public.can_create_teams', 'public.captain_account_request_status', 'public.change_role', 'public.claim_scoring', 'public.create_game', 'public.create_invitation', 'public.create_team', 'public.delete_team', 'public.discard_game', 'public.invitation_preview', 'public.leave_team', 'public.list_team_members', 'public.manage_started_scheduled_game', 'public.publish_rule_template', 'public.release_scoring', 'public.remove_member', 'public.reopen_game', 'public.report_client_error', 'public.request_captain_account', 'public.request_league_admin', 'public.revoke_invitation', 'public.rule_template_access', 'public.save_players', 'public.save_preset', 'public.save_scheduled_game', 'public.set_rule_template_publisher', 'public.start_scheduled_game', 'public.take_over_scoring', 'public.transfer_team_ownership', 'public.undiscard_game', 'public.update_team', 'public.update_team_with_roe']::text[],
  'signed-in users can execute exactly the API functions and the RLS helper');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and has_function_privilege('service_role', p.oid, 'EXECUTE')), 0,
  'service_role can execute no function in public or private');
select is((select array_agg(p.proname::text order by p.proname collate "C") from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and not p.prosecdef), null::text[],
  'every public function is SECURITY DEFINER (it checks the caller itself)');
select is((select array_agg(n.nspname || '.' || p.proname order by n.nspname || '.' || p.proname collate "C")
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname in ('public', 'private') and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))), null::text[],
  'every function pins an empty search_path');
select ok(has_function_privilege('supabase_auth_admin', 'private.hook_before_user_created(jsonb)', 'EXECUTE'),
  'Supabase Auth can call the sign-up hook');
select ok(not has_function_privilege('authenticated', 'private.hook_before_user_created(jsonb)', 'EXECUTE'),
  'signed-in users cannot call the sign-up hook');
select ok(not has_schema_privilege('anon', 'private', 'USAGE'), 'signed-out users cannot use the private schema');

-- Integrity triggers are present.
select is((select array_agg(t.tgname::text order by t.tgname collate "C") from pg_trigger t join pg_class c on c.oid = t.tgrelid
           join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and not t.tgisinternal),
  array['game_event_ids_append_only', 'game_events_append_only', 'games_guard_immutable', 'guard_owner_membership', 'league_profiles_insert_only', 'rule_templates_insert_only', 'team_members_keep_one_owner']::text[],
  'append-only, immutable-config and last-owner triggers are installed');

reset role;
select * from finish();
rollback;
