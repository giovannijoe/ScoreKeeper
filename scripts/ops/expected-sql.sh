#!/usr/bin/env bash
# Prints, from a restored database, the same lines as `cli.ts expect` prints from the backup (used by the recovery drill).
set -euo pipefail
DB=${SK_TARGET_DB_URL:?}
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tables=$(node --experimental-strip-types --no-warnings --input-type=module - "$ROOT/scripts/backup/dump.ts" <<'JS'
import { pathToFileURL } from 'node:url';
const { RESTORE_ORDER } = await import(pathToFileURL(process.argv[2]).href);
console.log(RESTORE_ORDER.join(' '));
JS
)
q() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
catalog=$(q "select case
  when to_regclass('public.rule_templates') is null and to_regclass('public.rule_template_publishers') is null then 'older'
  when to_regclass('public.rule_templates') is not null and to_regclass('public.rule_template_publishers') is not null then 'present'
  else 'partial' end")
case "$catalog" in
  older|present) ;;
  *) echo "Cannot compare a partially installed rule catalog." >&2; exit 1 ;;
esac

sql=""
for t in $tables; do
  case "$catalog:$t" in
    older:public.rule_templates|older:public.rule_template_publishers)
      # A pre-catalog backup is restored with the migrations from its own commit.
      printf '%s 0\n' "$t"
      ;;
    *) sql="$sql${sql:+ union all }select '$t '||count(*) from $t" ;;
  esac
done
q "$sql"
q "select 'game '||id||' '||version||' '||head_hash from public.games"
