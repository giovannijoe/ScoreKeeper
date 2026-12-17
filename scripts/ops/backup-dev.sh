#!/usr/bin/env bash
# v0.9.6: take one development backup through the encrypted, restore-tested backup.yml workflow, then copy it outside GitHub
# with pull-backups.sh. Fails unless the newest development backup in the destination is verified. Changes no branch.
# Usage: scripts/ops/backup-dev.sh [destination-folder]     (same destination rules as pull-backups.sh)
set -uo pipefail
. "$(dirname "$0")/lib.sh"
sk_init backup-dev

SINCE=$(date -u +%Y-%m-%dT%H:%M:%SZ)
git fetch -q origin main || die "fetch origin main"
MAIN=$(git rev-parse origin/main)
log "MAIN=${MAIN:0:7}"
gh workflow run backup.yml --repo "$R" --ref main -f target=development || die "dispatch backup.yml (target=development)"
ID=$(find_run backup.yml "$MAIN" "$SINCE") || die "no backup run found for ${MAIN:0:7}"
wait_run "$ID" BACKUP || die "backup workflow failed (run $ID)"

T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
bash scripts/ops/pull-backups.sh "$@" > "$T/pull.log" 2>&1; RC=$?
sed 's/^/  /' "$T/pull.log" | head -80 >> "$SK_LOG"
[ "$RC" -eq 0 ] || die "pull-backups.sh failed ($RC)"
DEST=$(sed -n 's/^Destination: //p' "$T/pull.log" | head -1)
[ -n "$DEST" ] && [ -d "$DEST" ] || die "cannot determine the backup destination"

NEWEST=$(ls -1 "$DEST" | grep -E '^scorekeeper-development-[0-9]{8}T[0-9]{6}Z\.tar\.gz\.age$' | sort | tail -1 || true)
[ -n "$NEWEST" ] || die "no development backup in $DEST"
BASE=${NEWEST%.tar.gz.age}
MANIFEST="$DEST/$BASE.manifest.json"
[ -f "$MANIFEST" ] || die "$NEWEST has no manifest"
STATUS=$(sed -n 's/.*"status": *"\([^"]*\)".*/\1/p' "$MANIFEST" | head -1)
RUNID=$(sed -n 's/.*"workflowRunId": *\([0-9][0-9]*\).*/\1/p' "$MANIFEST" | head -1)
CREATED=$(sed -n 's/.*"createdAt": *"\([^"]*\)".*/\1/p' "$MANIFEST" | head -1)
[ "$STATUS" = verified ] || die "development backup $NEWEST is ${STATUS:-unknown}, not verified"
[ -z "$RUNID" ] || [ "$RUNID" = "$ID" ] || die "newest development backup $NEWEST is from run $RUNID, not $ID"
if command -v sha256sum >/dev/null; then GOT=$(sha256sum "$DEST/$NEWEST" | cut -d' ' -f1); else GOT=$(shasum -a 256 "$DEST/$NEWEST" | cut -d' ' -f1); fi
WANT=$(cut -d' ' -f1 < "$DEST/$NEWEST.sha256" 2>/dev/null || true)
[ -n "$WANT" ] && [ "$GOT" = "$WANT" ] || die "checksum mismatch for $NEWEST in $DEST"
log "DEVELOPMENT_BACKUP=$NEWEST"
log "BACKUP_DATE=${CREATED:-$BASE}"
log "DESTINATION=$DEST"
log "RESTORE_CHECK=$STATUS (run $ID)"
log "SHA256_OK=$GOT"
done_ok