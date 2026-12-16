#!/usr/bin/env bash
# Regenerate visual baselines in the repo's container workflow and commit ONLY the screenshots that differed in the CI run
# Giovanni reviewed. Every other regenerated screenshot must be byte-identical to the committed one (logged as drift if not).
# Then push the release branch and wait for CI on the new commit.
# Usage: SK_APPROVAL="Approve v0.9.6 visual differences" scripts/ops/release-baselines.sh v0.9.6 <reviewed-ci-run-id>
# Run on the release branch in a clean worktree that matches origin.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
V=${1:?usage: release-baselines.sh <version> <reviewed-ci-run-id>}
DIAG=${2:?usage: release-baselines.sh <version> <reviewed-ci-run-id>}
sk_init "release-baselines-$V"
[ "${SK_APPROVAL:-}" = "Approve $V visual differences" ] || die "SK_APPROVAL is not exactly 'Approve $V visual differences'"
BR=$(git rev-parse --abbrev-ref HEAD)
require_synced "$BR"
HEAD_SHA=$(git rev-parse HEAD)
B=tests/browser/__screenshots__
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

visual_diffs "$DIAG" "$T/diag" > "$T/approved" || die "cannot download visual diagnostics of run $DIAG"
N=$(wc -l < "$T/approved" | tr -d ' ')
[ "$N" -gt 0 ] || die "run $DIAG has no visual differences"
log "APPROVED=$N from run $DIAG"; sed 's/^/  /' "$T/approved" >> "$SK_LOG"

SINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
gh workflow run update-visual-baselines.yml --repo "$R" --ref "$BR" || die "dispatch update-visual-baselines.yml"
ID=$(find_run update-visual-baselines.yml "$HEAD_SHA" "$SINCE") || die "no baseline run found"
wait_run "$ID" BASELINES || die "baseline workflow failed"
gh run download "$ID" --repo "$R" --name visual-baselines --dir "$T/new" > /dev/null 2>&1 || die "download visual-baselines"

while read -r a; do
  [ -f "$T/new/$a" ] || die "regenerated set lacks $a"
  cp "$T/new/$a" "$B/$a"
done < "$T/approved"
DRIFT=0
for f in $(cd "$T/new" && find . -name '*.png' | sed 's#^\./##'); do
  grep -Fxq "$f" "$T/approved" && continue
  if [ ! -f "$B/$f" ]; then log "NEW_UNAPPROVED $f (not committed)"; DRIFT=1
  elif ! cmp -s "$T/new/$f" "$B/$f"; then log "DRIFT_UNAPPROVED $f (not committed)"; DRIFT=1; fi
done
log "UNAPPROVED_DRIFT=$DRIFT"
log "CHANGED_FILES=$(git status --porcelain -- "$B" | wc -l | tr -d ' ')"

git add -- "$B"
git commit -q -m "test(visual): $V approved baselines" \
  -m "Approved by Giovanni: '$SK_APPROVAL'. $N screenshots from baseline run $ID; differences reviewed in CI run $DIAG." \
  || die "commit (nothing changed?)"
git push -q origin "HEAD:refs/heads/$BR" || die "push $BR"
NEW=$(git rev-parse HEAD); log "PUSHED=${NEW:0:7}"
CI=$(find_run ci.yml "$NEW") || die "no CI run for ${NEW:0:7}"
wait_run "$CI" CI || { done_ok; exit 1; }
done_ok
