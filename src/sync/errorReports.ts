// v0.9.0 Milestone 5: basic error monitoring with no new vendor. While a user is signed in to a cloud build, an uncaught error or
// unhandled promise rejection is sent to public.report_client_error (a row-capped table the owner reads with private.ops_usage()).
// Only a short, cleaned message is sent: no stack, no email address, no web address, no token, no game data. At most 5 reports per
// page load, each different message once. A report that cannot be sent (offline) is dropped: it never blocks or slows scoring.
export type ReportKind = 'error' | 'unhandledrejection';
export interface ErrorSource { addEventListener(type: string, fn: (e: Event) => void): void; removeEventListener(type: string, fn: (e: Event) => void): void }

/** One line, at most 300 characters, with personal or secret-looking parts replaced. */
export function cleanMessage(raw: unknown): string {
  let s = raw instanceof Error ? `${raw.name}: ${raw.message}` : typeof raw === 'string' ? raw : (() => { try { return JSON.stringify(raw) ?? String(raw); } catch { return String(raw); } })();
  s = (s.split('\n')[0] ?? '').trim();
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b(?:https?|wss?):\/\/[^\s'"]+/gi, '<url>')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]+){0,2}/g, '<token>')
    .replace(/\bsb_(?:publishable|secret)_[A-Za-z0-9_-]+/g, '<key>')
    .replace(/[A-Za-z0-9_-]{32,}/g, '<id>');
  return (s || 'Unknown error').slice(0, 300);
}

/** Starts listening; returns the function that stops. */
export function installErrorReports(source: ErrorSource, send: (kind: ReportKind, message: string) => Promise<unknown>, max = 5): () => void {
  const sent = new Set<string>(); let count = 0;
  const report = (kind: ReportKind, raw: unknown) => {
    const message = cleanMessage(raw), key = `${kind}:${message}`;
    if (count >= max || sent.has(key)) return;
    sent.add(key); count++;
    void send(kind, message).catch(() => { /* offline or refused: dropped on purpose */ });
  };
  const onError = (e: Event) => { const ev = e as Event & { error?: unknown; message?: string }; report('error', ev.error ?? ev.message ?? 'Unknown error'); };
  const onRejection = (e: Event) => report('unhandledrejection', (e as Event & { reason?: unknown }).reason ?? 'Unknown rejection');
  source.addEventListener('error', onError); source.addEventListener('unhandledrejection', onRejection);
  return () => { source.removeEventListener('error', onError); source.removeEventListener('unhandledrejection', onRejection); };
}
