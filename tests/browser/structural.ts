// v0.9.5 (B-114): reusable structural checks. New screens prove their labels and layout without adding pixel baselines.
import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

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
type RGBA = { r: number; g: number; b: number; a: number };

/** Browser-side WCAG 2.1 AA text-contrast probe. It composites the text colour over its real ancestor backgrounds. */
export async function contrastFailures(page: Page, root = 'main'): Promise<string[]> {
  return page.evaluate((rootSelector) => {
    const parse = (value: string): RGBA | null => {
      const match = /^rgba?\(([^)]+)\)$/.exec(value);
      if (!match) return null;
      const parts = match[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      if (parts.length < 3 || parts.some(n => !Number.isFinite(n))) return null;
      return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] ?? 1 };
    };
    const over = (front: RGBA, back: RGBA): RGBA => ({
      r: front.r * front.a + back.r * (1 - front.a),
      g: front.g * front.a + back.g * (1 - front.a),
      b: front.b * front.a + back.b * (1 - front.a),
      a: front.a + back.a * (1 - front.a),
    });
    const luminance = ({ r, g, b }: RGBA): number => {
      const channel = (v: number) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const failures: string[] = [];
    for (const rootEl of document.querySelectorAll(rootSelector)) {
      const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        const el = node.parentElement;
        if (!text || !el || el.closest('script, style, noscript, [aria-hidden="true"], .sr-only')) continue;
        const closedDetails = el.closest('details:not([open])');
        if (closedDetails && !el.closest('summary')) continue;
        if (el.closest('button:disabled, input:disabled, select:disabled, textarea:disabled')) continue;
        const style = getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none') continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if (![...range.getClientRects()].some(r => r.width > 0.5 && r.height > 0.5)) continue;
        let opacity = 1;
        for (let ancestor: Element | null = el; ancestor; ancestor = ancestor.parentElement) {
          opacity *= Number(getComputedStyle(ancestor).opacity);
        }
        if (opacity <= 0) continue;
        const colour = parse(style.color);
        if (!colour) continue;
        // Composite the ancestor backgrounds back-to-front over the browser's white canvas.
        const layers: RGBA[] = [];
        for (let ancestor: Element | null = el; ancestor; ancestor = ancestor.parentElement) {
          const background = parse(getComputedStyle(ancestor).backgroundColor);
          if (background && background.a > 0) layers.push(background);
          if (background && background.a >= 1) break;
        }
        let backdrop: RGBA = { r: 255, g: 255, b: 255, a: 1 };
        for (const layer of layers.reverse()) backdrop = over(layer, backdrop);
        const foreground = over({ ...colour, a: colour.a * opacity }, backdrop);
        const hi = Math.max(luminance(foreground), luminance(backdrop));
        const lo = Math.min(luminance(foreground), luminance(backdrop));
        const ratio = (hi + 0.05) / (lo + 0.05);
        const size = Number.parseFloat(style.fontSize);
        const weight = Number.parseInt(style.fontWeight, 10) || 400;
        const required = size >= 24 || (size >= 18.66 && weight >= 700) ? 3 : 4.5;
        if (ratio + 0.005 < required) failures.push(`"${text.slice(0, 60)}" ${ratio.toFixed(2)}:1 (needs ${required}:1)`);
      }
    }
    return failures;
  }, root);
}

export async function expectContrast(page: Page, label: string, root = 'main'): Promise<void> {
  expect(await contrastFailures(page, root), `${label}: WCAG 2.1 AA text contrast`).toEqual([]);
}

/** Requirement 20.4: the action is fully visible in the first viewport, without scrolling. */
export async function expectWithinFirstScreen(page: Page, locator: Locator, label: string): Promise<void> {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  expect(box, `${label}: bounding box`).not.toBeNull();
  expect(viewport, `${label}: viewport`).not.toBeNull();
  expect(box!.x, `${label}: left edge`).toBeGreaterThanOrEqual(0);
  expect(box!.y, `${label}: top edge`).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width, `${label}: right edge`).toBeLessThanOrEqual(viewport!.width);
  expect(box!.y + box!.height, `${label}: bottom edge`).toBeLessThanOrEqual(viewport!.height);
}
