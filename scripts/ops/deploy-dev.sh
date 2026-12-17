#!/usr/bin/env bash
# Deliver the current branch head to deploy/development as a normal fast-forward push (never a force push), then wait for
# deploy.yml (migrations first, then the site) and log its outcome. Stops if deploy/development has commits the branch lacks.
# deploy/development hosts the pilot site real teams use: this script is the only way to deploy it, and it deploys only a
# commit whose newest CI run passed with every job (a draft PR's skipped run does not count).
# Usage: scripts/ops/deploy-dev.sh     (on the release branch, clean worktree matching origin, PR CI green)
set -uo pipefail
. "$(dirname "$0")/lib.sh"
sk_init deploy-dev
BR=$(git rev-parse --abbrev-ref HEAD)
require_synced "$BR"
git fetch -q origin deploy/development || die "fetch deploy/development"
HEAD_SHA=$(git rev-parse HEAD); DEV=$(git rev-parse origin/deploy/development)
log "BRANCH=$BR HEAD=${HEAD_SHA:0:7} DEPLOY_DEV_BEFORE=${DEV:0:7}"
ci_green "$HEAD_SHA" || die "CI on ${HEAD_SHA:0:7} is '$CI_STATE', not success (mark the pull request ready for review, or run ci.yml by hand)"
log "CI_OK run=$CI_RUN"
if ! git merge-base --is-ancestor "$DEV" "$HEAD_SHA"; then
  log "DEV_ONLY_COMMITS:"; git log --oneline "$HEAD_SHA..$DEV" | head -20 >> "$SK_LOG"
  die "deploy/development is not an ancestor of $BR; a merge or force would be needed. Not pushing"
fi
log "FAST_FORWARD_OK commits=$(git rev-list --count "$DEV..$HEAD_SHA")"
git push -q origin "$HEAD_SHA:refs/heads/deploy/development" 2>> "$SK_LOG" || die "push deploy/development"
log "PUSHED deploy/development=${HEAD_SHA:0:7}"
ID=$(find_run deploy.yml "$HEAD_SHA") || die "no deploy run found"
OK=0; wait_run "$ID" DEPLOY || OK=1
gh run view "$ID" --repo "$R" --log 2> /dev/null \
  | grep -E 'Pending migrations|Applying migration|Remote database is up to date|bootstrap applied|Deployed|pages\.dev|Live check' \
  | grep -v -E 'postgres(ql)?://|password' | cut -f3- | sed -E "s/^[0-9T:.-]+Z //" | cut -c1-200 | head -30 >> "$SK_LOG"
done_ok; exit $OK
