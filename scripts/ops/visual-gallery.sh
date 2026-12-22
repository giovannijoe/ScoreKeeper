#!/usr/bin/env bash
# Download one CI run's visual diagnostics and write a single HTML page with every differing screenshot: baseline
# (expected), this branch (actual) and the diff side by side, sorted by screen so both phone sizes sit together. For
# Giovanni's review before "Approve vX.Y.Z visual differences". Read-only: changes nothing in the repository.
# Usage: scripts/ops/visual-gallery.sh <ci-run-id>
#   Writes ${SK_LOG_DIR:-/tmp/sk-ops}/visual-<ci-run-id>/gallery.html and opens it (set SK_NO_OPEN=1 to skip opening).
set -uo pipefail
. "$(dirname "$0")/lib.sh"
sk_init visual-gallery
ID=${1:-}
case "$ID" in ''|*[!0-9]*) die "usage: visual-gallery.sh <ci-run-id> (a numeric run id, e.g. from ci-status.log)" ;; esac
D=${SK_LOG_DIR:-/tmp/sk-ops}/visual-$ID
rm -rf "$D" && mkdir -p "$D" || die "cannot prepare $D"
log "RUN=$ID https://github.com/$R/actions/runs/$ID"
gh run download "$ID" --repo "$R" --name visual-regression-diagnostics --dir "$D" > /dev/null 2>&1 \
  || die "no visual-regression-diagnostics artifact for run $ID (expired after 14 days, or the visual job passed): a publishing problem, not a test result"
esc() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g'; }
figure() { # figure <caption> <path relative to $D>
  [ -f "$D/$2" ] || return 0
  _p=$(esc "$2")
  printf '<figure><figcaption>%s</figcaption><a href="%s"><img src="%s" loading="lazy" alt="%s"></a></figure>' "$1" "$_p" "$_p" "$1"
}
LIST=$(cd "$D" && find test-results -name '*-actual.png' | while read -r f; do
  printf '%s\t%s\n' "$(basename "$f" -actual.png)" "$f"; done | sort)
N=0; BODY=''
while IFS="$(printf '\t')" read -r name actual; do
  [ -n "$name" ] || continue
  dir=$(dirname "$actual"); vp=$(basename "$dir" | grep -o 'visual-[0-9x]*$')
  N=$((N + 1))
  BODY="$BODY<section><h2>$(esc "$name") · ${vp#visual-}</h2><div class=\"row\">"
  BODY="$BODY$(figure 'Baseline (expected)' "$dir/$name-expected.png")$(figure 'This branch (actual)' "$actual")$(figure 'Diff' "$dir/$name-diff.png")</div></section>"
  log "  $vp/$name.png"
done << EOF
$LIST
EOF
[ "$N" -gt 0 ] || die "the artifact for run $ID holds no differing screenshots"
G=$D/gallery.html
{
  printf '<!doctype html><html lang="en"><meta charset="utf-8"><title>Visual differences · run %s</title>\n' "$ID"
  printf '<style>body{font:14px system-ui,sans-serif;margin:16px}section{border-top:1px solid #ccc;padding:8px 0}'
  printf '.row{display:flex;gap:12px;align-items:flex-start;overflow-x:auto}figure{margin:0}figcaption{font-weight:600;margin-bottom:4px}'
  printf 'img{width:300px;border:1px solid #ddd}</style>\n'
  printf '<h1>Visual differences · CI run %s · %s screenshots</h1>\n%s\n</html>\n' "$ID" "$N" "$BODY"
} > "$G" || die "cannot write $G"
log "SCREENSHOTS=$N"
log "GALLERY=$G"
[ -n "${SK_NO_OPEN:-}" ] || ! command -v open > /dev/null 2>&1 || open "$G"
done_ok
