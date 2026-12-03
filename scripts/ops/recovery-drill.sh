#!/usr/bin/env bash
# v0.9.0 Milestone 5: recovery drill and real recovery (runbook B3) into a NEW, EMPTY Supabase project, from your Mac.
# Works with macOS's bash 3.2. Run from the repository folder:
#   scripts/ops/recovery-drill.sh <scorekeeper-…tar.gz.age> <age identity file>
# It asks for the new project's URL, its publishable key, its session-pooler connection string (not shown while you type) and
# your email. Then it: checks the file, decrypts it into a private temporary folder, checks every game, applies the migrations of
# the commit that made the backup, loads the data, compares every table and every game's head with the backup, and finally asks
# you to sign in with the emailed code to prove your account, teams, roles and historical games came back. The decrypted copy is
# deleted at the end. Needs: age, psql (brew install libpq), supabase CLI, node 22, git.
set -euo pipefail
ARCHIVE=${1:?encrypted backup (.tar.gz.age)}; KEY=${2:?age identity file (your private backup key)}
for t in age psql supabase node git tar; do command -v "$t" >/dev/null || { echo "Missing tool: $t (see docs/cloud/runbook.md, step S1)" >&2; exit 2; }; done
[ -f "$ARCHIVE" ] && [ -f "$KEY" ] || { echo "File not found." >&2; exit 2; }
ROOT=$(git rev-parse --show-toplevel); cd "$ROOT"
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
pass() { echo "  PASS  $1"; }
stop() { echo "STOP  $1" >&2; exit 1; }
T=$(mktemp -d); chmod 700 "$T"
cleanup() { git worktree remove --force "$T/wt" >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT

echo "== The backup file"
if [ -f "$ARCHIVE.sha256" ]; then [ "$(sum "$ARCHIVE")" = "$(cut -d' ' -f1 < "$ARCHIVE.sha256")" ] || stop "the file does not match its .sha256: it is damaged."; pass "checksum matches"; fi
age -d -i "$KEY" -o "$T/b.tar.gz" "$ARCHIVE" || stop "could not decrypt with that key."
tar -C "$T" -xzf "$T/b.tar.gz"; rm -f "$T/b.tar.gz"
D=$(find "$T" -maxdepth 1 -type d -name 'scorekeeper-*' | head -1); [ -n "$D" ] || stop "the archive has no backup folder."
m() { node -e 'const m=require(process.argv[1]); const v=process.argv[2].split(".").reduce((o,k)=>o==null?o:o[k], m); console.log(Array.isArray(v)?v.join(","):v??"")' "$D/manifest.json" "$1"; }
if [ -n "${SK_DRILL_SOURCE_PROJECT_REF:-}" ]; then
  [ "$(m sourceProjectRef)" = "$SK_DRILL_SOURCE_PROJECT_REF" ] && [ "$(m label)" = development ] &&
    [ "$(m workflowRunId)" = "${SK_DRILL_SOURCE_RUN_ID:?}" ] && [ "$(m workflowRunAttempt)" = "${SK_DRILL_SOURCE_RUN_ATTEMPT:?}" ] &&
    [ "$(m status)" = verified ] || stop "decrypted manifest does not match the verified development project/run/attempt."
fi
pass "decrypted $(m name) (status $(m status), made from commit $(m commit | cut -c1-12))"
[ "$(sum "$D/restore.sql")" = "$(m restoreSha256)" ] || stop "restore.sql does not match the manifest."
pass "restore.sql matches the manifest"
if [ "$(m status)" != verified ]; then
  echo "  This backup is labelled $(m status): $(m problems)"; printf '  Type "use it anyway" to continue: '; read -r ans; [ "$ans" = "use it anyway" ] || stop "cancelled."
fi
node --experimental-strip-types --no-warnings scripts/backup/cli.ts check "$D/restore.sql"

echo "== The migrations of the backup's commit"
COMMIT=$(m commit)
git cat-file -e "$COMMIT^{commit}" 2>/dev/null || git fetch --quiet origin || true
git cat-file -e "$COMMIT^{commit}" 2>/dev/null || stop "commit $COMMIT is not in this repository. Run git fetch, or restore from that commit's folder."
git worktree add --quiet --detach "$T/wt" "$COMMIT"
pass "using the migrations of $(echo "$COMMIT" | cut -c1-12) ($(ls "$T/wt/supabase/migrations" | grep -c '\.sql$') files)"

echo "== The new project (Supabase dashboard -> Connect)"
printf '  Project URL (https://<ref>.supabase.co): '; read -r URL
echo "$URL" | grep -Eq '^https://[a-z0-9]{20}\.supabase\.co$' || stop "that is not a project URL."
REF=$(echo "$URL" | sed -E 's|https://([a-z0-9]+)\..*|\1|')
printf '  Publishable key (sb_publishable_…): '; read -r PUBKEY
echo "$PUBKEY" | grep -q '^sb_publishable_' || stop "that is not a publishable key (never use a secret key here)."
printf '  Session-pooler connection string (hidden): '; read -rs DBURL; echo
[ "$REF" != "${SK_DRILL_EXCLUDED_PROJECT:-}" ] || stop "the backup source project cannot also be the drill target."
printf '%s' "$DBURL" | node -e '
  const raw = require("node:fs").readFileSync(0, "utf8"), ref = process.argv[1];
  try {
    const u = new URL(raw);
    if (!/^postgres(?:ql)?:$/.test(u.protocol) || u.username !== `postgres.${ref}` || !u.password ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pooler\.supabase\.com$/.test(u.hostname) || u.port !== "5432" ||
      u.pathname !== "/postgres" || u.search || u.hash || raw.trim() !== raw) process.exit(1);
  } catch { process.exit(1); }
' "$REF" || stop "the pooler username, host, port and database must match the session connection string for project $REF."
printf '  Your email (you will get a sign-in code): '; read -r EMAIL
echo
echo "  This loads the backup into project $REF. It refuses a project that already has users or teams."
printf '  Type exactly "Restore into %s" to continue: ' "$REF"; read -r ans; [ "$ans" = "Restore into $REF" ] || stop "not confirmed. Nothing was changed."

echo "== Restore"
( cd "$T/wt" && SK_TARGET_DB_URL="$DBURL" bash "$ROOT/scripts/backup/restore.sh" "$D/restore.sql" url --apply-migrations )   # this checkout's tools, the backup commit's migrations
echo "== Compare with the backup (every table's rows, every game's version and head hash)"
node --experimental-strip-types --no-warnings scripts/backup/cli.ts expect "$D/restore.sql" | LC_ALL=C sort > "$T/want.txt"
SK_TARGET_DB_URL="$DBURL" bash scripts/ops/expected-sql.sh | LC_ALL=C sort > "$T/got.txt"
if diff -u "$T/want.txt" "$T/got.txt" > "$T/diff.txt"; then pass "$(grep -c '^game ' "$T/want.txt") games and $(grep -vc '^game ' "$T/want.txt") tables identical"; else head -40 "$T/diff.txt"; stop "the restored project differs from the backup."; fi
echo "== Sign in (Auth settings must be done first: runbook S2 — at least the email template with {{ .Token }})"
SK_SUPABASE_URL="$URL" SK_SUPABASE_KEY="$PUBKEY" node --experimental-strip-types --no-warnings scripts/backup/access-check.ts "$D/restore.sql" --email "$EMAIL"
echo
echo "DRILL PASSED: $(m name) restored into $REF on $(date -u +%Y-%m-%dT%H:%MZ). The decrypted copy is being deleted."
