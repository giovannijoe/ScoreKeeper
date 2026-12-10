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
