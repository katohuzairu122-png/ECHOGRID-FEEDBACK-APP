import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { shot } from './shot-manifest';

/**
 * REWARD-NOTIFY-01: the real success confirmation dialog and the real inbox rows in a REAL browser (hydrated bundle, synthetic data, stubbed open action).
 * Desktop and Pixel 7, English and Arabic RTL, Day and Night. Server-side rules (notify only after commit, dedupe, isolation) are covered by the API integration suite.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
type L = 'en' | 'ar';
const open = async (page: Page, locale: L, query: string) => {
  await page.goto(`${pathToFileURL(path.join(FIXTURE_DIR, `reward-notify-${locale}.html`)).href}?${query}`);
};
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const meta = (locale: L, theme: 'day' | 'night', name: string) => ({ interfaceName: name, fixture: `reward-notify-${locale}.html`, programmeType: 'REWARD-NOTIFY-01', template: 'default', language: locale, theme, dataSource: 'synthetic hydrated component fixture (stubbed server actions)' as const });

// WCAG contrast of an element's text against its effective background.
const contrast = (page: Page, selector: string) => page.evaluate((sel) => {
  const el = document.querySelector(sel) as HTMLElement;
  const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const lum = ([r, g, b]: number[]) => { const f = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!); };
  let bg: number[] = [255, 255, 255];
  for (let n: HTMLElement | null = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.9) { bg = c; break; } }
  const fg = parse(getComputedStyle(el).color);
  const [a, b] = [lum(fg), lum(bg)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}, selector);

for (const locale of ['en', 'ar'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    const t = theme === 'light' ? 'day' : 'night';
    test.describe(`reward notifications ${locale} ${t}`, () => {
      for (const kind of ['rewarded', 'redeemed'] as const) {
        test(`success dialog (${kind}): one Done button, usable, readable, no overflow`, async ({ page }, info) => {
          await open(page, locale, `view=${kind}&kind=${kind}&theme=${theme}`);
          const dialog = page.getByTestId('success-confirmation');
          await expect(dialog).toBeVisible();
          expect(await page.evaluate(() => document.documentElement.dir)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
          const done = page.getByTestId('success-confirmation-done');
          await expect(done).toHaveCount(1);
          expect(((await done.boundingBox())!).height).toBeGreaterThanOrEqual(44);
          const vp = page.viewportSize()!;
          const d = (await dialog.boundingBox())!;
          expect(d.x).toBeGreaterThanOrEqual(0);
          expect(d.x + d.width).toBeLessThanOrEqual(vp.width + 1);
          expect(await noOverflow(page)).toBe(true);
          expect(await contrast(page, '[data-testid="success-confirmation"] [role="heading"], [data-testid="success-confirmation"] h2')).toBeGreaterThanOrEqual(4.5);
          await shot(page, info, meta(locale, t, `success-${kind}`), { fullPage: false });
          await done.click();
          await expect(dialog).toBeHidden();
        });
      }

      test('inbox: rows readable, unread marked, long names wrap, opening a row submits its id, no overflow', async ({ page }, info) => {
        await open(page, locale, `view=inbox&theme=${theme}`);
        const rows = page.getByTestId('reward-notification');
        await expect(rows).toHaveCount(4);
        await expect(page.locator('[data-testid="reward-notification"][data-read="false"]')).toHaveCount(2);
        expect(await page.evaluate(() => document.documentElement.dir)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
        for (let i = 0; i < 4; i++) expect(((await rows.nth(i).boundingBox())!).height).toBeGreaterThanOrEqual(44);
        expect(await noOverflow(page)).toBe(true);
        expect(await contrast(page, '[data-testid="reward-notification"] p')).toBeGreaterThanOrEqual(4.5);
        expect(await contrast(page, '[data-testid="reward-notification"] time')).toBeGreaterThanOrEqual(4.5);
        await shot(page, info, meta(locale, t, 'inbox'), { fullPage: true });
        await rows.first().click();
        expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual(['00000000-0000-4000-8000-000000000001']);
      });
    });
  }
}
