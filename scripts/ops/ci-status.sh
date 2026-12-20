#!/usr/bin/env bash
# Wait for the CI workflow (ci.yml) on one commit and write a single log: job results, first error lines and, when the
# visual job failed, the list of differing screenshots (for Giovanni's review). Read-only: changes nothing.
# Usage: scripts/ops/ci-status.sh [ref]     (default HEAD; the commit must be pushed and in a ready-for-review PR to main
# that changes more than documentation, or the head of a branch where ci.yml was run by hand)
set -uo pipefail
. "$(dirname "$0")/lib.sh"
sk_init ci-status
SHA=$(git rev-parse "${1:-HEAD}") || die "unknown ref ${1:-HEAD}"
log "COMMIT=${SHA:0:7}"
ID=$(find_run ci.yml "$SHA") || die "no ci.yml run for ${SHA:0:7} after 10 minutes (CI runs for ready-for-review PRs to main that change more than docs, and by hand: gh workflow run ci.yml --ref <branch>)"
# The newest run may be the draft's skipped run while GitHub is still creating the run for "ready for review".
if [ "$(run_state "$ID")" = skipped ] && N=$(newer_run "$SHA" "$ID"); then log "SKIPPED_DRAFT_RUN=$ID"; ID=$N; fi
if wait_run "$ID" CI; then done_ok; exit 0; fi
if [ "$(run_state "$ID")" = skipped ]; then
  log "NOT_TESTED: every job was skipped because the PR is a draft. Mark it ready for review (gh pr ready <pr>) to run CI."
  done_ok; exit 1
fi
if gh run view "$ID" --repo "$R" --json jobs --jq '.jobs[] | select(.name | test("visual"; "i")) | .conclusion' | grep -q failure; then
  T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
  if visual_diffs "$ID" "$T" > "$T/list"; then
    log "VISUAL_DIFFS=$(wc -l < "$T/list" | tr -d ' ') (approve with: Approve vX.Y.Z visual differences; then release-baselines.sh vX.Y.Z $ID)"
    sed 's/^/  /' "$T/list" >> "$SK_LOG"
    log "  view them on one page: scripts/ops/visual-gallery.sh $ID"
  else
    log "VISUAL_DIFFS=unknown (diagnostics artifact missing: a publishing problem, not a test result)"
  fi
fi
done_ok; exit 1
