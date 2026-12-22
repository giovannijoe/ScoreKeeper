begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(3);

insert into public.teams (id, name, created_by)
values ('mapping-test', 'Mapping test', '00000000-0000-4000-8000-000000000001');
insert into public.team_players (team_id, player_id, name) values ('mapping-test', 'a', 'A');
select is((select imported_player_ids from public.team_players where team_id = 'mapping-test'),
  '{}'::text[], 'roster players start with no imported IDs');
update public.team_players set imported_player_ids = array['gc-import-a'] where team_id = 'mapping-test';
select is((select imported_player_ids from public.team_players where team_id = 'mapping-test'),
  array['gc-import-a'], 'an operator can confirm a historical identity');
select ok(not has_column_privilege('authenticated', 'public.team_players', 'imported_player_ids', 'UPDATE'),
  'app clients cannot write identity mappings directly');

select * from finish();
rollback;
