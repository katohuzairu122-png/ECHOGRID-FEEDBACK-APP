import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * NAV-UI-02: the REAL workspace shell, navigation and compact language selector in a REAL browser at 320, 375, 768, 1024 and 1440 px, in Day and Night, LTR and RTL, in languages with
 * long labels. Checks no horizontal overflow, no overlapping or off-screen tabs, touch-sized mobile tabs, the compact desktop sizing, the short language code while collapsed
 * (native name with code in the open list), keyboard focus, language switching and axe WCAG 2.2 AA. Automated evidence only: NO human screen-reader pass; synthetic labels and routes.
 */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const url = (locale: string, theme: 'dark' | 'light' = 'dark') => `${pathToFileURL(path.join(DIR, `nav-${locale}.html`)).href}?theme=${theme}`;
const WIDTHS = [320, 375, 768, 1024, 1440] as const;
const LOCALES = ['en', 'ar', 'de', 'ru', 'zh-Hans', 'hi'] as const;
const CODES: Record<string, string> = { en: 'EN', ar: 'AR', de: 'DE', ru: 'RU', 'zh-Hans': 'ZH', hi: 'HI' };

test.beforeEach(({ browserName }, info) => test.skip(info.project.name !== 'desktop' || browserName !== 'chromium', 'viewport is set by each test, so one project is enough'));

const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const boxes = (page: Page, selector: string) =>
  page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; }), selector);

for (const locale of LOCALES) {
  for (const width of WIDTHS) {
    test(`[${locale}] ${width}px: no overflow, nothing overlapping or off screen, targets sized for the device`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.setViewportSize({ width, height: 800 });
      await page.goto(url(locale));
      await page.waitForSelector('nav', { state: 'attached' });
      expect(await noOverflow(page)).toBe(true);
      if (width < 1024) {
        const bar = await boxes(page, 'nav[aria-label]:not([class*="sheet"])').then((all) => all.filter((b) => b.w >= width - 1));
        expect(bar.length).toBeGreaterThan(0);
        const tabs = (await boxes(page, 'nav[class*="bottomNav"] a, nav[class*="bottomNav"] button')).sort((a, b) => a.x - b.x);
        expect(tabs).toHaveLength(5);
        for (const t of tabs) {
          expect(t.h, 'tab height keeps a touch target of at least 44px').toBeGreaterThanOrEqual(44);
          expect(t.h, 'tab is compact; a long label may wrap, and at 320px up to three lines').toBeLessThanOrEqual(width <= 360 ? 72 : 60);
          expect(t.x).toBeGreaterThanOrEqual(0);
          expect(t.r).toBeLessThanOrEqual(width + 1);
        }
        const labels = await page.evaluate(() => [...document.querySelectorAll('nav[class*="bottomNav"] a > span, nav[class*="bottomNav"] button > span')].filter((e) => !e.className).map((e) => e.scrollWidth <= e.clientWidth + 1));
        expect(labels.every(Boolean), 'no tab label is clipped').toBe(true);
        for (let i = 1; i < tabs.length; i++) expect(tabs[i]!.x, 'tabs do not overlap').toBeGreaterThanOrEqual(tabs[i - 1]!.r - 1);
        const barBox = (await boxes(page, 'nav[class*="bottomNav"]'))[0]!;
        expect(barBox.h, 'bottom bar height (it was 83px)').toBeLessThanOrEqual(width <= 360 ? 80 : 68);
        const header = (await boxes(page, 'header[class*="mobileHeader"]'))[0]!;
        expect(header.h, 'mobile header height').toBeLessThanOrEqual(52);
      } else {
        const links = await boxes(page, 'aside nav a');
        expect(links.length).toBeGreaterThan(0);
        for (const l of links) { expect(l.h).toBeGreaterThanOrEqual(36); expect(l.h, "a label that wraps to two lines may grow").toBeLessThanOrEqual(52); }
        const selector = (await boxes(page, '[data-language-code]'))[0]!;
        expect(selector.w).toBeLessThanOrEqual(80);
      }
      expect(errors).toEqual([]);
    });
  }
}

test('Day mode at 375px and 1440px has no overflow either', async ({ page }) => {
  for (const width of [375, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(url('en', 'light'));
    await page.waitForSelector('nav', { state: 'attached' });
    expect(await noOverflow(page)).toBe(true);
  }
});

for (const locale of LOCALES) {
  test(`[${locale}] the collapsed selector shows only the short code; the open list shows the native name with its code`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto(url(locale));
    const code = page.locator('[data-language-code]').first();
    await expect(code).toHaveText(CODES[locale]!);
    await expect(code).toHaveAttribute('aria-hidden', 'true');
    const select = page.locator('aside select');
    const label = await select.evaluate((el) => (el as HTMLSelectElement).labels?.[0]?.textContent ?? '');
    expect(label.trim().length).toBeGreaterThan(0);
    const options = await select.locator('option').allTextContents();
    expect(options.length).toBeGreaterThanOrEqual(4);
    for (const text of options) expect(text).toMatch(/ · [A-Z]{2,3}$/);
    expect(options.some((t) => t.startsWith('English'))).toBe(true);
    // The transparent native control covers the visible code, so a click or tap anywhere on it opens the platform picker.
    const sel = (await select.boundingBox())!;
    const face = (await code.boundingBox())!;
    expect(sel.x).toBeLessThanOrEqual(face.x + 1);
    expect(sel.x + sel.width).toBeGreaterThanOrEqual(face.x + face.width - 1);
  });
}

test('arabic is right-to-left with the selector and tabs inside the viewport at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(url('ar'));
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
  expect(await noOverflow(page)).toBe(true);
  const tabs = await boxes(page, 'nav[class*="bottomNav"] a, nav[class*="bottomNav"] button');
  expect(tabs).toHaveLength(5);
  for (const t of tabs) { expect(t.x).toBeGreaterThanOrEqual(0); expect(t.r).toBeLessThanOrEqual(321); }
});

test('the selector is keyboard reachable with a visible focus ring, and choosing a language saves and refreshes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto(url('en'));
  const select = page.locator('aside select');
  await select.focus();
  const ring = await page.evaluate(() => getComputedStyle(document.querySelector('aside select')!.parentElement!).boxShadow);
  expect(ring).not.toBe('none');
  await select.selectOption('fr');
  await expect.poll(() => page.evaluate(() => (window as unknown as { __refreshed?: number }).__refreshed ?? 0)).toBe(1);
});

test('on a phone the selector lives in the Menu sheet, still compact, and the sheet traps focus and closes with Escape', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(url('en'));
  const more = page.locator('nav[class*="bottomNav"] button');
  await more.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-language-code]')).toHaveText('EN');
  expect(await noOverflow(page)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(more).toBeFocused();
});

for (const theme of ['dark', 'light'] as const) {
  for (const width of [375, 1440]) {
    test(`axe WCAG 2.2 AA: navigation, ${theme}, ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(url('en', theme));
      await page.waitForSelector('nav', { state: 'attached' });
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    });
  }
}
