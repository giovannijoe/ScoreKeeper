#!/usr/bin/env bash
# v0.9.0 Milestone 5: one encrypted, restore-tested database backup (runbook path A). Run from the repository root by
# .github/workflows/backup.yml (a hosted project) and by CI's backup job (the local test stack, with a throw-away key).
#
#   scripts/backup/backup.sh <source> <label> <out-dir>
#     source   "local" (the local Supabase stack) or a Postgres connection string in $SK_SOURCE_DB_URL when source is "url"
#     label    development | production | ci
#   Needs: supabase CLI (with Docker), psql, age, node 22. A local Supabase stack must be running: it is the restore target.
#   Recipients: $SK_BACKUP_AGE_RECIPIENTS (one or more age1… public keys). With label "ci" a throw-away key is made instead.
#
# Steps: dump (data and schema) -> keep what a restore needs -> check every game -> restore into the local stack -> the restored
# database must hold exactly the same rows -> sign in as restored users and check access -> package -> encrypt -> prove the
# encrypted file decrypts to the same bytes. The archive is ALWAYS kept, labelled verified or UNVERIFIED; any failed check makes
# this script exit non-zero afterwards (GitHub then emails the owner).
set -euo pipefail
SRC=${1:?source: local or url}; LABEL=${2:?label}; OUT=${3:?out dir}
SCHEMAS=auth,public,private,supabase_migrations
here=$(cd "$(dirname "$0")" && pwd); root=$(cd "$here/../.." && pwd); cd "$root"
SOURCE_PROJECT_REF=
if [ "$LABEL" = development ]; then
  [ "$SRC" = url ] || { echo 'Development backup must use its pinned session pooler.' >&2; exit 2; }
  SOURCE_PROJECT_REF=$(SK_EFFECTIVE_DB_URL="${SK_SOURCE_DB_URL:-}" node scripts/ops/dev-pooler.mjs)
fi
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
mkdir -p "$OUT"
CLI=(node --experimental-strip-types --no-warnings scripts/backup/cli.ts)
STAMP=$(date -u +%Y%m%dT%H%M%SZ); NAME="scorekeeper-$LABEL-$STAMP"
verified=true; notes=()
note() { notes+=("$1"); echo "!!  $1"; verified=false; }
step() { echo; echo "== $1"; }

[ -n "${SK_BACKUP_AGE_RECIPIENTS:-}" ] || [ "$LABEL" = ci ] || { echo "SK_BACKUP_AGE_RECIPIENTS is not set: refusing to make an unencrypted backup." >&2; exit 2; }
for t in supabase psql age age-keygen node; do command -v "$t" >/dev/null || { echo "Missing tool: $t" >&2; exit 2; }; done

step "Dump ($SRC; schemas $SCHEMAS)"
if [ "$SRC" = local ]; then dump=(supabase db dump --local); else : "${SK_SOURCE_DB_URL:?SK_SOURCE_DB_URL is required}"; dump=(supabase db dump --db-url "$SK_SOURCE_DB_URL"); fi
"${dump[@]}" --data-only --use-copy --schema "$SCHEMAS" -f "$W/data.sql"
"${dump[@]}" --schema public,private -f "$W/schema.sql"
echo "data $(wc -c < "$W/data.sql") bytes, schema $(wc -c < "$W/schema.sql") bytes"

step "Restore file and migrations"
"${CLI[@]}" filter "$W/data.sql" "$W/restore.sql"
"${CLI[@]}" migrations "$W/data.sql" supabase/migrations | tee "$W/migrations.txt" || note "the database's migrations do not match this commit"
rm -f "$W/data.sql"   # it also holds sessions and refresh tokens, which a restore never needs

step "Check every game (replay, hash chain), members and owners"
"${CLI[@]}" check "$W/restore.sql" "$W/summary.json" || note "the backup's own check failed"

step "Restore into the local test stack"
if bash scripts/backup/restore.sh "$W/restore.sql" local --test-stack; then
  supabase db dump --local --data-only --use-copy --schema "$SCHEMAS" -f "$W/restored.sql"
  "${CLI[@]}" compare "$W/restore.sql" "$W/restored.sql" || note "the restored database differs from the backup"
  step "Sign in as restored users: same ids, same teams and roles, all games, no cross-team access"
  eval "$(supabase status -o env 2>/dev/null | grep -E '^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=')"
  SK_SUPABASE_URL="$API_URL" SK_SUPABASE_KEY="$ANON_KEY" SK_SUPABASE_ADMIN_KEY="$SERVICE_ROLE_KEY" \
    node --experimental-strip-types --no-warnings scripts/backup/access-check.ts "$W/restore.sql" || note "the access check after the restore failed"
