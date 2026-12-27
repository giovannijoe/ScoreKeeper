// Only construct this error from fixed descriptions and safe metadata such as
// HTTP status codes. Playwright's raw errors can contain email addresses or codes.
export class PilotDiagnostic extends Error {}

export function diagnosticDetail(error: unknown): string {
  return error instanceof PilotDiagnostic ? ` ${error.message}` : '';
}

export function authFailure(action: 'request' | 'verify', status: number | undefined): PilotDiagnostic {
  const operation = action === 'request' ? 'requesting' : 'verifying';
  const prefix = `ScoreKeeper could not finish ${operation} the sign-in code.`;
  if (status === 429) return new PilotDiagnostic(`${prefix} Supabase rate-limited the request (HTTP 429).`);
  if (status === undefined) return new PilotDiagnostic(`${prefix} No Supabase Auth response was observed.`);
  if (status === 200) return new PilotDiagnostic(`${prefix} Supabase returned HTTP 200, but the app did not advance.`);
  return new PilotDiagnostic(`${prefix} Supabase Auth returned HTTP ${status}.`);
}
