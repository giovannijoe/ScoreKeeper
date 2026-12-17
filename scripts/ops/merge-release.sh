#!/usr/bin/env bash
# Merge a release PR into main with a merge commit, verify the merge and push an annotated tag. Main does not run CI again
# (D-55): the PR must contain origin/main, so the verified merge tree is exactly the tree the PR's CI passed.
# Never deploys production. Stops before writing anything if main, the PR head or the PR's CI is not as expected.
# Usage: SK_APPROVAL="Merge v0.9.6" scripts/ops/merge-release.sh v0.9.6 <pr-number> <expected-head-sha>
# Optional: SK_MERGE_SUBJECT (default "Merge vX.Y.Z"), SK_TAG_NOTE (second paragraph of the tag message).
set -uo pipefail
. "$(dirname "$0")/lib.sh"
V=${1:?usage: merge-release.sh <version> <pr> <head-sha>}
PR=${2:?usage: merge-release.sh <version> <pr> <head-sha>}
EXP=${3:?usage: merge-release.sh <version> <pr> <head-sha>}
sk_init "merge-release-$V"
[ "${SK_APPROVAL:-}" = "Merge $V" ] || die "SK_APPROVAL is not exactly 'Merge $V'"
git fetch -q origin main --tags || die "fetch"
git rev-parse -q --verify "refs/tags/$V" > /dev/null && die "tag $V already exists"
BASE=$(git rev-parse origin/main)
read -r HEAD_SHA BASE_REF STATE <<< "$(gh pr view "$PR" --repo "$R" --json headRefOid,baseRefName,state --jq '.headRefOid + " " + .baseRefName + " " + .state')"
[ "$STATE" = OPEN ] && [ "$BASE_REF" = main ] || die "PR #$PR is $STATE into $BASE_REF"
case "$HEAD_SHA" in "$EXP"*) ;; *) die "PR head is ${HEAD_SHA:0:7}, expected $EXP" ;; esac
git fetch -q origin "$HEAD_SHA" 2> /dev/null || git fetch -q origin "refs/pull/$PR/head" || die "fetch PR head"
git merge-base --is-ancestor "$BASE" "$HEAD_SHA" || die "PR does not contain origin/main ${BASE:0:7}; update the branch first"
ci_green "$HEAD_SHA" || die "PR CI on ${HEAD_SHA:0:7} is '$CI_STATE'"
log "PRECHECK_OK base=${BASE:0:7} head=${HEAD_SHA:0:7} prCI=$CI_STATE run=$CI_RUN"

gh pr ready "$PR" --repo "$R" > /dev/null 2>&1
gh pr merge "$PR" --repo "$R" --merge --match-head-commit "$HEAD_SHA" --subject "${SK_MERGE_SUBJECT:-Merge $V}" \
  --body "Approved by Giovanni: '$SK_APPROVAL'. PR #$PR, CI green on ${HEAD_SHA:0:7}." >> "$SK_LOG" 2>&1 || die "merge"
git fetch -q origin main
M=$(git rev-parse origin/main)
P=$(git rev-list --parents -n1 "$M")
log "MERGE=${M:0:7} parents=$(echo "$P" | cut -d' ' -f2 | cut -c1-7),$(echo "$P" | cut -d' ' -f3 | cut -c1-7)"
[ "$P" = "$M $BASE $HEAD_SHA" ] || die "merge parents are not (main, PR head)"
[ "$(git rev-parse "$M^{tree}")" = "$(git rev-parse "$HEAD_SHA^{tree}")" ] || die "merge tree differs from the PR head tree"
log "TREE == PR head tree"
git tag -a "$V" -m "ScoreKeeper $V" ${SK_TAG_NOTE:+-m "$SK_TAG_NOTE"} "$M" || die "tag"
git push -q origin "refs/tags/$V" || die "tag push"
log "TAG $V -> $(git rev-parse --short "$V^{commit}") type=$(git cat-file -t "$V")"
log "MAIN_CI=not run (D-55: main has no push trigger; the merge tree equals the PR head tree that CI run $CI_RUN passed)"
log "PRODUCTION_DEPLOY=not run (deploy/production: $(git ls-remote origin refs/heads/deploy/production | cut -c1-7))"
done_ok