else
  note "the restore into the local stack failed"
fi

step "Package and encrypt"
COMMIT=$(git rev-parse HEAD 2>/dev/null || echo unknown)
MIGS=$(sed -n 's/^MIGRATIONS=//p' "$W/migrations.txt" 2>/dev/null || true)
SHA=$(sha256sum "$W/restore.sql" | cut -d' ' -f1)
# The manifest holds counts and hashes only: no names, emails or plays. It is stored inside the archive and next to it.
manifest() {
  STATUS=$([ "$verified" = true ] && echo verified || echo UNVERIFIED) NOTES="$(printf '%s\n' "${notes[@]+"${notes[@]}"}")" \
  NAME="$NAME" LABEL="$LABEL" COMMIT="$COMMIT" MIGS="$MIGS" SHA="$SHA" SUMMARY="$W/summary.json" SOURCE_PROJECT_REF="$SOURCE_PROJECT_REF" node -e '
    const fs = require("fs"), e = process.env;
    let contents = null; try { contents = JSON.parse(fs.readFileSync(e.SUMMARY, "utf8")); } catch {}
    const runNumber = s => /^[1-9][0-9]*$/.test(s ?? "") && Number.isSafeInteger(Number(s)) ? Number(s) : null;
    fs.writeFileSync(process.argv[1], JSON.stringify({ format: "scorekeeper-backup-1", name: e.NAME, label: e.LABEL, status: e.STATUS,
      createdAt: new Date().toISOString(), commit: e.COMMIT, sourceProjectRef: e.SOURCE_PROJECT_REF || null,
      workflowRunId: runNumber(e.GITHUB_RUN_ID), workflowRunAttempt: runNumber(e.GITHUB_RUN_ATTEMPT), migrations: e.MIGS ? e.MIGS.split(",") : null, restoreSha256: e.SHA,
      contents, problems: e.NOTES.split("\n").filter(Boolean),
      restore: "docs/cloud/runbook.md, B3: a new project with the migrations of this commit, then scripts/backup/restore.sh" }, null, 2) + "\n");
  ' "$1"
}
mkdir -p "$W/$NAME"; cp "$W/restore.sql" "$W/schema.sql" "$W/$NAME/"
manifest "$W/$NAME/manifest.json"
tar -C "$W" -czf "$W/$NAME.tar.gz" "$NAME"
age-keygen -o "$W/probe.key" 2>/dev/null; PROBE=$(age-keygen -y "$W/probe.key")
RECIPIENTS=()
if [ "$LABEL" = ci ] && [ -z "${SK_BACKUP_AGE_RECIPIENTS:-}" ]; then
  age-keygen -o "$OUT/ci-throwaway.key" 2>/dev/null; RECIPIENTS+=(-r "$(age-keygen -y "$OUT/ci-throwaway.key")")   # CI only: no real key exists there
fi
for r in ${SK_BACKUP_AGE_RECIPIENTS:-}; do RECIPIENTS+=(-r "$r"); done
age "${RECIPIENTS[@]}" -r "$PROBE" -o "$OUT/$NAME.tar.gz.age" "$W/$NAME.tar.gz"
age -d -i "$W/probe.key" -o "$W/probe.tar.gz" "$OUT/$NAME.tar.gz.age"
[ "$(sha256sum < "$W/probe.tar.gz")" = "$(sha256sum < "$W/$NAME.tar.gz")" ] || note "the encrypted file does not decrypt to the same bytes"
rm -f "$W/probe.key" "$W/probe.tar.gz"   # the probe key never leaves this run
manifest "$OUT/$NAME.manifest.json"
(cd "$OUT" && sha256sum "$NAME.tar.gz.age" > "$NAME.tar.gz.age.sha256")
STATUS=$([ "$verified" = true ] && echo verified || echo UNVERIFIED); echo "$STATUS" > "$OUT/STATUS"; echo "$NAME" > "$OUT/NAME"
echo; echo "Backup $NAME: $STATUS"; ls -l "$OUT"
[ "$verified" = true ] || { echo 'Problems:'; printf '  - %s\n' "${notes[@]}"; exit 1; }
