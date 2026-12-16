import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * QUALITY-01 batch 6: the real report panel in ANONYMOUS mode (signed-out visitor on a public page) in a REAL browser in all 16 interface languages (LTR and RTL): it appears only on
 * the public-page allow-list, says in the visitor's language that no reply is possible and to leave personal details out, has the shorter limit and no history link, carries an
 * invisible honeypot that is unreachable by keyboard, submits only the typed values (a person never fills the honeypot), has no horizontal overflow (desktop and Pixel 7), and
 * passes axe WCAG 2.2 AA in Day and Night for a representative set. Automated evidence only: NO human screen-reader pass, and the page language drafts remain unreviewed.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
interface Row { locale: string; dir: 'ltr' | 'rtl'; title: string; success: string; anonymousNote: string }
const rows: Row[] = JSON.parse(readFileSync(path.join(FIXTURE_DIR, 'quality-manifest.json'), 'utf8'));
const url = (locale: string, p = '/legal/terms') => `${pathToFileURL(path.join(FIXTURE_DIR, `quality-${locale}.html`)).href}?anonymous=1&path=${encodeURIComponent(p)}`;
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const submitted = (page: Page) => page.evaluate(() => (window as unknown as { __submitted?: Record<string, string>[] }).__submitted ?? []);
const AXE_LOCALES = new Set(['en', 'fr', 'ar', 'ur', 'zh-Hans', 'de']);

for (const row of rows) {
  test.describe(`anonymous report panel [${row.locale}]`, () => {
    test(`shows the no-reply note, the short limit and no history link, submits only the typed values (${row.dir})`, async ({ page }) => {
      await page.goto(url(row.locale));
      await page.getByRole('button', { name: row.title, exact: true }).click();
      await expect(page.getByRole('note')).toHaveText(row.anonymousNote);
      await expect(page.locator('textarea[name="description"]')).toHaveAttribute('maxlength', '500');
      await expect(page.getByRole('link')).toHaveCount(0);
      await page.locator('select[name="category"]').selectOption('FEATURE_NOT_WORKING');
      await page.locator('textarea[name="description"]').fill('The page does not load here');
      await page.locator('form button[type="submit"]').click();
      await expect(page.getByRole('status').filter({ hasText: row.success })).toBeVisible();
      const sent = (await submitted(page))[0]!;
      expect(sent.website).toBe(''); // a person never fills the honeypot
      expect(Object.keys(sent).sort()).toEqual(['category', 'description', 'deviceCategory', 'route', 'website']);
      expect(await noOverflow(page)).toBe(true);
    });

    test('the honeypot is invisible and not reachable by keyboard', async ({ page }) => {
      await page.goto(url(row.locale));
      await page.getByRole('button', { name: row.title, exact: true }).click();
      const trap = page.locator('input[name="website"]');
      await expect(trap).toHaveAttribute('tabindex', '-1');
      expect(await trap.evaluate((el) => { const box = el.parentElement!.getBoundingClientRect(); const o = getComputedStyle(el.parentElement!); return box.width <= 1 && box.height <= 1 && o.opacity === '0'; })).toBe(true);
      await page.locator('select[name="category"]').focus();
      for (let i = 0; i < 6; i += 1) { await page.keyboard.press('Tab'); await expect(trap).not.toBeFocused(); }
    });

    test('appears on public pages only: nothing on sign-in, dashboard or cashier paths', async ({ page }) => {
      for (const p of ['/', '/b/some-shop', '/support']) {
        await page.goto(url(row.locale, p));
        await expect(page.getByRole('button', { name: row.title, exact: true })).toBeVisible();
      }
      for (const p of ['/login', '/signup', '/dashboard', '/cashier/account', '/forgot-password']) {
        await page.goto(url(row.locale, p));
        await expect(page.getByTestId('report-issue')).toHaveCount(0);
      }
    });

    if (AXE_LOCALES.has(row.locale)) {
      for (const scheme of ['light', 'dark'] as const) {
        test(`axe WCAG 2.2 AA, open anonymous panel, ${scheme === 'light' ? 'Day' : 'Night'}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.goto(url(row.locale));
          await page.getByRole('button', { name: row.title, exact: true }).click();
          await page.locator('select[name="category"]').selectOption('WRONG_TRANSLATION');
          const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
        });
      }
    }
  });
}
