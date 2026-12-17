#!/usr/bin/env bash
# Prints, from a restored database, the same lines as `cli.ts expect` prints from the backup (used by the recovery drill).
set -euo pipefail
DB=${SK_TARGET_DB_URL:?}
tables="auth.users auth.identities private.signup_allowlist public.captain_account_requests public.league_admins public.teams public.team_members public.team_invitations public.team_players public.lineup_presets public.league_profiles public.games public.scheduled_games public.game_events public.game_event_ids public.client_mutations public.audit_log public.client_error_reports"
sql=""; for t in $tables; do sql="$sql${sql:+ union all }select '$t '||count(*) from $t"; done
psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "$sql"
psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "select 'game '||id||' '||version||' '||head_hash from public.games"
