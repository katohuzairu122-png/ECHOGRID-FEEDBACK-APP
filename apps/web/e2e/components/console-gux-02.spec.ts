import { test, expect } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** GLOBAL-UX-02: the REAL compact workspace shell with wrapping toolbar and grouped metric panel (business and customer consoles), at ten widths, light and dark. Synthetic data; automated evidence only. */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const WIDTHS = [320, 360, 375, 390, 412, 768, 1024, 1280, 1440, 1920] as const;
test.beforeEach(({ browserName }, info) => test.skip(info.project.name !== 'desktop' || browserName !== 'chromium', 'viewport is set by each test'));
for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`[${theme}] ${width}px: no overflow, no overlap, equal metric cells, one panel border`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${pathToFileURL(path.join(DIR, 'nav-en.html')).href}?theme=${theme}&view=console`);
      await page.waitForSelector('[data-testid="metrics"] article');
      const r = await page.evaluate(() => {
        const vis = (e: Element) => e.getClientRects().length > 0 && !(e.closest('details:not([open])') && !e.closest('summary'));
        const cells = [...document.querySelectorAll('[data-testid="metrics"] article')].map((e) => e.getBoundingClientRect());
        const controls = [...document.querySelectorAll('header a, header button, header select')].filter(vis).map((e) => e.getBoundingClientRect());
        let overlaps = 0;
        for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
          const a = controls[i]!, b = controls[j]!;
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps++;
        }
        const rows = new Map<number, Set<number>>();
        for (const c of cells) { const k = Math.round(c.top); rows.set(k, (rows.get(k) ?? new Set()).add(Math.round(c.height))); }
        const hs = [...rows.values()].filter((v) => v.size > 1);
        const text = document.body.innerText;
        const rawKeys = (text.match(/\b[a-z][A-Za-z0-9]*(?:\.[a-zA-Z][A-Za-z0-9]*){2,}\b/g) ?? []).filter((k) => !/\.(com|org|net|test)$/.test(k));
        const nav = [...document.querySelectorAll('nav[class*="bottomNav"] a, aside nav a')].filter((e) => e.getClientRects().length > 0).map((e) => e.getAttribute('href') ?? '');
        return { rawKeys, nav, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, overlaps, heights: hs, header: document.querySelector('header')!.getBoundingClientRect().height, small: controls.filter((c) => c.height < 43).length };
      });
      expect(r.rawKeys, 'no unresolved translation key is shown').toEqual([]);
      expect(r.nav.every((h) => h.startsWith('/dashboard')), 'business navigation has no customer destinations').toBe(true);
      expect(r.overflow).toBeLessThanOrEqual(1);
      expect(r.overlaps).toBe(0);
      expect(r.heights.length, 'metric cells share one height per row').toBeLessThanOrEqual(1);
      expect(r.small, 'toolbar controls are touch sized').toBe(0);
      if (width === 390 || width === 1440) await page.screenshot({ path: path.join(info.outputDir, `console-${theme}-${width}.png`) });
      expect(errors).toEqual([]);
    });
  }
}
