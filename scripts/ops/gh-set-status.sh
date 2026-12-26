#!/usr/bin/env bash
# gh-set-status.sh "<Status>" <issue> [<issue> ...]: set the Diamond Ledger Project Status of each issue (D-74,
# project-management.md). Adds the issue to the Project first if it is missing. Needs gh with the `project` scope.
# Example: scripts/ops/gh-set-status.sh "In progress" 94 95 96
# Writes ${SK_LOG_DIR:-/tmp/sk-ops}/gh-set-status.log. bash 3.2-compatible. Changes Project fields only (no git state).
set -u
. "$(dirname "$0")/lib.sh"
OWNER=${SK_PROJECT_OWNER:-giovannijoe}
NUMBER=${SK_PROJECT_NUMBER:-1}
[ $# -ge 2 ] || { echo 'usage: gh-set-status.sh "<Status>" <issue> [<issue> ...]' >&2; exit 2; }
STATUS=$1; shift
sk_init gh-set-status
PROJECT_ID=$(gh project view "$NUMBER" --owner "$OWNER" --format json --jq .id) || die "project $NUMBER not readable (gh auth refresh -s project)"
FIELD=$(gh project field-list "$NUMBER" --owner "$OWNER" --format json --jq '.fields[] | select(.name == "Status") | .id')
OPTION=$(gh project field-list "$NUMBER" --owner "$OWNER" --format json --jq ".fields[] | select(.name == \"Status\") | .options[] | select(.name == \"$STATUS\") | .id")
[ -n "$FIELD" ] || die "no Status field"
[ -n "$OPTION" ] || die "no Status option named '$STATUS'"
for n in "$@"; do
  url="https://github.com/$R/issues/$n"
  item=$(gh project item-add "$NUMBER" --owner "$OWNER" --url "$url" --format json --jq .id) || die "issue #$n not added"
  gh project item-edit --id "$item" --project-id "$PROJECT_ID" --field-id "$FIELD" --single-select-option-id "$OPTION" > /dev/null || die "issue #$n Status not set"
  log "OK #$n -> $STATUS"
done
done_ok
