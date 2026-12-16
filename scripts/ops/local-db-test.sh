#!/usr/bin/env bash
# Run the database tests on a local throw-away Supabase stack, the same checks as CI's `database` job, and write one log.
# For migration, RLS, trigger and database-function work: run it before review or push (cost-discipline.md rule 1).
# Needs Colima (or another Docker engine), the Docker CLI and the Supabase CLI:
#   brew install colima docker supabase/tap/supabase
# Usage: scripts/ops/local-db-test.sh [--contract] [--reset]
#   --contract  also run the real-stack contract tests (tests/cloud/*.test.ts), as CI does after pgTAP
#   --reset     reapply every migration to an empty database first (needed after editing an applied migration)
# Local stack only: it never connects to a hosted project and uses only the stack's built-in development keys.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
sk_init local-db-test
CONTRACT=0; RESET=0
for a in "$@"; do
  case "$a" in
    --contract) CONTRACT=1 ;;
    --reset) RESET=1 ;;
    *) die "unknown option $a (use --contract and/or --reset)" ;;
  esac
done
for t in docker supabase; do
  command -v "$t" >/dev/null 2>&1 || die "$t not found. Install once: brew install colima docker supabase/tap/supabase"
done
if ! docker info >/dev/null 2>&1; then
  command -v colima >/dev/null 2>&1 || die "no Docker engine is running and colima is not installed"
  log "Starting Colima"
  colima start >> "$SK_LOG" 2>&1 || die "colima start failed"
fi
log "Starting the local Supabase stack (applies migrations on first start)"
supabase start >> "$SK_LOG" 2>&1 || die "supabase start failed (see above)"
if [ "$RESET" = 1 ]; then
  log "Resetting: reapplying every migration to an empty database"
  supabase db reset >> "$SK_LOG" 2>&1 || die "supabase db reset failed: a migration does not apply"
fi
node scripts/check-db-conventions.mjs >> "$SK_LOG" 2>&1 || die "database conventions failed"
log "pgTAP"
PGTAP=$(mktemp); trap 'rm -f "$PGTAP"' EXIT
supabase test db > "$PGTAP" 2>&1; RC=$?
# Keep the log short: failing assertions, plan mismatches and the summary only.
grep -E '^not ok|# (Failed|Looks like|Planned)|Result:|Files=|Tests=|ERROR|FATAL' "$PGTAP" | head -60 >> "$SK_LOG"
tail -5 "$PGTAP" >> "$SK_LOG"
[ "$RC" = 0 ] || die "pgTAP failed (first failures above)"
if [ "$CONTRACT" = 1 ]; then
  log "Contract tests against the local stack"
  ENVF=$(mktemp); supabase status -o env 2>/dev/null | grep -E '^[A-Z_]+=' > "$ENVF"
  set -a; . "$ENVF"; set +a; rm -f "$ENVF"
  OUT=$(mktemp)
  SK_SUPABASE_URL="${API_URL:-}" SK_SUPABASE_KEY="${ANON_KEY:-}" SK_SUPABASE_ADMIN_KEY="${SERVICE_ROLE_KEY:-}" \
    SK_SUPABASE_PUBLISHABLE_KEY="${PUBLISHABLE_KEY:-}" \
    node --experimental-strip-types --test tests/cloud/*.test.ts > "$OUT" 2>&1; RC=$?
  grep -E '^not ok|^# (tests|pass|fail)' "$OUT" | head -40 >> "$SK_LOG"
  if [ "$RC" != 0 ]; then
    grep -A12 -m3 '^not ok' "$OUT" >> "$SK_LOG"
    rm -f "$OUT"; die "contract tests failed (first failures above)"
  fi
  rm -f "$OUT"
fi
log "The stack keeps running for the next run; stop it with: supabase stop && colima stop"
done_ok
