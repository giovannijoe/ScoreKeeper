#!/usr/bin/env bash
# web-bootstrap.sh [--install]: select Node 22 for a Kiro Web session and check the development toolchain (#145).
# Source it to put Node 22 on this shell's PATH:
#   source scripts/ops/web-bootstrap.sh [--install]
# Or run it to check the tools and print the export line:
#   scripts/ops/web-bootstrap.sh [--install]
# --install also runs npm ci. It never installs system software, Docker or the Supabase CLI.
# Writes ${SK_LOG_DIR:-/tmp/sk-ops}/web-bootstrap.log. bash 3.2-compatible.
set -u
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

usage() { echo 'usage: web-bootstrap.sh [--install]' >&2; exit 2; }
INSTALL=0
while [ $# -gt 0 ]; do
  case "$1" in
    --install) INSTALL=1; shift ;;
    -h|--help) usage ;;
    *) echo "unknown argument: $1" >&2; usage ;;
  esac
done

# version_number <x.y.z>: a comparable integer, so 22.9.0 sorts below 22.13.0.
version_number() {
  _v=${1#v}; _major=${_v%%.*}; _rest=${_v#*.}; _minor=${_rest%%.*}; _patch=${_rest#*.}; _patch=${_patch%%.*}
  case "$_major$_minor$_patch" in *[!0-9]*) return 1 ;; esac
  echo $((_major * 1000000 + _minor * 1000 + _patch))
}

# find_node22: print the bin directory of the newest installed Node 22 at or above package.json's minimum.
find_node22() {
  _best=''; _best_n=0
  set -- "$@" "$HOME/.nvm/versions/node"/v22.*/bin /root/.nvm/versions/node/v22.*/bin
  if [ -n "${NVM_DIR:-}" ]; then set -- "$@" "$NVM_DIR/versions/node"/v22.*/bin; fi
  if command -v node > /dev/null 2>&1; then set -- "$@" "$(dirname "$(command -v node)")"; fi
  for _dir in "$@"; do
    [ -x "$_dir/node" ] || continue
    _v=$("$_dir/node" -p 'process.versions.node' 2> /dev/null) || continue
    _n=$(version_number "$_v") || continue
    if [ "$_n" -ge 22013000 ] && [ $((_n / 1000000)) -eq 22 ] && [ "$_n" -gt "$_best_n" ]; then
      _best=$_dir; _best_n=$_n
    fi
  done
  [ -n "$_best" ] || return 1
  printf '%s\n' "$_best"
}

main() {
  NODE22_BIN=$(find_node22) || {
    echo 'STOP Node 22 (>=22.13.0) is not installed. Install it through nvm; do not change system software here.' >&2
    return 1
  }
  PATH="$NODE22_BIN:$PATH"; export PATH
  export SK_NODE22_BIN="$NODE22_BIN"
  hash -r 2> /dev/null || true
  _node=$(node --version)
  _npm=$(npm --version 2> /dev/null) || { echo 'STOP npm is not available' >&2; return 1; }
  sk_init web-bootstrap > /dev/null
  log "node $_node $NODE22_BIN"
  log "npm $_npm"
  printf 'Node %s active (%s)\n' "$_node" "$NODE22_BIN"
  printf 'npm %s\n' "$_npm"
  if [ "$INSTALL" -eq 1 ]; then
    _npm_log="${SK_LOG%.log}-npm-ci.log"
    if npm ci > "$_npm_log" 2>&1; then
      cat "$_npm_log"; cat "$_npm_log" >> "$SK_LOG"
      log 'npm ci passed'
    else
      _npm_status=$?
      cat "$_npm_log"; cat "$_npm_log" >> "$SK_LOG"
      log "STOP npm ci failed (exit $_npm_status)"
      echo "STOP npm ci failed (exit $_npm_status)" >&2
      return 1
    fi
  fi
  for _tool in git gh docker supabase; do
    if command -v "$_tool" > /dev/null 2>&1; then
      _path=$(command -v "$_tool")
      log "$_tool: $_path"
      printf '%-8s %s\n' "$_tool" "$_path"
    else
      log "$_tool: not found"
      printf '%-8s not found\n' "$_tool"
    fi
  done
  if [ "${SK_WEB_SKIP_GH_CHECK:-0}" = 1 ]; then
    log 'GitHub API check skipped (SK_WEB_SKIP_GH_CHECK=1)'
  elif command -v gh > /dev/null 2>&1; then
    if _repo=$(gh api "repos/$R" --jq '.full_name' 2> /dev/null); then
      log "GitHub API OK: $_repo"
      printf 'GitHub  API OK (%s)\n' "$_repo"
    else
      log 'GitHub API unavailable or unauthenticated'
      printf 'GitHub  API unavailable (GraphQL-free REST probe failed)\n'
    fi
  fi
  if [ -n "${BASH_SOURCE[0]}" ] && [ "${BASH_SOURCE[0]}" != "$0" ]; then
    echo 'Node 22 is active in this shell.'
  else
    printf 'For this shell: export PATH="%s:$PATH"\n' "$NODE22_BIN"
  fi
  printf 'Log: %s\n' "$SK_LOG"
  return 0
}

if [ "${BASH_SOURCE[0]}" != "$0" ]; then
  main "$@" || return $?
else
  main "$@"
  exit $?
fi
