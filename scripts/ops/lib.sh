# shellcheck shell=bash
# Shared helpers for the release scripts in scripts/ops/. Source it; do not run it. bash 3.2-compatible (macOS).
# Each script writes one log to ${SK_LOG_DIR:-/tmp/sk-ops}/<name>.log so an agent reads the result once instead of polling.
R=${SK_REPO:-giovannijoe/ScoreKeeper}

# sk_init <log-name>: start a fresh log and move to the repository root.
sk_init() {
  SK_LOG=${SK_LOG_DIR:-/tmp/sk-ops}/$1.log
  mkdir -p "$(dirname "$SK_LOG")" && : > "$SK_LOG"
  echo "Log: $SK_LOG"
  cd "$(git rev-parse --show-toplevel)" || exit 1
  log "START $1 $(date -u +%Y-%m-%dT%H:%M:%SZ) head=$(git rev-parse --short HEAD)"
}
log() { printf '%s\n' "$*" >> "$SK_LOG"; }
die() { log "STOP $*"; echo "STOP $*" >&2; exit 1; }
done_ok() { log "DONE"; echo "DONE (log: $SK_LOG)"; }

# require_synced <branch>: clean working tree, HEAD on <branch>, and HEAD equal to origin/<branch>.
require_synced() {
  git fetch -q origin "$1" || die "fetch origin $1 (is the branch pushed?)"
  [ -z "$(git status --porcelain)" ] || die "working tree not clean"
  [ "$(git rev-parse --abbrev-ref HEAD)" = "$1" ] || die "HEAD is not on branch $1"
  [ "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$1")" ] || die "HEAD differs from origin/$1 (push or pull first)"
}

# find_run <workflow-file> <sha> [created-after-iso]: print the newest run id for that commit; waits up to 10 minutes.
find_run() {
  _i=0
  while [ $_i -lt 40 ]; do
    _id=$(gh run list --repo "$R" --workflow "$1" --commit "$2" --limit 10 --json databaseId,createdAt \
      --jq "[.[] | select(.createdAt >= \"${3:-}\")] | .[0].databaseId // empty")
    [ -n "$_id" ] && { echo "$_id"; return 0; }
    _i=$((_i + 1)); sleep 15
  done
  return 1
}

# run_state <run-id>: print "success" only if the run completed and every job ran and succeeded. A run started while the
# pull request was a draft skips every job (D-55); GitHub may still call it success, so it prints "skipped" here instead.
# Otherwise prints in_progress, partly_skipped or GitHub's conclusion (failure, cancelled, ...).
run_state() {
  gh run view "$1" --repo "$R" --json status,conclusion,jobs --jq '
    if .status != "completed" then "in_progress"
    elif .conclusion == "success" and (.jobs | length) > 0 and all(.jobs[]; .conclusion == "success") then "success"
    elif (.jobs | length) == 0 or all(.jobs[]; .conclusion == "skipped") then "skipped"
    elif .conclusion == "success" then "partly_skipped"
    else .conclusion end'
}
# ci_green <sha>: succeed only if the newest ci.yml run for that commit is green by run_state.
# Sets CI_RUN (run id, empty if none) and CI_STATE (none, or the run_state value).
ci_green() {
  CI_RUN=$(gh run list --repo "$R" --workflow ci.yml --commit "$1" --limit 5 --json databaseId --jq '.[0].databaseId // empty')
  if [ -z "$CI_RUN" ]; then CI_STATE=none; else CI_STATE=$(run_state "$CI_RUN"); fi
  [ "$CI_STATE" = success ]
}
# newer_run <sha> <run-id>: print the newest ci.yml run id for that commit once it differs from <run-id>; waits up to
# SK_FIND_TRIES x SK_FIND_SLEEP seconds (default 8 x 15). Used when <run-id> is a draft's skipped run and the PR was just marked
# ready, before GitHub has created the real run.
newer_run() {
  _i=0
  while [ $_i -lt "${SK_FIND_TRIES:-8}" ]; do
    _n=$(gh run list --repo "$R" --workflow ci.yml --commit "$1" --limit 1 --json databaseId --jq '.[0].databaseId // empty')
    [ -n "$_n" ] && [ "$_n" != "$2" ] && { echo "$_n"; return 0; }
    _i=$((_i + 1)); sleep "${SK_FIND_SLEEP:-15}"
  done
  return 1
}
# wait_run <run-id> <label>: block until the run completes, log its jobs, and on failure the first error lines.
# Returns 0 only if run_state is success (so a run whose jobs were all skipped never passes).
wait_run() {
  log "$2_RUN=$1 https://github.com/$R/actions/runs/$1"
  gh run watch "$1" --repo "$R" --interval 60 > /dev/null 2>&1
  _c=$(run_state "$1")
  log "$2=$_c"
  gh run view "$1" --repo "$R" --json jobs --jq '.jobs[] | "  job " + .name + " = " + .conclusion' >> "$SK_LOG"
  if [ "$_c" != success ]; then
    log "  first error lines (secrets filtered):"
    gh run view "$1" --repo "$R" --log-failed 2> /dev/null \
      | grep -E '✘|[0-9]+\) |Error:|FAIL|failed|not ok' | grep -v -E 'postgres(ql)?://|password' \
      | cut -f3- | sed -E "s/^[0-9T:.-]+Z //" | cut -c1-200 | head -40 >> "$SK_LOG"
  fi
  [ "$_c" = success ]
}

# visual_diffs <run-id> <dir>: download the run's visual diagnostics and print one "<project>/<screen>.png" per differing screenshot.
visual_diffs() {
  gh run download "$1" --repo "$R" --name visual-regression-diagnostics --dir "$2" > /dev/null 2>&1 || return 1
  find "$2" -name '*-actual.png' | while read -r _f; do
    _p=$(basename "$(dirname "$_f")" | grep -o 'visual-[0-9x]*$')
    echo "$_p/$(basename "$_f" -actual.png).png"
  done | sort -u
}
