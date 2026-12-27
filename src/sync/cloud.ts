// v0.9.0: the cloud is configured at build time by two PUBLIC values (the deploy workflow passes them from GitHub variables, see docs/cloud/configuration.md):
//   VITE_SK_CLOUD_URL  the Supabase project URL          VITE_SK_CLOUD_KEY  its publishable key (sb_publishable_…)
// With neither set the app is exactly v0.8.1: the same screens and text, and no network request (plan P6).
// Secret keys never belong here: the secrets guard (scripts/check-no-secrets.mjs) fails the build if one appears.
import type { CloudConfig } from './auth.ts';

export function cloudConfig(env: Record<string, unknown> = import.meta.env): CloudConfig | null {
  const url = typeof env.VITE_SK_CLOUD_URL === 'string' ? env.VITE_SK_CLOUD_URL.trim() : '';
  const key = typeof env.VITE_SK_CLOUD_KEY === 'string' ? env.VITE_SK_CLOUD_KEY.trim() : '';
  if (!url || !key) return null;
  if (!/^https:\/\/|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url)) return null; // HTTPS only (plain HTTP only for a local test server)
  if (/^sb_secret_/.test(key)) return null; // never use a secret key, even if one was configured by mistake
  return { url, key };
}

/** Runs one sync round only when no other tab of this app is syncing (Web Locks); browsers without it simply run it. */
export function exclusive(round: () => Promise<void>): Promise<boolean> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks?.request) return round().then(() => true);
  // Typed loosely on purpose: TypeScript's DOM typings for LockManager.request changed between releases
  // (5.8: Promise<any>; 5.9: Promise<T> with T = the callback's own Promise). The browser resolves with the callback's result.
  const granted: Promise<unknown> = locks.request('scorekeeper-sync', { ifAvailable: true }, async (lock: Lock | null) => {
    if (!lock) return false;
    await round();
    return true;
  });
  return granted.then(ran => ran === true);
}

// Fetching plays can take time. Only serialize the local visibility check and commit with a removal.
let localDisposition = Promise.resolve();
export async function withDeviceGameDisposition<T>(commit: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks;
  if (locks?.request) return await locks.request('scorekeeper-device-game-disposition', commit);
  const result = localDisposition.then(commit);
  localDisposition = result.then(() => {}, () => {});
  return result;
}
