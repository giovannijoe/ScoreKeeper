#!/usr/bin/env bash
# v0.9.0 Milestone 5: loads a backup's restore.sql into a database (runbook B3 and the recovery drill; CI's restore test).
# Works with macOS's bash 3.2. Run from the repository root.
#
#   scripts/backup/restore.sh <restore.sql> local --test-stack
#       the local Supabase stack (CI): its rows are wiped first, then the backup is loaded
#   SK_TARGET_DB_URL=<session-pooler connection string> scripts/backup/restore.sh <restore.sql> url --apply-migrations
#       a NEW, EMPTY hosted project: applies this commit's migrations (supabase db push), then loads the backup.
#       Refuses a database that already holds any user or team: a restore never mixes with or overwrites live data.
#
# Needs: psql (macOS: brew install libpq), and for --apply-migrations the supabase CLI. The connection string is read from the
# environment, so it is never typed on a command line or kept in shell history. (While this script runs, psql and the supabase CLI
# receive it as an argument, so other accounts on the same computer could see it in the process list: run it on your own Mac.)
set -euo pipefail
FILE=${1:?restore.sql}; TARGET=${2:?local or url}; shift 2
TEST_STACK=no; MIGRATE=no
for a in "$@"; do case "$a" in --test-stack) TEST_STACK=yes;; --apply-migrations) MIGRATE=yes;; *) echo "Unknown option $a" >&2; exit 2;; esac; done
[ -f "$FILE" ] || { echo "No such file: $FILE" >&2; exit 2; }
head -1 "$FILE" | grep -q '^-- ScoreKeeper restore file' || { echo "$FILE is not a ScoreKeeper restore file (from a backup archive)." >&2; exit 2; }
command -v psql >/dev/null || { echo "psql is required (macOS: brew install libpq && brew link --force libpq)." >&2; exit 2; }
case "$TARGET" in local|url) ;; *) echo "Unknown restore target: $TARGET" >&2; exit 2;; esac
if [ "$TARGET" = local ]; then
  [ "$MIGRATE" = no ] || { echo "--apply-migrations requires a hosted target." >&2; exit 2; }
  [ "$TEST_STACK" = yes ] || { echo "The local stack is only a test target: add --test-stack." >&2; exit 2; }
  DB='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
else
  DB=${SK_TARGET_DB_URL:?SK_TARGET_DB_URL is required for a hosted target}
  [ "$TEST_STACK" = no ] || { echo "--test-stack wipes data and is refused for a hosted project." >&2; exit 2; }
fi
q() { psql "$DB" -v ON_ERROR_STOP=1 -X -q -At -c "$1"; }

catalog_count() {
  local has_catalog
  has_catalog=$(q "begin read only; select to_regclass('public.rule_templates') is not null; commit;")
  case "$has_catalog" in
    t) q 'begin read only; select count(*) from public.rule_templates; commit;' ;;
    f) echo 0 ;;
    *) return 2 ;;
  esac
}

refuse_nonempty() {
  if [ "$1" != 0 ]; then
    echo "REFUSED: the target already holds $1 users and teams. Restore only into a new, empty project." >&2
  else
    echo "REFUSED: the target already holds $2 published template versions. Restore only into a new, empty project." >&2
  fi
  exit 3
}

# Run only read-only queries before any hosted mutation, including a migration push.
# Fresh hosted projects have auth.users but not yet public.teams. SQL, connection and count failures stop the restore.
if [ "$TARGET" = url ]; then
  held=$(q 'begin read only; select count(*) from auth.users; commit;')
  has_teams=$(q "begin read only; select to_regclass('public.teams') is not null; commit;")
  [[ "$held" =~ ^[0-9]+$ ]] && [[ "$has_teams" =~ ^[tf]$ ]] || { echo "Could not establish target emptiness." >&2; exit 2; }
  if [ "$has_teams" = t ]; then
    team_count=$(q 'begin read only; select count(*) from public.teams; commit;')
    [[ "$team_count" =~ ^[0-9]+$ ]] || { echo "Could not count target teams." >&2; exit 2; }
    held=$((held + team_count))
  fi
  catalog=$(catalog_count)
  [[ "$catalog" =~ ^[0-9]+$ ]] || { echo "Could not count rule templates." >&2; exit 2; }
  if [ "$held" != 0 ] || [ "$catalog" != 0 ]; then refuse_nonempty "$held" "$catalog"; fi
fi

if [ "$MIGRATE" = yes ]; then
  command -v supabase >/dev/null || { echo "The supabase CLI is required for --apply-migrations (macOS: brew install supabase/tap/supabase)." >&2; exit 2; }
  echo "Applying this commit's migrations ($(ls supabase/migrations | grep -c '\.sql$') files)"
  printf 'y\n' | supabase db push --db-url "$DB"
fi
q "select 1 from public.teams limit 1" >/dev/null 2>&1 || { echo "The target has no ScoreKeeper tables: apply the migrations first (--apply-migrations)." >&2; exit 1; }

held=$(q "select (select count(*) from auth.users) + (select count(*) from public.teams)")
catalog=$(catalog_count)
[[ "$held" =~ ^[0-9]+$ && "$catalog" =~ ^[0-9]+$ ]] || { echo "Could not establish target emptiness." >&2; exit 2; }
if [ "$held" != 0 ] || [ "$catalog" != 0 ]; then
  if [ "$TEST_STACK" = yes ]; then
    echo "Wiping the local test stack ($held users and teams, $catalog published template versions)"
    q "truncate public.teams cascade; truncate private.signup_allowlist, private.rate_events, public.captain_account_requests, public.league_admins, public.rule_template_publishers, public.rule_templates, public.client_mutations, public.audit_log, public.client_error_reports; delete from auth.users;"
  else
    refuse_nonempty "$held" "$catalog"
  fi
else
  # A fresh project from the migrations alone has no rows here; the seed's development owner exists only on local stacks.
  q "delete from private.signup_allowlist" >/dev/null
fi

echo "Loading $(wc -c < "$FILE" | tr -d ' ') bytes in one transaction"
psql "$DB" -v ON_ERROR_STOP=1 -X -q --single-transaction -f "$FILE"
echo "Restored: $(q "select (select count(*) from auth.users)||' users, '||(select count(*) from public.teams)||' teams, '||(select count(*) from public.team_members)||' memberships, '||(select count(*) from public.games)||' games, '||(select count(*) from public.game_events)||' plays'")"
