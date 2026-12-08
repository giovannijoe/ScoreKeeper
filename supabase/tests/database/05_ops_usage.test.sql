-- v0.9.0 Milestone 5: the owner's usage report exists, works, and no client role can call it.
begin;
select plan(5);

select ok(exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'ops_usage'),
  'private.ops_usage() exists');
select ok(not has_function_privilege('anon', 'private.ops_usage()', 'EXECUTE'), 'signed-out users cannot run the usage report');
select ok(not has_function_privilege('authenticated', 'private.ops_usage()', 'EXECUTE'), 'signed-in users cannot run the usage report');
select ok(not has_function_privilege('service_role', 'private.ops_usage()', 'EXECUTE'), 'service_role cannot run the usage report');
select is((select count(*)::int from private.ops_usage()), 13, 'the usage report lists its 13 items (run in the SQL editor)');

select * from finish();
rollback;
