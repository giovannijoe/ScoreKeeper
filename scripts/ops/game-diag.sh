#!/usr/bin/env bash
# Read-only troubleshooting of cloud games on the development project: the most recently changed games and, for one game, the
# server's view (plays stored, scorer device and account, authority epoch), which device wrote which plays, every scorer change
# (claim, hand off, take over) from the audit log, the scheduled plan that started it, and app error reports around it.
# Compare it with "Copy report" (Account & sync > Sync details) from each phone: the device ids are the same 8 characters.
# Usage: SK_DEV_DB_URL='<session pooler string>' scripts/ops/game-diag.sh [<game-id-or-prefix>] [--recent N]
#   SK_DEV_DB_URL: Supabase dashboard > Connect > Session pooler (with the database password). Never printed or logged.
#   Runs psql in a container (SK_PSQL_IMAGE, default postgres:17-alpine); starts Colima when no Docker engine is running.
# Changes nothing: one READ ONLY transaction, rolled back (scripts/ops/game-diag.sql). bash 3.2-compatible. Log: game-diag.log.
set -uo pipefail
. "$(dirname "$0")/lib.sh"
sk_init game-diag
GAME=''; RECENT=10
while [ $# -gt 0 ]; do
  case "$1" in
    --recent) [ $# -ge 2 ] || die "--recent needs a number"; RECENT=$2; shift 2 ;;
    -*) die "unknown option $1 (usage: game-diag.sh [<game-id-or-prefix>] [--recent N])" ;;
    *) [ -z "$GAME" ] || die "only one game id or prefix"; GAME=$1; shift ;;
  esac
done
case "$RECENT" in ''|*[!0-9]*) die "--recent must be a whole number from 1 to 100" ;; esac
[ "$RECENT" -ge 1 ] && [ "$RECENT" -le 100 ] || die "--recent must be a whole number from 1 to 100"
if [ -n "$GAME" ]; then
  printf '%s' "$GAME" | grep -Eq '^[A-Za-z0-9._:-]{1,100}$' || die "a game id or prefix uses only letters, digits and . _ : - (at most 100)"
fi
[ -n "${SK_DEV_DB_URL:-}" ] || die "set SK_DEV_DB_URL to the development session-pooler connection string (Supabase dashboard > Connect > Session pooler)"
SK_EFFECTIVE_DB_URL=$SK_DEV_DB_URL node scripts/ops/dev-pooler.mjs > /dev/null 2>&1 \
  || die "SK_DEV_DB_URL is not the development project's session pooler; nothing was queried"
command -v docker > /dev/null 2>&1 || die "docker not found. Install once: brew install colima docker"
if ! docker info > /dev/null 2>&1; then
  command -v colima > /dev/null 2>&1 || die "no Docker engine is running and colima is not installed"
  log "Starting Colima"
  colima start >> "$SK_LOG" 2>&1 || die "colima start failed"
fi
IMAGE=${SK_PSQL_IMAGE:-postgres:17-alpine}
log "QUERY game=${GAME:-none} recent=$RECENT image=$IMAGE (read only)"
# The connection string reaches the container by variable name only, never on a command line or in the log.
PGURL=$SK_DEV_DB_URL docker run --rm -i -e PGURL -e PGCONNECT_TIMEOUT=20 "$IMAGE" \
  sh -c 'exec psql "$PGURL" -X -q -v game="$1" -v recent="$2"' sh "$GAME" "$RECENT" \
  < scripts/ops/game-diag.sql >> "$SK_LOG" 2>&1 || die "query failed (see the log above)"
done_ok
