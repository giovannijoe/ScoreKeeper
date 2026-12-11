// v0.9.2: a test email address that is unique on every call but always the same LENGTH. Visual masks follow the width of the masked
// text, so the random-length addresses of v0.9.1 made three screens differ from their baselines on separate runs (390x844 at 571 px;
// 360x800 at 1364 px in two screens) with only the mask bar changed. No Playwright import here, so a plain unit test can check it.
let counter = 0;
export const FIXED_EMAIL_LENGTH = 12 + 1 + 9 + 2 + 4 + '@example.com'.length;
export function fixedEmail(label: string): string {
  const head = label.slice(0, 12).padEnd(12, 'x');
  const time = Date.now().toString(36).padStart(9, '0').slice(-9);
  const seq = (++counter).toString(36).padStart(2, '0').slice(-2);
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return `${head}-${time}${seq}${rand}@example.com`;
}

// v0.9.2 r3: the same LENGTH was not enough. In a proportional font random letters have different widths, so the header line
// "Signed in: <email>" was up to 15 px wider on some runs and wrapped to a second line at 360 px (CI run 48692470802:
// cloud-account-unsynced and cloud-conflict, 390x844 by 660 px, 360x800 by 15 px of page height). The visual spec now uses one
// fixed address per screen size: nothing random is drawn. Each CI job starts a new in-memory cloud, so the address is new there.
// Locally, run the visual projects against freshly started test servers (a reused one already has this owner and team).
export function visualEmail(viewport: { width: number; height: number }): string {
  return `visual-owner-${viewport.width}x${viewport.height}@example.com`;
}
