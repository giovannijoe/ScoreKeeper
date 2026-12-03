import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEV_PROJECT_REF = 'wsjszsmqovapgdlqelxb';
const failure = 'Refusing operation: configure the session pooler for the pinned ScoreKeeper development project.';

export function verifyDevelopmentPooler(raw, cloudUrl) {
  // Reject URI options and alternate endpoints that could override the checked libpq connection values.
  const match = /^postgres(?:ql)?:\/\/([^:@/?#\\\s]+):([^@/?#\\\s]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.pooler\.supabase\.com):5432\/postgres$/.exec(raw ?? '');
  try {
    if (match && match[0] === raw && decodeURIComponent(match[1]) === `postgres.${DEV_PROJECT_REF}` &&
      decodeURIComponent(match[2]).length && !decodeURIComponent(match[2]).includes('\0') &&
      (cloudUrl === undefined || cloudUrl === `https://${DEV_PROJECT_REF}.supabase.co`)) return DEV_PROJECT_REF;
  } catch { /* report only the fixed diagnostic, never connection contents */ }
  throw new Error(failure);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(verifyDevelopmentPooler(process.env.SK_EFFECTIVE_DB_URL, process.env.SK_EFFECTIVE_CLOUD_URL)); }
  catch { console.error(failure); process.exitCode = 1; }
}
