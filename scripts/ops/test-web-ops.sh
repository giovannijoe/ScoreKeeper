#!/usr/bin/env bash
# Tests for web-bootstrap.sh and web-gh.sh (#145). Uses a fake gh, so no network or token is needed.
# Usage: bash scripts/ops/test-web-ops.sh   (bash 3.2 and jq; CI validate job)
set -uo pipefail
cd "$(dirname "$0")" || exit 1
OPS=$PWD
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cat > "$T/bin/gh" << 'EOF'
#!/usr/bin/env bash
{
  printf 'CALL'
  printf ' <%s>' "$@"
  printf '\n'
} >> "${SK_FAKE_GH_LOG:?}"
[ "${SK_FAKE_FAIL:-0}" = 1 ] && { echo 'fake gh failure' >&2; exit 1; }
filter='.'; method=GET; endpoint=''; prev=''
for a in "$@"; do
  [ "$prev" = --jq ] && filter=$a
  [ "$prev" = --method ] && method=$a
  case "$a" in repos/*) endpoint=$a ;; esac
  prev=$a
done
case "$method $endpoint" in
  'GET repos/giovannijoe/ScoreKeeper/issues/145')
    data='{"number":145,"title":"Web readiness","state":"open","labels":[{"name":"area:ci"}],"milestone":{"title":"v1.3.x"},"body":"Issue body"}' ;;
  'GET repos/giovannijoe/ScoreKeeper/issues/145/comments')
    data='[{"user":{"login":"tester"},"created_at":"2027-01-02T00:00:00Z","html_url":"https://example.test/comment","body":"Handoff body"}]' ;;
  'POST repos/giovannijoe/ScoreKeeper/issues/145/comments')
    data='{"html_url":"https://example.test/issues/145#issuecomment-1"}' ;;
  'GET repos/giovannijoe/ScoreKeeper/pulls')
    if [ "${SK_FAKE_EXISTING_PR:-0}" = 1 ]; then data='[{"html_url":"https://example.test/pull/9"}]'; else data='[]'; fi ;;
  'POST repos/giovannijoe/ScoreKeeper/pulls')
    data='{"html_url":"https://example.test/pull/10"}' ;;
  'POST repos/giovannijoe/ScoreKeeper/actions/workflows/ci.yml/dispatches')
    data='' ;;
  *) echo "fake gh: unexpected call: $*" >&2; exit 2 ;;
esac
printf '%s' "$data" | jq -r "$filter"
EOF
chmod +x "$T/bin/gh"
export PATH="$T/bin:$PATH"
export SK_FAKE_GH_LOG="$T/gh-calls.log"
export SK_LOG_DIR="$T/logs"
: > "$SK_FAKE_GH_LOG"
FAILS=0; N=0
check() { # check <name> <expected> <actual>
  N=$((N + 1))
  if [ "$2" = "$3" ]; then echo "ok $N - $1"; else echo "not ok $N - $1: expected '$2', got '$3'"; FAILS=$((FAILS + 1)); fi
}
code() { "$@" > "$T/out" 2>&1; echo $?; }

check 'web-gh requires a command' 2 "$(code bash ./web-gh.sh)"
check 'web-gh rejects a non-numeric issue' 2 "$(code bash ./web-gh.sh issue-view abc)"
: > "$SK_FAKE_GH_LOG"
R=$(bash ./web-gh.sh issue-view 145 2>&1); S=$?
check 'issue-view succeeds' 0 "$S"
check 'issue-view prints the issue and comments' '1 1 1' \
  "$(printf '%s' "$R" | grep -c 'Web readiness') $(printf '%s' "$R" | grep -c 'Handoff body') $(printf '%s' "$R" | grep -c 'area:ci')"
check 'issue-view uses the issue and comments REST endpoints' 2 "$(grep -c 'repos/giovannijoe/ScoreKeeper/issues/145' "$SK_FAKE_GH_LOG")"

printf 'Handoff with "quotes" and\ntwo lines\n' > "$T/body.md"
R=$(bash ./web-gh.sh issue-comment 145 --body-file "$T/body.md" 2>&1); S=$?
check 'issue-comment succeeds' 0 "$S"
check 'issue-comment prints the new comment URL' 'https://example.test/issues/145#issuecomment-1' "$(printf '%s\n' "$R" | grep -o 'https://example.test[^ ]*')"
check 'issue-comment posts to the comments endpoint' 1 "$(grep -c -- '<--method> <POST> <repos/giovannijoe/ScoreKeeper/issues/145/comments>' "$SK_FAKE_GH_LOG")"
check 'the multiline body reaches gh as one argument' 1 "$(grep -c 'two lines' "$SK_FAKE_GH_LOG")"
check 'issue-comment rejects a missing body file' 2 "$(code bash ./web-gh.sh issue-comment 145 --body-file "$T/nope.md")"
: > "$T/empty.md"
check 'issue-comment rejects an empty body' 2 "$(code bash ./web-gh.sh issue-comment 145 --body-file "$T/empty.md")"

R=$(SK_FAKE_EXISTING_PR=1 bash ./web-gh.sh pr-open --title 'Web tooling' --head tooling/web --base feature/v1.3.x 2>&1); S=$?
check 'pr-open returns an existing PR without creating another' '0 https://example.test/pull/9' "$S $(printf '%s\n' "$R" | grep -o 'https://example.test[^ ]*')"
BEFORE=$(grep -c -- '--method <POST>' "$SK_FAKE_GH_LOG")
R=$(SK_FAKE_EXISTING_PR=1 bash ./web-gh.sh pr-open --title 'Web tooling' --head tooling/web --base feature/v1.3.x > /dev/null 2>&1)
AFTER=$(grep -c -- '--method <POST>' "$SK_FAKE_GH_LOG")
check 'an existing PR causes no POST' "$BEFORE" "$AFTER"
R=$(SK_FAKE_EXISTING_PR=0 bash ./web-gh.sh pr-open --title 'Web tooling' --head tooling/web --base feature/v1.3.x --body-file "$T/body.md" 2>&1); S=$?
check 'pr-open creates a draft PR' '0 https://example.test/pull/10' "$S $(printf '%s\n' "$R" | grep -o 'https://example.test[^ ]*')"
check 'the PR is a draft by default' 1 "$(grep -c -- '<draft=true>' "$SK_FAKE_GH_LOG")"
check 'pr-open requires a title' 2 "$(code bash ./web-gh.sh pr-open --head tooling/web)"
check 'pr-open needs a branch when none can be detected' 2 "$(cd "$T" && PATH="$T/bin:$PATH" SK_LOG_DIR="$T/logs" bash "$OPS/web-gh.sh" pr-open --title 'No head' >/dev/null 2>&1; echo $?)"

R=$(bash ./web-gh.sh ci-dispatch --ref v1.3.3 2>&1); S=$?
check 'ci-dispatch succeeds' 0 "$S"
check 'ci-dispatch uses the workflow REST endpoint' 1 "$(grep -c -- '<--method> <POST> <repos/giovannijoe/ScoreKeeper/actions/workflows/ci.yml/dispatches>' "$SK_FAKE_GH_LOG")"
check 'ci-dispatch names the wait script' 1 "$(printf '%s' "$R" | grep -c 'scripts/ops/ci-status.sh')"
check 'ci-dispatch rejects an unsafe workflow name' 2 "$(code bash ./web-gh.sh ci-dispatch --ref v1.3.3 --workflow '../secret.yml')"

: > "$SK_FAKE_GH_LOG"
check 'a gh API failure is reported' 1 "$(SK_FAKE_FAIL=1 code bash ./web-gh.sh issue-view 145)"
check 'a failed call is logged without a token' 1 "$(grep -c 'STOP issue #145 not readable' "$SK_LOG_DIR/web-gh.log")"

check 'web-bootstrap rejects an unknown argument' 2 "$(code bash ./web-bootstrap.sh --bogus)"
R=$(bash ./web-bootstrap.sh 2>&1); S=$?
check 'web-bootstrap finds Node 22' 0 "$S"
check 'web-bootstrap selects a supported Node 22' 1 "$(printf '%s' "$R" | grep -cE 'Node v22\.[0-9]+\.[0-9]+ active')"
check 'web-bootstrap writes its log' 1 "$(grep -c 'node v22\.' "$SK_LOG_DIR/web-bootstrap.log")"
R=$(bash -c 'source ./web-bootstrap.sh > /dev/null && node --version' 2>&1); S=$?
check 'sourcing web-bootstrap puts Node 22 on PATH' '0 v22.' "$S ${R%%.*}."

# An nvm-style installation must be found at <version>/bin, and an npm failure must fail the bootstrap.
mkdir -p "$T/fakehome/.nvm/versions/node/v22.99.0/bin"
cat > "$T/fakehome/.nvm/versions/node/v22.99.0/bin/node" << 'EOF'
#!/usr/bin/env bash
if [ "${1:-}" = -p ]; then echo '22.99.0'; else echo 'v22.99.0'; fi
EOF
cat > "$T/fakehome/.nvm/versions/node/v22.99.0/bin/npm" << 'EOF'
#!/usr/bin/env bash
if [ "${1:-}" = --version ]; then echo '10.99.0'; exit 0; fi
exit 42
EOF
chmod +x "$T/fakehome/.nvm/versions/node/v22.99.0/bin/node" "$T/fakehome/.nvm/versions/node/v22.99.0/bin/npm"
R=$(HOME="$T/fakehome" NVM_DIR="$T/fakehome/.nvm" SK_WEB_SKIP_GH_CHECK=1 bash ./web-bootstrap.sh 2>&1); S=$?
check 'web-bootstrap finds an nvm-style Node 22' '0 v22.99.0' "$S $(printf '%s\n' "$R" | grep -o 'Node v22\.[0-9.]* active' | head -1 | grep -o 'v22\.[0-9.]*')"
check 'web-bootstrap prints tool availability' 1 "$(printf '%s' "$R" | grep -c '^gh ')"
R=$(HOME="$T/fakehome" NVM_DIR="$T/fakehome/.nvm" SK_WEB_SKIP_GH_CHECK=1 bash ./web-bootstrap.sh --install 2>&1); S=$?
check 'web-bootstrap fails when npm ci fails' 1 "$S"
check 'web-bootstrap reports the npm failure' 1 "$(printf '%s' "$R" | grep -c 'STOP npm ci failed')"
check 'web-bootstrap does not call a failed install passed' 0 "$(printf '%s' "$R" | grep -c 'npm ci passed')"

echo "$N tests, $FAILS failed"
[ "$FAILS" -eq 0 ]
