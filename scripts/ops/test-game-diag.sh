#!/usr/bin/env bash
# Tests for scripts/ops/game-diag.sh against a fake `docker`, so no database, network or credential is needed. What matters: nothing
# is queried without the development session pooler, the connection string never reaches a command line or the log, a game id
# cannot smuggle SQL, and the queries run inside a READ ONLY transaction. Usage: bash scripts/ops/test-game-diag.sh (CI validate job)
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cat > "$T/docker" << 'EOF'
#!/usr/bin/env bash
case "$1" in
  info) exit 0 ;;
  run) printf '%s\n' "$@" > "$SK_FAKE_DIR/args"; printf '%s' "${PGURL:-}" > "$SK_FAKE_DIR/pgurl"; cat > "$SK_FAKE_DIR/stdin"; echo 'fake psql output' ;;
  *) echo "fake docker: unexpected call: $*" >&2; exit 2 ;;
esac
EOF
chmod +x "$T/docker"
export PATH="$T:$PATH" SK_FAKE_DIR=$T SK_LOG_DIR=$T/log
DEV='postgresql://postgres.wsjszsmqovapgdlqelxb:s3cret-pw@aws-0-us-east-1.pooler.supabase.com:5432/postgres'
OTHER='postgresql://postgres.someotherproject00:s3cret-pw@aws-0-us-east-1.pooler.supabase.com:5432/postgres'
FAILS=0; N=0
check() { # check <name> <expected> <actual>
  N=$((N + 1))
  if [ "$2" = "$3" ]; then echo "ok $N - $1"; else echo "not ok $N - $1: expected '$2', got '$3'"; FAILS=$((FAILS + 1)); fi
}
run() { rm -f "$T/args" "$T/pgurl" "$T/stdin"; bash scripts/ops/game-diag.sh "$@" > /dev/null 2>&1; echo $?; }
queried() { [ -f "$T/args" ] && echo yes || echo no; }
check 'refuses without SK_DEV_DB_URL' '1 no' "$(unset SK_DEV_DB_URL; run g-1) $(queried)"
check 'refuses a pooler of another project' '1 no' "$(SK_DEV_DB_URL=$OTHER run g-1) $(queried)"
check 'refuses a direct (non-pooler) connection' '1 no' "$(SK_DEV_DB_URL='postgresql://postgres:pw@db.wsjszsmqovapgdlqelxb.supabase.co:5432/postgres' run) $(queried)"
check 'refuses a game id carrying SQL' '1 no' "$(SK_DEV_DB_URL=$DEV run "g-1';delete from games;--") $(queried)"
check 'refuses a game id with spaces' '1 no' "$(SK_DEV_DB_URL=$DEV run 'g 1') $(queried)"
check 'refuses --recent 0' '1 no' "$(SK_DEV_DB_URL=$DEV run --recent 0) $(queried)"
check 'refuses --recent abc' '1 no' "$(SK_DEV_DB_URL=$DEV run --recent abc) $(queried)"
check 'refuses two game ids' '1 no' "$(SK_DEV_DB_URL=$DEV run g-1 g-2) $(queried)"
check 'queries the development pooler with a game prefix' '0 yes' "$(SK_DEV_DB_URL=$DEV run g-1a2b --recent 5) $(queried)"
check 'the connection string reaches the container by environment only' "$DEV" "$(cat "$T/pgurl")"
check 'the password is on no command line' 0 "$(grep -c 's3cret' "$T/args")"
check 'the password is not in the log' 0 "$(grep -c 's3cret' "$T/log/game-diag.log")"
check 'the game prefix and count are passed as psql variables' '2' "$(grep -cxE 'g-1a2b|5' "$T/args")"
check 'the queries run in a read-only transaction that is rolled back' '1 1' "$(grep -c '^begin transaction read only;$' "$T/stdin") $(grep -c '^rollback;$' "$T/stdin")"
check 'the queries never write' 0 "$(grep -ciE '^[^-]*\b(insert|update|delete|truncate|alter|drop|create|grant)\b' "$T/stdin")"
check 'the output is in the log' 1 "$(grep -c 'fake psql output' "$T/log/game-diag.log")"
check 'no game id lists recent games only' '0 yes' "$(SK_DEV_DB_URL=$DEV run) $(queried)"
echo "$N tests, $FAILS failed"
[ "$FAILS" -eq 0 ]
