// v0.9.5 (B-114): reusable structural checks. New screens prove their labels and layout without adding pixel baselines.
import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

/** Words rendered on more than one line (hidden and aria-hidden text excluded). */
export const brokenWords = (page: Page): Promise<string[]> => page.evaluate(() => {
  const out: string[] = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement, text = n.textContent ?? '';
    if (!el || el.closest('[aria-hidden="true"], .sr-only, .table-scroll')) continue;
    for (const m of text.matchAll(/[^\s\-–—/]+/g)) {
      if (m[0].length < 2) continue;
      const range = document.createRange(); range.setStart(n, m.index!); range.setEnd(n, m.index! + m[0].length);
      const tops = [...range.getClientRects()].filter(r => r.width > 0.5 && r.height > 0).map(r => Math.round(r.top));
      if (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > 2) out.push(`"${m[0]}" in <${el.tagName.toLowerCase()} class="${el.className}">`);
    }
  }
  return [...new Set(out)];
});

export const sideways = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

export async function expectStructural(page: Page, label: string): Promise<void> {
  expect(await brokenWords(page), `${label}: words broken across lines`).toEqual([]);
  expect(await sideways(page), `${label}: horizontal page overflow (px)`).toBeLessThanOrEqual(1);
}

export async function at200Percent(page: Page): Promise<void> {
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await page.evaluate(() => document.fonts.ready);
}
export async function atNormalText(page: Page): Promise<void> {
  await page.evaluate(() => { document.documentElement.style.fontSize = ''; });
  await page.evaluate(() => document.fonts.ready);
}