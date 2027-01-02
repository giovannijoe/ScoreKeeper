-- v1.3.4 (#125, D-110, Requirement 36): the audited Co-Captain+ action for a started scheduled-game row.
--
-- public.manage_started_scheduled_game removes or repoints a started scheduled game. It never updates games or game_events.
-- remove soft-deletes only the scheduled_games row (the game and its plays stay). repoint moves its started_game_id to another
-- game of the same team that is not discarded and is not the started game of another live scheduled row.
-- Both operations require the expected row version and a retry-safe mutation ID, and write private.audit old/new game IDs.
-- Additive: one new function and its grants. No existing row, table, trigger or function is changed.
--
-- Rollback: drop public.manage_started_scheduled_game(text, text, bigint, text, text, uuid) and restore the privilege
-- expectation in 01_privileges.test.sql. No existing row needs rollback.

create function public.manage_started_scheduled_game(
  p_team_id text,
  p_plan_id text,
  p_expected_row_version bigint,
  p_operation text,
  p_new_game_id text,
  p_mutation_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_prior jsonb;
  v_row public.scheduled_games%rowtype;
  v_target public.games%rowtype;
  v_old_game_id text;
  v_result jsonb;
begin
  perform private.require_role(p_team_id, 'co_captain');
  v_prior := private.mutation_result(v_uid, p_mutation_id, 'manage_started_scheduled_game');
  if v_prior is not null then return v_prior; end if;
  if p_plan_id is null or btrim(p_plan_id) = '' or char_length(p_plan_id) > 100 then perform private.invalid('plan id'); end if;
  if p_operation is null or p_operation not in ('remove', 'repoint') then perform private.invalid('operation'); end if;
  if p_operation = 'repoint'
     and (p_new_game_id is null or btrim(p_new_game_id) = '' or char_length(p_new_game_id) > 100) then
    perform private.invalid('new game id');
  end if;

  -- Existing schedule lock order: team, then scheduled row. Only a repoint then locks the target game.
  perform 1 from public.teams where id = p_team_id for update;
  select * into v_row from public.scheduled_games
   where team_id = p_team_id and plan_id = p_plan_id for update;
  if v_row.plan_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  if p_expected_row_version is distinct from v_row.row_version then
    return jsonb_build_object('ok', false, 'code', 'ROW_VERSION_CONFLICT', 'row_version', v_row.row_version);
  end if;
  if v_row.deleted_at is not null then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_REMOVED', 'row_version', v_row.row_version);
  end if;
  if v_row.status <> 'started' or v_row.started_game_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_STARTED', 'row_version', v_row.row_version);
  end if;
  v_old_game_id := v_row.started_game_id;

  if p_operation = 'remove' then
    update public.scheduled_games
       set deleted_at = now(), updated_by = v_uid, updated_at = now(), row_version = row_version + 1
     where team_id = p_team_id and plan_id = p_plan_id
     returning * into v_row;
    perform private.audit(p_team_id, 'schedule.remove_started', p_plan_id,
      jsonb_build_object('old_game_id', v_old_game_id, 'new_game_id', null));
  else
    if p_new_game_id = v_old_game_id then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TARGET', 'row_version', v_row.row_version);
    end if;
    select * into v_target from public.games where id = p_new_game_id for key share;
    if v_target.id is null or v_target.team_id <> p_team_id or v_target.discarded_at is not null then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TARGET', 'row_version', v_row.row_version);
    end if;
    -- "Live" means status started and not soft-deleted. A cancelled row's old game is a valid target.
    if exists (
      select 1 from public.scheduled_games
       where started_game_id = p_new_game_id and status = 'started' and deleted_at is null
         and (team_id <> p_team_id or plan_id <> p_plan_id)
    ) then
      return jsonb_build_object('ok', false, 'code', 'INVALID_TARGET', 'row_version', v_row.row_version);
    end if;
    update public.scheduled_games
       set started_game_id = p_new_game_id, updated_by = v_uid, updated_at = now(), row_version = row_version + 1
     where team_id = p_team_id and plan_id = p_plan_id
     returning * into v_row;
    perform private.audit(p_team_id, 'schedule.repoint_started', p_plan_id,
      jsonb_build_object('old_game_id', v_old_game_id, 'new_game_id', p_new_game_id));
  end if;

  v_result := jsonb_build_object(
    'ok', true, 'plan_id', p_plan_id, 'row_version', v_row.row_version, 'status', v_row.status,
    'started_game_id', v_row.started_game_id, 'deleted_at', v_row.deleted_at);
  return private.remember_mutation(v_uid, p_mutation_id, 'manage_started_scheduled_game', v_result);
end $$;

revoke all on function public.manage_started_scheduled_game(text, text, bigint, text, text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.manage_started_scheduled_game(text, text, bigint, text, text, uuid) to authenticated;