#!/usr/bin/env bash
# Wait for the CI workflow (ci.yml) on one commit and write a single log: job results, first error lines and, when the
# visual job failed, the list of differing screenshots (for Giovanni's review). Read-only: changes nothing.
# Usage: scripts/ops/ci-status.sh [ref]     (default HEAD; the commit must be pushed and in a PR to main, or on main)
set -uo pipefail
. "$(dirname "$0")/lib.sh"
sk_init ci-status
SHA=$(git rev-parse "${1:-HEAD}") || die "unknown ref ${1:-HEAD}"
log "COMMIT=${SHA:0:7}"
ID=$(find_run ci.yml "$SHA") || die "no ci.yml run for ${SHA:0:7} after 10 minutes (CI runs only for PRs to main, main and dispatch)"
if wait_run "$ID" CI; then done_ok; exit 0; fi
if gh run view "$ID" --repo "$R" --json jobs --jq '.jobs[] | select(.name | test("visual"; "i")) | .conclusion' | grep -q failure; then
  T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
  if visual_diffs "$ID" "$T" > "$T/list"; then
    log "VISUAL_DIFFS=$(wc -l < "$T/list" | tr -d ' ') (approve with: Approve vX.Y.Z visual differences; then release-baselines.sh vX.Y.Z $ID)"
    sed 's/^/  /' "$T/list" >> "$SK_LOG"
  else
    log "VISUAL_DIFFS=unknown (diagnostics artifact missing: a publishing problem, not a test result)"
  fi
fi
done_ok; exit 1
