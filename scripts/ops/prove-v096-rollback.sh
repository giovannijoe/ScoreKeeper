#!/usr/bin/env bash
# v0.9.6: prove that the manual rollback restores v0.9.5 schema and behaviour on the throw-away
# local Supabase stack. CI database job only (after the cloud contract tests, before `supabase db reset`):
#   bash scripts/ops/prove-v096-rollback.sh
#
# Saves the v0.9.6 pgTAP directory, replaces it with the complete v0.9.5 tagged test directory
# (01_privileges and 09_v095_scheduling_admin are the expected old inventory/behaviour), applies
# supabase/rollback/v096_rollback.sql with psql, runs `supabase test db`, and restores the v0.9.6
# tests through the EXIT trap. Writes ${SK_LOG_DIR:-/tmp/sk-ops}/prove-v096-rollback.log.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

LOG_DIR="${SK_LOG_DIR:-/tmp/sk-ops}"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/prove-v096-rollback.log"
exec > >(tee "$LOG_FILE") 2>&1

TEST_DIR="$ROOT/supabase/tests/database"
MIGRATIONS="$ROOT/supabase/migrations"
LAST_V096_MIGRATION=20261216000100
ROLLBACK="$ROOT/supabase/rollback/v096_rollback.sql"
TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/v096-rollback-tests.XXXXXX")"

echo "START prove-v096-rollback $(date -u +%Y-%m-%dT%H:%M:%SZ) head=$(git rev-parse --short HEAD)"

# Save the v0.9.6 tests before the trap is armed: a failed copy must leave the working tree untouched.
cp -a "$TEST_DIR" "$TMP_DIR/database"
mkdir -p "$TMP_DIR/later-migrations"
restore_tests() {
  rm -rf "$TEST_DIR"
  cp -a "$TMP_DIR/database" "$TEST_DIR"
  for file in "$TMP_DIR"/later-migrations/*.sql; do
    [ ! -f "$file" ] || mv "$file" "$MIGRATIONS/"
  done
  rm -rf "$TMP_DIR"
  # Locally, put the stack back on the current schema for the next local-db-test.sh run.
  # CI resets in its own next step, so it skips this.
  if [ -z "${CI:-}" ]; then
    echo "Restoring the local database to the v0.9.6 schema"
    supabase db reset >/dev/null 2>&1 || echo "WARNING: supabase db reset failed; run scripts/ops/local-db-test.sh --reset"
  fi
}
trap restore_tests EXIT

# The v0.9.5 tagged tests are the expected old inventory/behaviour. Fetch the tag when the checkout
# is shallow (CI) and the tag is not already present.
if ! git rev-parse -q --verify 'refs/tags/v0.9.5^{commit}' >/dev/null; then
  echo "Fetching v0.9.5 tag"
  git fetch --no-tags --depth=1 origin tag v0.9.5
fi
git rev-parse -q --verify 'refs/tags/v0.9.5^{commit}' >/dev/null || {
  echo "STOP: v0.9.5 tag is not available" >&2
  exit 1
}

# Use the whole v0.9.5 tagged test directory so every test file matches the rolled-back schema:
# the v0.9.6 10_* file disappears, and 02/06/08 keep their v0.9.5 expectations even after v0.9.6
# updates them. The two named files are written explicitly as the proof's old inventory/behaviour.
rm -rf "$TEST_DIR"
mkdir -p "$TEST_DIR"
git archive v0.9.5 supabase/tests/database | tar -x -C "$ROOT"
git show v0.9.5:supabase/tests/database/01_privileges.test.sql > "$TEST_DIR/01_privileges.test.sql"
git show v0.9.5:supabase/tests/database/09_v095_scheduling_admin.test.sql > "$TEST_DIR/09_v095_scheduling_admin.test.sql"
echo "v0.9.5 tests in place: $(find "$TEST_DIR" -maxdepth 1 -name '*.test.sql' | wc -l | tr -d ' ') files"

# Prove the v0.9.6 rollback from the v0.9.6 schema, even on branches with later migrations.
for file in "$MIGRATIONS"/*.sql; do
  name=${file##*/}
  version=${name%%_*}
  if [[ "$version" =~ ^[0-9]{14}$ ]] && [ "$version" -gt "$LAST_V096_MIGRATION" ]; then
    mv "$file" "$TMP_DIR/later-migrations/"
  fi
done

echo "Resetting local database to an empty v0.9.6 schema before rollback (discarding contract-test data)"
supabase db reset

# DB_URL from the local stack; fall back to the standard local Supabase connection.
DB_URL=""
if STATUS_ENV="$(supabase status -o env 2>/dev/null)"; then
  eval "$(printf '%s\n' "$STATUS_ENV" | grep -E '^DB_URL=' || true)"
fi
DB_URL="${DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
echo "Applying $(basename "$ROLLBACK")"
if command -v psql >/dev/null 2>&1; then
  psql "$DB_URL" -X -v ON_ERROR_STOP=1 -f "$ROLLBACK"
else
  # A Mac with the local stack but no PostgreSQL client: use the psql inside the stack's database container.
  PROJECT_ID="$(sed -n 's/^project_id *= *"\(.*\)"/\1/p' supabase/config.toml)"
  echo "psql not installed; using docker exec supabase_db_${PROJECT_ID}"
  docker exec -i "supabase_db_${PROJECT_ID}" psql -U postgres -d postgres -X -v ON_ERROR_STOP=1 < "$ROLLBACK"
fi

echo "Running the v0.9.5 pgTAP suite against the rolled-back schema"
supabase test db
echo "DONE: v0.9.6 rollback restored the v0.9.5 inventory and behaviour"