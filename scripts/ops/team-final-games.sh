#!/usr/bin/env bash
# team-final-games.sh [--year YYYY] [--team <team id or prefix>]: list each development team's counted Final cloud games (#124, D-87).
# A cloud team's season is exactly its cloud record (WP-4): Final, not discarded games with an accepted log. This lists them per team
# and season year, with short game IDs, date, opponent and score, and flags games of one team on the same date against the same
# opponent (possible duplicates for #61). Giovanni reviews it before WP-4 merges (R-v1.3.2).
#
# Read only: one SELECT inside BEGIN READ ONLY ... ROLLBACK. It prints no emails, keys or connection strings, and no player names.
# Needs SK_DEV_DB_URL: the session-pooler URL of the pinned development project (checked by dev-pooler.mjs; never logged). Uses psql,
# or the psql inside the local Supabase stack's database container when psql is not installed (as prove-v096-rollback.sh does).
# Writes ${SK_LOG_DIR:-/tmp/sk-ops}/team-final-games.log. bash 3.2-compatible.
#   --print-sql        print the query and exit (no connection)
#   --format <file>    format tab-separated rows (team, team id, year, game id, date, opponent, result, us, them) and exit
set -u
. "$(dirname "$0")/lib.sh"
usage() { echo 'usage: team-final-games.sh [--year YYYY] [--team <team id or prefix>] [--print-sql | --format <rows.tsv>]' >&2; exit 2; }
YEAR=''; TEAM=''; MODE=run; ROWS=''
while [ $# -gt 0 ]; do
  case "$1" in
    --year) [ $# -ge 2 ] || usage; YEAR=$2; shift 2 ;;
    --team) [ $# -ge 2 ] || usage; TEAM=$2; shift 2 ;;
    --print-sql) MODE=sql; shift ;;
    --format) [ $# -ge 2 ] || usage; MODE=format; ROWS=$2; shift 2 ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done
case "$YEAR" in ''|[12][0-9][0-9][0-9]) ;; *) echo "--year must be four digits" >&2; exit 2 ;; esac
case "$TEAM" in *[!A-Za-z0-9_-]*) echo "--team takes a team id or its first characters (letters, digits, - and _)" >&2; exit 2 ;; esac

# The filters are validated above to digits and id characters only, so they are safe inside the quoted SQL literals.
sql() {
  cat <<SQL
begin read only;
select t.name, t.id, left(coalesce(g.game_date, ''), 4), g.id, coalesce(g.game_date, ''), coalesce(btrim(g.opponent), ''),
       coalesce(g.result, ''), coalesce(g.us::text, ''), coalesce(g.them::text, '')
  from public.games g join public.teams t on t.id = g.team_id
 where g.status = 'complete' and g.discarded_at is null and g.version > 0 and t.deleted_at is null
   and ('${YEAR}' = '' or left(coalesce(g.game_date, ''), 4) = '${YEAR}')
   and ('${TEAM}' = '' or starts_with(t.id, '${TEAM}'))
 order by t.name, t.id, 3 desc, g.game_date desc, g.id;
rollback;
SQL
}
# format: one block per team and year; game IDs shortened to 8 characters; a same-date, same-opponent pair is flagged on both lines.
format() {
  awk -F '\t' '
    { n++; team[n]=$1; tid[n]=$2; year[n]=$3; id[n]=$4; date[n]=$5; opp[n]=$6; res[n]=$7; us[n]=$8; them[n]=$9
      k=$2 SUBSEP $5 SUBSEP tolower($6); seen[k]++; ids[k]=ids[k] (ids[k] == "" ? "" : ", ") substr($4, 1, 8) }
    END {
      if (n == 0) { print "No counted Final games."; exit }
      for (i = 1; i <= n; i++) {
        block = tid[i] SUBSEP year[i]
        if (block != last) {
          count = 0; for (j = i; j <= n && tid[j] == tid[i] && year[j] == year[i]; j++) count++
          printf "%s%s (%s) %s: %d Final game%s\n", (i > 1 ? "\n" : ""), team[i], substr(tid[i], 1, 8), (year[i] == "" ? "no date" : year[i]), count, (count == 1 ? "" : "s")
          last = block
        }
        k = tid[i] SUBSEP date[i] SUBSEP tolower(opp[i])
        score = (res[i] == "" ? "" : res[i] " " us[i] "-" them[i])
        printf "  %s  %s  %s  %s%s\n", substr(id[i], 1, 8), (date[i] == "" ? "----------" : date[i]), (opp[i] == "" ? "(no opponent)" : opp[i]), score,
          (seen[k] > 1 ? "  << same date and opponent: " ids[k] : "")
      }
    }' "$1"
}
case "$MODE" in
  sql) sql; exit 0 ;;
  format) [ -r "$ROWS" ] || { echo "cannot read $ROWS" >&2; exit 2; }; format "$ROWS"; exit 0 ;;
esac

sk_init team-final-games
: "${SK_DEV_DB_URL:?SK_DEV_DB_URL is required (the development session-pooler URL)}"
SK_EFFECTIVE_DB_URL="$SK_DEV_DB_URL" node scripts/ops/dev-pooler.mjs > /dev/null 2>&1 || die "SK_DEV_DB_URL is not the development project's session pooler"
OUT=$(mktemp); trap 'rm -f "$OUT"' EXIT
if command -v psql > /dev/null 2>&1; then
  sql | psql "$SK_DEV_DB_URL" -X -q -At -F "$(printf '\t')" -v ON_ERROR_STOP=1 > "$OUT" 2> /dev/null || die "the read-only query failed (connection details are not logged)"
else
  CONTAINER=$(docker ps --format '{{.Names}}' 2> /dev/null | grep '^supabase_db_' | head -1)
  [ -n "$CONTAINER" ] || die "psql is not installed and no local Supabase database container is running (start the local stack first)"
  sql | docker exec -i -e SK_URL="$SK_DEV_DB_URL" "$CONTAINER" sh -c 'psql "$SK_URL" -X -q -At -F "$(printf "\t")" -v ON_ERROR_STOP=1' > "$OUT" 2> /dev/null \
    || die "the read-only query failed (connection details are not logged)"
fi
log "Counted Final games by team and season (Final, not discarded, accepted log). Year: ${YEAR:-all}. Team: ${TEAM:-all}."
format "$OUT" >> "$SK_LOG"
done_ok
