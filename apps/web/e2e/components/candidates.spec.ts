import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * HFR-11-R02: progressive phone recognition, hydrated in a real browser with a stubbed server action (synthetic data). Proves the seven-digit minimum, the
 * debounce, masked results, long-name wrapping, choosing, the throttled state, Day/Night, Arabic RTL and no horizontal overflow from 320 px. The server rules
 * (membership scope, masking, throttle, tenant isolation) are tested in the API suites.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
type L = 'en' | 'ar';
const open = async (page: Page, locale: L, state: string, theme: 'light' | 'dark' = 'dark') => {
  await page.goto(`${pathToFileURL(path.join(FIXTURE_DIR, `candidates-interactive-${locale}.html`)).href}?state=${state}&theme=${theme}`);
  await expect(page.getByLabel('Phone')).toBeVisible();
};
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const searches = (page: Page) => page.evaluate(() => (window as unknown as { __searches?: string[] }).__searches ?? []);

for (const locale of ['en', 'ar'] as const) {
  test.describe(`Progressive recognition ${locale}`, () => {
    test(`nothing is sent below seven digits; one debounced search after, masked results, choose (${locale})`, async ({ page }) => {
      await open(page, locale, 'ok');
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      const field = page.getByLabel('Phone');
      await field.pressSequentially('0700', { delay: 20 });
      await page.waitForTimeout(500);
      expect(await searches(page)).toEqual([]);
      await field.pressSequentially('123456', { delay: 20 });
      const list = page.getByTestId('phone-candidates');
      await expect(list).toBeVisible();
      expect((await searches(page)).length).toBe(1); // typed quickly: one debounced search, not one per key
      expect(await list.textContent()).not.toContain('0700123456');
      expect(await list.textContent()).toContain('4567');
      for (const b of await list.getByRole('button').all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await noOverflow(page)).toBe(true);
      await list.getByRole('button').first().click();
      expect(await page.evaluate(() => (window as unknown as { __chosen?: string }).__chosen)).toBe('h-1');
    });

    test(`Day mode, throttled and failure states read clearly, no match is silent (${locale})`, async ({ page }) => {
      await open(page, locale, 'throttled', 'light');
      await page.getByLabel('Phone').fill('0700123456');
      await expect(page.getByRole('status')).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
      await open(page, locale, 'none');
      await page.getByLabel('Phone').fill('0700123456');
      await page.waitForTimeout(700);
      expect((await searches(page)).length).toBe(1);
      await expect(page.getByRole('status')).toHaveCount(0);
      await expect(page.getByTestId('phone-candidates')).toHaveCount(0);
    });

    test(`no horizontal overflow at 320 px with a very long name (${locale})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await open(page, locale, 'ok');
      await page.getByLabel('Phone').fill('0700123456');
      await expect(page.getByTestId('phone-candidates')).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
    });
  });
}
