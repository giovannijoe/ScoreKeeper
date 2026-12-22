-- Confirmed scorebook identities for season reporting, scoped to the owning roster row.
-- Roster writes through the existing RPCs preserve this operator-maintained metadata.
alter table public.team_players
  add column imported_player_ids text[] not null default '{}'
  check (cardinality(imported_player_ids) = 0 or (
    array_ndims(imported_player_ids) = 1
    and array_position(imported_player_ids, null) is null
    and array_position(imported_player_ids, '') is null
  ));
