#!/usr/bin/env bash
# Tests for the CI checks in scripts/ops/lib.sh (run_state, ci_green) against a fake `gh`, so no network or token is needed.
# The case that matters most (D-55): a run whose jobs were all skipped, because the PR was a draft, must never count as tested,
# even when GitHub reports that run as success. Usage: bash scripts/ops/test-lib.sh   (bash 3.2 and jq; CI validate job)
set -uo pipefail
cd "$(dirname "$0")" || exit 1
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
# Fake gh: `run view` prints $SK_FAKE_VIEW and `run list` prints $SK_FAKE_LIST, filtered by --jq as the real gh does.
cat > "$T/gh" << 'EOF'
#!/usr/bin/env bash
f=.; prev=
for a in "$@"; do [ "$prev" = --jq ] && f=$a; prev=$a; done
case "$1 $2" in
  'run view') d=$SK_FAKE_VIEW ;;
  'run list') d=$SK_FAKE_LIST ;;
  *) echo "fake gh: unexpected call: $*" >&2; exit 2 ;;
esac
printf '%s' "$d" | jq -r "$f"
EOF
chmod +x "$T/gh"
PATH="$T:$PATH"
. ./lib.sh
FAILS=0; N=0
check() { # check <name> <expected> <actual>
  N=$((N + 1))
  if [ "$2" = "$3" ]; then echo "ok $N - $1"; else echo "not ok $N - $1: expected '$2', got '$3'"; FAILS=$((FAILS + 1)); fi
}
view() { # view <status> <conclusion> <job conclusions...>
  _s=$1; _c=$2; shift 2; _j=''
  for x in "$@"; do _j="$_j${_j:+,}{\"name\":\"job\",\"conclusion\":\"$x\"}"; done
  SK_FAKE_VIEW="{\"status\":\"$_s\",\"conclusion\":\"$_c\",\"jobs\":[$_j]}"
}
export SK_FAKE_VIEW SK_FAKE_LIST

view completed success success success success success
check 'every job green' success "$(run_state 1)"
view completed success skipped skipped skipped skipped
check 'draft run that GitHub calls success is not tested' skipped "$(run_state 1)"
view completed skipped skipped skipped skipped skipped
check 'draft run that GitHub calls skipped is not tested' skipped "$(run_state 1)"
view completed success
check 'run with no jobs is not tested' skipped "$(run_state 1)"
view completed success success skipped success success
check 'one skipped job is not green' partly_skipped "$(run_state 1)"
view completed failure success failure success success
check 'failed job' failure "$(run_state 1)"
view completed cancelled success cancelled
check 'superseded run cancelled' cancelled "$(run_state 1)"
view in_progress '' success
check 'run still in progress' in_progress "$(run_state 1)"

SK_FAKE_LIST='[]'
if ci_green abc; then r=0; else r=1; fi
check 'ci_green refuses a commit with no run' '1 none' "$r $CI_STATE"
SK_FAKE_LIST='[{"databaseId":42},{"databaseId":41}]'
view completed success success success success success
if ci_green abc; then r=0; else r=1; fi
check 'ci_green accepts the newest run when green' '0 success 42' "$r $CI_STATE $CI_RUN"
view completed success skipped skipped skipped skipped
if ci_green abc; then r=0; else r=1; fi
check 'ci_green refuses a draft run' '1 skipped' "$r $CI_STATE"
view completed failure failure
if ci_green abc; then r=0; else r=1; fi
check 'ci_green refuses a failed run' '1 failure' "$r $CI_STATE"

SK_FIND_TRIES=2; SK_FIND_SLEEP=0
SK_FAKE_LIST='[{"databaseId":43}]'
check 'newer_run finds the run created after the skipped draft run' 43 "$(newer_run abc 42)"
SK_FAKE_LIST='[{"databaseId":42}]'
if newer_run abc 42 > /dev/null; then r=0; else r=1; fi
check 'newer_run gives up when no newer run appears' 1 "$r"

