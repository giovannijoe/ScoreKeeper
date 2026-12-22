-- ScoreKeeper v1.1 · B-227 (D-72): the cloud accepts opponent-run corrections.
--
-- Additive and backward compatible. append_game_events is replaced with the SAME body and arguments as in
-- 20261212000100_v094_roles_and_game_integrity.sql; the only change is one more entry in its list of event types:
-- 'opponentRunsCorrection'. Nothing else changes and no row is read, rewritten or migrated:
--   * every stored game, event, hash chain and permission is untouched (game_events stays append-only by its trigger);
--   * a v1.0 device keeps appending exactly as before (it never sends the new type);
--   * create or replace keeps the function's owner and grants (EXECUTE for authenticated, as granted in 20261129000200).
-- A correction is an ordinary event { "type": "opponentRunsCorrection", "inning", "runs", "note" } that sets the right total of
-- the opponent's runs in one completed half. As for every other event type, the server checks the envelope (ids, timestamp,
-- size, version, hash chain, scorer authority, Scorer role) and the app's engine checks the correction. The holder may append it
-- to a Final game that stays Final (D-27). Groups still hold plays and coed choices only.
-- Apply this to a database BEFORE a site that can send corrections.
create or replace function public.append_game_events(p_game_id text, p_expected_version integer, p_base_hash text,
                                          p_authority_epoch integer, p_device_id text, p_events jsonb,
                                          p_summary jsonb default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_uid();
  v_game public.games%rowtype;
  v_base text;
  v_event jsonb;
  v_n integer;
  v_pos integer;
  v_id text;
  v_type text;
  v_action jsonb;
  v_child jsonb;
  v_ids text[];
  v_batch_ids text[] := '{}';
  v_stack text[];
  v_payload text;
  v_chain text;
  v_stored record;
  v_skipped integer := 0;
  v_new jsonb := '[]'::jsonb;   -- validated new events: {seq, id, at, action, payload, chain}
  v_new_ids text[] := '{}';
  v_reached integer;
  c_types constant text[] := array['play', 'runnerOut', 'opponentMode', 'opponentRun', 'opponentOut', 'opponentFence',
    'quickScore', 'fenceReconcile', 'opponentRunsCorrection', 'endHalf', 'substitute', 'courtesyRunner', 'availability', 'slotSkip', 'absentOut', 'coedChoice',
    'declareFinal', 'timer', 'statResolve', 'endGame', 'group', 'undo'];
begin
  select * into v_game from public.games where id = p_game_id for update;
  if not found then raise exception 'FORBIDDEN' using errcode = '42501'; end if;
  perform private.require_role(v_game.team_id, 'scorer');
  if v_game.discarded_at is not null then
    return jsonb_build_object('ok', false, 'code', 'DISCARDED') || private.game_state(v_game);
  end if;
  if v_game.scorer_user_id is distinct from v_uid or v_game.scorer_device_id is distinct from p_device_id
     or v_game.authority_epoch is distinct from p_authority_epoch then
    return jsonb_build_object('ok', false, 'code', 'AUTHORITY') || private.game_state(v_game);
  end if;
  if p_expected_version is null or p_expected_version < 0 then perform private.invalid('expected version'); end if;
  if p_events is null or jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) not between 1 and 200 then
    perform private.invalid('a batch holds 1 to 200 events');
  end if;
  if p_expected_version > v_game.version then
    return jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT') || private.game_state(v_game);
  end if;
  if p_expected_version = 0 then
    v_base := v_game.config_hash;
  else
    select e.chain_hash into v_base from public.game_events e where e.game_id = p_game_id and e.seq = p_expected_version;
  end if;
  if p_base_hash is distinct from v_base then
    return jsonb_build_object('ok', false, 'code', 'DIVERGED') || private.game_state(v_game);
  end if;

  -- Phase 1: validate the whole batch. Nothing is written until every event has passed.
  v_chain := v_base;
  v_stack := v_game.active_stack;
  for v_event, v_n in select a.value, a.ord from jsonb_array_elements(p_events) with ordinality as a(value, ord) loop
    v_pos := p_expected_version + v_n::integer;
    if jsonb_typeof(v_event) <> 'object' or octet_length(v_event::text) > 16384 then
      perform private.invalid('event ' || v_n || ' is not an object of at most 16 KB');
    end if;
    if not private.is_id(v_event -> 'id') then perform private.invalid('event ' || v_n || ' id'); end if;
    v_id := v_event ->> 'id';
    if jsonb_typeof(v_event -> 'at') is distinct from 'string' or char_length(v_event ->> 'at') > 40
       or (v_event ->> 'at') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}' then
      perform private.invalid('event ' || v_n || ' timestamp');
    end if;
    begin
      perform (v_event ->> 'at')::timestamptz;
    exception when others then
      perform private.invalid('event ' || v_n || ' timestamp');
    end;
    v_action := v_event -> 'action';
    if jsonb_typeof(v_action) is distinct from 'object' then perform private.invalid('event ' || v_n || ' action'); end if;
    v_type := v_action ->> 'type';
    if v_type is null or not (v_type = any (c_types)) then perform private.invalid('event ' || v_n || ' action type'); end if;
    v_payload := private.sha256_hex(private.canonical_json(jsonb_build_object('id', v_id, 'at', v_event ->> 'at', 'action', v_action)));

    if v_pos <= v_game.version then
      -- Already stored at this position: a retry after a lost response (skip) or a real conflict.
      select e.event_id, e.payload_hash, e.chain_hash into v_stored from public.game_events e
       where e.game_id = p_game_id and e.seq = v_pos;
      if v_stored.event_id = v_id and v_stored.payload_hash = v_payload then
        v_skipped := v_skipped + 1;
        v_chain := v_stored.chain_hash;
        continue;
      elsif v_stored.event_id = v_id then
        return jsonb_build_object('ok', false, 'code', 'EVENT_ID_REUSED', 'event_id', v_id) || private.game_state(v_game);
      else
        return jsonb_build_object('ok', false, 'code', 'VERSION_CONFLICT') || private.game_state(v_game);
      end if;
    end if;

    -- A new event. Collect every id it uses (group children included).
    v_ids := array[v_id];
    if v_type = 'group' then
      if jsonb_typeof(v_action -> 'children') is distinct from 'array' or jsonb_array_length(v_action -> 'children') not between 1 and 4 then
        perform private.invalid('event ' || v_n || ': a group holds 1 to 4 children');
      end if;
      if v_action ? 'label' and (jsonb_typeof(v_action -> 'label') <> 'string' or char_length(v_action ->> 'label') > 100) then
        perform private.invalid('event ' || v_n || ' group label');
      end if;
      for v_child in select value from jsonb_array_elements(v_action -> 'children') loop
        if jsonb_typeof(v_child) <> 'object' or not private.is_id(v_child -> 'id')
           or jsonb_typeof(v_child -> 'action') is distinct from 'object'
           or coalesce(v_child -> 'action' ->> 'type', '') not in ('play', 'coedChoice') then
          perform private.invalid('event ' || v_n || ': group children are plays or coed choices with ids');
        end if;
        v_ids := v_ids || (v_child ->> 'id');
      end loop;
    end if;
    if exists (select 1 from unnest(v_ids) x(i) group by i having count(*) > 1)
       or v_ids && v_batch_ids
       or exists (select 1 from public.game_event_ids g where g.game_id = p_game_id and g.id = any (v_ids)) then
      return jsonb_build_object('ok', false, 'code', 'DUPLICATE', 'event_id', v_id) || private.game_state(v_game);
    end if;
    v_batch_ids := v_batch_ids || v_ids;

    -- The engine's undo rule: an undo may target only the latest active unit.
    if v_type = 'undo' then
      if not private.is_id(v_action -> 'targetId') or cardinality(v_stack) = 0
         or v_stack[cardinality(v_stack)] <> (v_action ->> 'targetId') then
        perform private.invalid('event ' || v_n || ': undo can only target the latest active unit');
      end if;
      v_stack := v_stack[1:cardinality(v_stack) - 1];
    else
      v_stack := v_stack || v_id;
    end if;

    v_chain := private.sha256_hex(v_chain || ':' || v_payload);
    v_new := v_new || jsonb_build_object('seq', v_pos, 'id', v_id, 'at', v_event ->> 'at', 'action', v_action,
                                         'payload', v_payload, 'chain', v_chain);
    v_new_ids := v_new_ids || v_ids;
  end loop;

  v_reached := p_expected_version + jsonb_array_length(p_events);
  if jsonb_array_length(v_new) = 0 then
    -- Pure retry: everything was already stored.
    return jsonb_build_object('ok', true, 'appended', 0, 'skipped', v_skipped, 'reached_version', v_reached,
                              'reached_hash', v_chain) || private.game_state(v_game);
  end if;
  if v_reached > 10000 then
    return jsonb_build_object('ok', false, 'code', 'QUOTA', 'detail', 'A game holds at most 10,000 events') || private.game_state(v_game);
  end if;
  if p_summary is not null and jsonb_typeof(p_summary) <> 'null' then
    if jsonb_typeof(p_summary) <> 'object'
       or coalesce(p_summary ->> 'status', 'active') not in ('active', 'complete')
       or coalesce(jsonb_typeof(p_summary -> 'status'), 'string') <> 'string'
       or coalesce(jsonb_typeof(p_summary -> 'us'), 'null') not in ('number', 'null')
       or coalesce(jsonb_typeof(p_summary -> 'them'), 'null') not in ('number', 'null')
       or coalesce(p_summary ->> 'us', '0') !~ '^[0-9]{1,3}$'
       or coalesce(p_summary ->> 'them', '0') !~ '^[0-9]{1,3}$'
       or coalesce(p_summary ->> 'result', 'W') not in ('W', 'L', 'T') then
      perform private.invalid('summary');
    end if;
    if v_game.status = 'complete' and coalesce(p_summary ->> 'status', 'complete') <> 'complete' then   -- v0.9.4 (B-106)
      return jsonb_build_object('ok', false, 'code', 'GAME_COMPLETE') || private.game_state(v_game);
    end if;
  end if;

  -- Phase 2: write everything.
  insert into public.game_events (game_id, seq, team_id, event_id, at, action, payload_hash, chain_hash, device_id, created_by)
  select p_game_id, (e ->> 'seq')::integer, v_game.team_id, e ->> 'id', e ->> 'at', e -> 'action', e ->> 'payload', e ->> 'chain',
         p_device_id, v_uid
  from jsonb_array_elements(v_new) e;
  insert into public.game_event_ids (game_id, id) select p_game_id, unnest(v_new_ids);
  update public.games
     set version = v_reached, head_hash = v_chain, active_stack = v_stack, updated_at = now(),
         status = case when jsonb_typeof(p_summary) = 'object' then coalesce(p_summary ->> 'status', status) else status end,
         us = case when jsonb_typeof(p_summary) = 'object' then (p_summary ->> 'us')::integer else us end,
         them = case when jsonb_typeof(p_summary) = 'object' then (p_summary ->> 'them')::integer else them end,
         result = case when jsonb_typeof(p_summary) = 'object' then p_summary ->> 'result' else result end
   where id = p_game_id
  returning * into v_game;
  return jsonb_build_object('ok', true, 'appended', jsonb_array_length(v_new), 'skipped', v_skipped,
                            'reached_version', v_reached, 'reached_hash', v_chain) || private.game_state(v_game);
end $$;
