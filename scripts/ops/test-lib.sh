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

echo "$N tests, $FAILS failed"
[ "$FAILS" -eq 0 ]