# team-final-games.sh (#124): arguments, the read-only query and the listing, with no database connection.
L=./team-final-games.sh
code() { "$@" > /dev/null 2>&1; echo $?; }
check 'team-final-games rejects an unknown argument' 2 "$(code bash $L --bogus)"
check 'team-final-games rejects a year that is not four digits' 2 "$(code bash $L --year 26 --print-sql)"
check 'team-final-games rejects a team filter with quotes' 2 "$(code bash $L --team "x'; drop table games; --" --print-sql)"
check 'team-final-games needs a value after --team' 2 "$(code bash $L --team)"
Q=$(bash $L --year 2026 --team ab12 --print-sql)
check 'the query starts read only and rolls back' 'begin read only;|rollback;' "$(printf '%s\n' "$Q" | head -1)|$(printf '%s\n' "$Q" | tail -1)"
check 'the query only reads' 0 "$(printf '%s' "$Q" | grep -ciE '\b(insert|update|delete|truncate|drop|alter|grant|create)\b')"
check 'the query reads no account columns' 0 "$(printf '%s' "$Q" | grep -ciE 'email|auth\.|scorer_user_id|created_by|password')"
check 'the query counts Final, not discarded games with an accepted log' 1 "$(printf '%s' "$Q" | grep -c "g.status = 'complete' and g.discarded_at is null and g.version > 0")"
check 'the filters reach the query' '1 1' "$(printf '%s' "$Q" | grep -c "'2026' = ''") $(printf '%s' "$Q" | grep -c "starts_with(t.id, 'ab12')")"
TAB=$(printf '\t')
printf '%s\n' \
  "Mavericks${TAB}team-mav-0001${TAB}2026${TAB}game-aaaa-1111${TAB}2026-06-07${TAB}Owls${TAB}W${TAB}10${TAB}8" \
  "Mavericks${TAB}team-mav-0001${TAB}2026${TAB}game-bbbb-2222${TAB}2026-06-07${TAB}owls${TAB}L${TAB}3${TAB}4" \
  "Mavericks${TAB}team-mav-0001${TAB}2026${TAB}game-cccc-3333${TAB}2026-06-01${TAB}Hawks${TAB}T${TAB}5${TAB}5" \
  "Mavericks${TAB}team-mav-0001${TAB}2025${TAB}game-dddd-4444${TAB}2025-08-10${TAB}Owls${TAB}W${TAB}6${TAB}2" \
  "Raccoons${TAB}team-rac-0002${TAB}${TAB}game-eeee-5555${TAB}${TAB}${TAB}${TAB}${TAB}" > "$T/rows.tsv"
OUTL=$(bash $L --format "$T/rows.tsv")
check 'the listing has one block per team and year' 'Mavericks (team-mav) 2026: 3 Final games|Mavericks (team-mav) 2025: 1 Final game|Raccoons (team-rac) no date: 1 Final game' \
  "$(printf '%s\n' "$OUTL" | grep -E '^[A-Z]' | paste -sd '|' -)"
check 'game IDs are shortened to 8 characters' 0 "$(printf '%s' "$OUTL" | grep -c 'game-aaaa-1111')"
check 'a same-date, same-opponent pair is flagged on both lines' 2 "$(printf '%s\n' "$OUTL" | grep -c '<< same date and opponent: game-aaa, game-bbb')"
check 'another date or opponent is not flagged' 0 "$(printf '%s\n' "$OUTL" | grep -E 'game-ccc|game-ddd' | grep -c '<<')"
check 'a game without a date or opponent still lists' 1 "$(printf '%s\n' "$OUTL" | grep -c 'game-eee  ----------  (no opponent)')"
: > "$T/empty.tsv"
check 'no rows says so' 'No counted Final games.' "$(bash $L --format "$T/empty.tsv")"
check 'running without SK_DEV_DB_URL stops before any connection' 1 "$(SK_LOG_DIR="$T/logs" SK_DEV_DB_URL='' code bash $L)"
check 'a URL for another project is refused and never logged' '1 0' "$(SK_LOG_DIR="$T/logs" SK_DEV_DB_URL='postgresql://postgres.other:<password>@aws-0-x.pooler.supabase.com:5432/postgres' code bash $L) $(grep -c -e '<password>' -e 'aws-0-x' "$T/logs/team-final-games.log")"
echo "$N tests, $FAILS failed"
[ "$FAILS" -eq 0 ]
