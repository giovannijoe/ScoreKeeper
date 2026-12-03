#!/usr/bin/env bash
# v0.9.0 Milestone 5: copies the encrypted backups from GitHub Actions to a folder outside GitHub (default: Google Drive, through
# Google Drive for desktop), so a durable copy exists after GitHub's 14/90-day retention. Nothing is decrypted; no Google credential
# is needed. Works with macOS's bash 3.2. Run from the repository folder:   scripts/ops/pull-backups.sh [destination-folder]
# Needs: gh (signed in). Safe to run any time: files already copied are skipped; each new file's SHA-256 is checked first.
set -euo pipefail
DEST=${1:-${SK_BACKUP_DIR:-}}
if [ -z "$DEST" ]; then
  for d in "$HOME"/Library/CloudStorage/GoogleDrive-*/"My Drive"; do [ -d "$d" ] && { DEST="$d/ScoreKeeper backups"; break; }; done
fi
[ -n "$DEST" ] || { echo "No destination: pass a folder, or set SK_BACKUP_DIR (Google Drive for desktop not found)." >&2; exit 2; }
mkdir -p "$DEST"
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
echo "Destination: $DEST"
runs=$(gh run list --workflow backup.yml --limit 30 --json databaseId,conclusion,status --jq '.[] | select(.status=="completed") | "\(.databaseId) \(.conclusion)"')
[ -n "$runs" ] || { echo "No completed backup runs found."; exit 0; }
echo "$runs" | while read -r id conclusion; do
  rm -rf "$T/$id"; mkdir -p "$T/$id"
  gh run download "$id" --pattern "scorekeeper-backup-*-$id-attempt-*" --pattern "scorekeeper-backup-*-$id" --dir "$T/$id" >/dev/null 2>&1 || continue   # expired or no artifact
  for f in $(cd "$T/$id" && find . -name '*.tar.gz.age' | sed 's|^\./||'); do
    base=$(basename "$f"); dir=$(dirname "$f")
    if [ -f "$DEST/$base" ]; then continue; fi
    want=$(cut -d' ' -f1 < "$T/$id/$dir/$base.sha256")
    [ "$(sum "$T/$id/$f")" = "$want" ] || { echo "  SKIPPED $base: checksum does not match (run $id)"; continue; }
    cp "$T/$id/$f" "$T/$id/$dir/$base.sha256" "$DEST/"
    m="$T/$id/$dir/${base%.tar.gz.age}.manifest.json"; [ -f "$m" ] && cp "$m" "$DEST/"
    st=$(cat "$T/$id/$dir/STATUS" 2>/dev/null || echo unknown)
    echo "  copied $base ($st, artifact $dir; run $id latest conclusion: $conclusion)"
  done
done
echo
echo "Newest backup per project in $DEST:"
for label in production development; do
  newest=$(ls -1 "$DEST" 2>/dev/null | grep -E "^scorekeeper-$label-[0-9]{8}T[0-9]{6}Z\.tar\.gz\.age$" | sort | tail -1 || true)
  if [ -z "$newest" ]; then echo "  $label: none"; continue; fi
  ts=$(echo "$newest" | sed -E 's/.*-([0-9]{8})T.*/\1/')
  echo "  $label: $newest"
  if [ "$label" = production ]; then
    today=$(date -u +%Y%m%d); age_days=$(( ( $(date -u -j -f %Y%m%d "$today" +%s 2>/dev/null || date -u -d "$today" +%s) - $(date -u -j -f %Y%m%d "$ts" +%s 2>/dev/null || date -u -d "$ts" +%s) ) / 86400 ))
    [ "$age_days" -le 8 ] || echo "  WARNING: the newest production backup is $age_days days old. Check the backup workflow (is the project paused?)."
  fi
done
