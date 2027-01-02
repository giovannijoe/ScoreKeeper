-- v1.3.4 (#147, NEW-13, D-110, Requirement 35): the 200-per-team schedule limit counts only live, unstarted scheduled games
-- (status = 'scheduled' and deleted_at is null). Started and soft-deleted rows stay stored but no longer use up the limit.
-- Same signature, body and grants as v0.9.5 (create or replace keeps them); only the count changed. No data changes.

-- Captain or Co-Captain creates, edits or cancels a prepared game. p_expected_row_version 0 creates.
create or replace function public.save_scheduled_game(
  p_team_id text, p_plan_id text, p_expected_row_version bigint,
  p_opponent text, p_game_date text, p_game_time text, p_side text,
  p_profile_id text, p_profile_version integer,
  p_lineup jsonb, p_bench jsonb, p_not_attending jsonb,
  p_deleted boolean default false, p_mutation_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_prior jsonb;
  v_row public.scheduled_games%rowtype;
  v_current bigint;
  v_lineup text[] := private.text_array(p_lineup, 'lineup', 60);
  v_bench text[] := private.text_array(p_bench, 'bench', 60);
  v_out text[] := private.text_array(p_not_attending, 'not attending', 60);
begin
  perform private.require_role(p_team_id, 'co_captain');
  v_prior := private.mutation_result(v_uid, p_mutation_id, 'save_scheduled_game');
  if v_prior is not null then return v_prior; end if;
  if p_plan_id is null or btrim(p_plan_id) = '' or char_length(p_plan_id) > 100 then perform private.invalid('plan id'); end if;
  if p_opponent is null or btrim(p_opponent) = '' or char_length(btrim(p_opponent)) > 100 then perform private.invalid('opponent'); end if;
  if p_game_date is null or p_game_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then perform private.invalid('game date'); end if;
  if p_game_time is null or (p_game_time <> '' and p_game_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then perform private.invalid('game time'); end if;
  if p_side is null or p_side not in ('away', 'home') then perform private.invalid('side'); end if;
  if p_profile_id is null or btrim(p_profile_id) = '' or char_length(p_profile_id) > 100 then perform private.invalid('profile id'); end if;
  if p_profile_version is null or p_profile_version not between 1 and 100000 then perform private.invalid('profile version'); end if;
  if cardinality(v_lineup) <> (select count(distinct x) from unnest(v_lineup) x)
     or cardinality(v_bench) <> (select count(distinct x) from unnest(v_bench) x)
     or cardinality(v_out) <> (select count(distinct x) from unnest(v_out) x)
     or v_lineup && v_bench or v_lineup && v_out or v_bench && v_out then
    perform private.invalid('a player appears twice in the scheduled lineup');
  end if;
  perform 1 from public.teams where id = p_team_id for update;
  select * into v_row from public.scheduled_games where team_id = p_team_id and plan_id = p_plan_id for update;
  v_current := coalesce(v_row.row_version, 0);
  if p_expected_row_version is distinct from v_current then
    return jsonb_build_object('ok', false, 'code', 'ROW_VERSION_CONFLICT', 'row_version', v_current);
  end if;
  if v_row.status = 'started' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_STARTED', 'started_game_id', v_row.started_game_id, 'row_version', v_current);
  end if;
  if v_current = 0 and p_deleted then perform private.invalid('a new scheduled game cannot start deleted'); end if;
  if v_current = 0 and (select count(*) from public.scheduled_games where team_id = p_team_id and status = 'scheduled' and deleted_at is null) >= 200 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'At most 200 scheduled games per team');
  end if;
  insert into public.scheduled_games as s
    (team_id, plan_id, opponent, game_date, game_time, side, profile_id, profile_version,
     lineup, bench, not_attending, status, started_game_id, row_version, created_by, created_at,
     updated_by, updated_at, deleted_at)
  values
    (p_team_id, p_plan_id, btrim(p_opponent), p_game_date, p_game_time, p_side, p_profile_id, p_profile_version,
     v_lineup, v_bench, v_out, 'scheduled', null, 1, v_uid, now(), v_uid, now(), null)
  on conflict (team_id, plan_id) do update set
    opponent = excluded.opponent, game_date = excluded.game_date, game_time = excluded.game_time,
    side = excluded.side, profile_id = excluded.profile_id, profile_version = excluded.profile_version,
    lineup = excluded.lineup, bench = excluded.bench, not_attending = excluded.not_attending,
    row_version = s.row_version + 1, updated_by = v_uid, updated_at = now(),
    deleted_at = case when p_deleted then coalesce(s.deleted_at, now()) else null end
  returning * into v_row;
  perform private.audit(p_team_id, 'schedule.save', p_plan_id,
    jsonb_build_object('row_version', v_row.row_version, 'deleted', p_deleted));
  return private.remember_mutation(v_uid, p_mutation_id, 'save_scheduled_game',
    jsonb_build_object('ok', true, 'row_version', v_row.row_version, 'status', v_row.status,
                       'deleted_at', v_row.deleted_at, 'started_game_id', v_row.started_game_id));
end $$;
