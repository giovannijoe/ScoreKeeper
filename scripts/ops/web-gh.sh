#!/usr/bin/env bash
# web-gh.sh: the Kiro Web GitHub operations that work through REST, not GraphQL (#145).
# Kiro Web cannot use `gh issue view`, `gh project`, `gh pr ready` or `gh pr merge`.
#
#   web-gh.sh issue-view <number>                       issue body and all comments
#   web-gh.sh issue-comment <number> --body-file <file> post a comment (handoffs included)
#   web-gh.sh pr-open --title <title> [--head <branch>] [--base <branch>] [--body-file <file>] [--ready]
#   web-gh.sh ci-dispatch [--ref <branch>] [--workflow ci.yml]
#
# The repository is $SK_REPO (default giovannijoe/ScoreKeeper). Every call passes it explicitly, so a
# sandbox GH_HOST or enterprise token does not redirect it. It never prints tokens or comment bodies.
# Writes ${SK_LOG_DIR:-/tmp/sk-ops}/web-gh.log. bash 3.2-compatible.
set -u
. "$(dirname "$0")/lib.sh"

usage() {
  cat >&2 << 'EOF'
usage:
  web-gh.sh issue-view <number>
  web-gh.sh issue-comment <number> --body-file <file>
  web-gh.sh pr-open --title <title> [--head <branch>] [--base <branch>] [--body-file <file>] [--ready]
  web-gh.sh ci-dispatch [--ref <branch>] [--workflow ci.yml]
EOF
  exit 2
}
need_number() { case "$1" in ''|*[!0-9]*) echo "issue number must be numeric: $1" >&2; exit 2 ;; esac; }
need_value() { [ $# -ge 2 ] || { echo "$1 needs a value" >&2; exit 2; }; }
read_body() {
  [ -r "$1" ] || { echo "cannot read body file: $1" >&2; exit 2; }
  cat "$1"
}

[ $# -ge 1 ] || usage
COMMAND=$1; shift
case "$COMMAND" in
  issue-view)
    [ $# -eq 1 ] || usage
    need_number "$1"
    N=$1
    sk_init web-gh > /dev/null
    gh api "repos/$R/issues/$N" --jq '"#\(.number) \(.title)\nState: \(.state)\nLabels: \([.labels[].name] | join(", "))\nMilestone: \(.milestone.title // "none")\n\n\(.body // "")"' || die "issue #$N not readable"
    echo
    gh api "repos/$R/issues/$N/comments" --paginate --jq '.[] | "--- \(.user.login) \(.created_at) \(.html_url) ---\n\(.body)\n"' || die "comments for issue #$N not readable"
    log "OK issue-view #$N"
    ;;
  issue-comment)
    [ $# -ge 1 ] || usage
    need_number "$1"
    N=$1; shift
    BODY_FILE=''
    while [ $# -gt 0 ]; do
      case "$1" in
        --body-file) need_value "$@"; BODY_FILE=$2; shift 2 ;;
        *) echo "unknown argument: $1" >&2; usage ;;
      esac
    done
    [ -n "$BODY_FILE" ] || { echo 'issue-comment needs --body-file' >&2; usage; }
    BODY=$(read_body "$BODY_FILE") || exit 2
    [ -n "$BODY" ] || { echo 'comment body is empty' >&2; exit 2; }
    sk_init web-gh > /dev/null
    URL=$(gh api --method POST "repos/$R/issues/$N/comments" -f "body=$BODY" --jq '.html_url') || die "comment on issue #$N failed"
    log "OK issue-comment #$N $URL"
    echo "$URL"
    ;;
  pr-open)
    TITLE=''; BODY_FILE=''; BASE='feature/v1.3.x'; HEAD=''; DRAFT=true
    while [ $# -gt 0 ]; do
      case "$1" in
        --title) need_value "$@"; TITLE=$2; shift 2 ;;
        --body-file) need_value "$@"; BODY_FILE=$2; shift 2 ;;
        --base) need_value "$@"; BASE=$2; shift 2 ;;
        --head) need_value "$@"; HEAD=$2; shift 2 ;;
        --ready) DRAFT=false; shift ;;
        *) echo "unknown argument: $1" >&2; usage ;;
      esac
    done
    [ -n "$TITLE" ] || { echo 'pr-open needs --title' >&2; usage; }
    [ -n "$HEAD" ] || HEAD=$(git branch --show-current)
    [ -n "$HEAD" ] || { echo 'pr-open needs --head (detached HEAD)' >&2; exit 2; }
    BODY=''
    if [ -n "$BODY_FILE" ]; then BODY=$(read_body "$BODY_FILE") || exit 2; fi
    sk_init web-gh > /dev/null
    OWNER=${R%%/*}
    EXISTING=$(gh api --method GET "repos/$R/pulls" -f state=open -f "base=$BASE" -f "head=$OWNER:$HEAD" --jq '.[0].html_url // empty') \
      || die "could not check for an open PR"
    if [ -n "$EXISTING" ]; then
      log "OK existing PR $EXISTING"
      echo "$EXISTING"
      exit 0
    fi
    URL=$(gh api --method POST "repos/$R/pulls" -f "title=$TITLE" -f "head=$HEAD" -f "base=$BASE" -f "body=$BODY" -F "draft=$DRAFT" --jq '.html_url') \
      || die "PR creation failed"
    log "OK pr-open $URL head=$HEAD base=$BASE draft=$DRAFT"
    echo "$URL"
    ;;
  ci-dispatch)
    REF=''; WORKFLOW=ci.yml
    while [ $# -gt 0 ]; do
      case "$1" in
        --ref) need_value "$@"; REF=$2; shift 2 ;;
        --workflow) need_value "$@"; WORKFLOW=$2; shift 2 ;;
        *) echo "unknown argument: $1" >&2; usage ;;
      esac
    done
    [ -n "$REF" ] || REF=$(git branch --show-current)
    [ -n "$REF" ] || { echo 'ci-dispatch needs --ref (detached HEAD)' >&2; exit 2; }
    case "$WORKFLOW" in ''|*[!A-Za-z0-9_.-]*|*..*) echo "invalid workflow file: $WORKFLOW" >&2; exit 2 ;; esac
    sk_init web-gh > /dev/null
    gh api --method POST "repos/$R/actions/workflows/$WORKFLOW/dispatches" -f "ref=$REF" || die "dispatch of $WORKFLOW on $REF failed"
    log "OK ci-dispatch $WORKFLOW ref=$REF"
    echo "Dispatched $WORKFLOW on $REF. Wait once with: scripts/ops/ci-status.sh"
    ;;
  *) usage ;;
esac
done_ok
