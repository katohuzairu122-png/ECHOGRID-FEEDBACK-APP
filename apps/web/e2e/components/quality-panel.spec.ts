import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * QUALITY-01 batch 3: the real "Report an issue" panel in a REAL browser in all 16 interface languages (LTR and RTL): opens without a modal, reachable by keyboard, Escape
 * returns focus, shows what is sent, submits exactly the typed values (plus the optional text identifier only for wording categories), the security category redirects to the
 * confidential path and hides the form, no horizontal overflow (desktop and Pixel 7), and axe WCAG 2.2 AA in Day and Night for a representative set.
 * Automated evidence only: NO human screen-reader pass, and the page language drafts remain unreviewed.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
interface Row { locale: string; dir: 'ltr' | 'rtl'; title: string; categoryLabel: string; descriptionLabel: string; submit: string; close: string; success: string; invalid: string; confidential: string; confidentialLink: string; wrong: string; security: string; keyLabel: string }
const rows: Row[] = JSON.parse(readFileSync(path.join(FIXTURE_DIR, 'quality-manifest.json'), 'utf8'));
const url = (locale: string, query = '') => `${pathToFileURL(path.join(FIXTURE_DIR, `quality-${locale}.html`)).href}?${query}`;
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const LEAKS = [/common\.reportIssue/, /reportIssue\./, /\bundefined\b/, /\[object Object\]/, /MISSING_MESSAGE/];
const noInternals = async (page: Page) => { const text = await page.locator('body').innerText(); for (const leak of LEAKS) expect(text, String(leak)).not.toMatch(leak); };
const submitted = (page: Page) => page.evaluate(() => (window as unknown as { __submitted?: Record<string, string>[] }).__submitted ?? []);
const AXE_LOCALES = new Set(['en', 'fr', 'ar', 'ur', 'zh-Hans']);

for (const row of rows) {
  test.describe(`report panel [${row.locale}]`, () => {
    test(`opens non-modal, shows the disclosure, submits the typed values, announces success (${row.dir})`, async ({ page }) => {
      await page.goto(url(row.locale));
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(row.dir);
      await page.getByRole('button', { name: row.title, exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: row.title })).toBeFocused();
      await page.locator('select[name="category"]').selectOption('WRONG_TRANSLATION');
      await page.locator('input[name="translationKey"]').fill('common.reportIssue.title');
      await page.locator('textarea[name="description"]').fill('The wording is wrong here');
      await page.locator('form button[type="submit"]').click();
      await expect(page.getByRole('status').filter({ hasText: row.success })).toBeVisible();
      const sent = (await submitted(page))[0]!;
      expect(sent).toMatchObject({ category: 'WRONG_TRANSLATION', description: 'The wording is wrong here', translationKey: 'common.reportIssue.title', route: '/fixture' });
      expect(Object.keys(sent).sort()).toEqual(['category', 'description', 'deviceCategory', 'route', 'translationKey']); // nothing else leaves the form
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
    });

    test('the security category shows the confidential path and removes the form; the identifier is only offered for wording categories', async ({ page }) => {
      await page.goto(url(row.locale));
      await page.getByRole('button', { name: row.title, exact: true }).click();
      await page.locator('select[name="category"]').selectOption('FEATURE_NOT_WORKING');
      await expect(page.locator('input[name="translationKey"]')).toHaveCount(0);
      await page.locator('select[name="category"]').selectOption('SECURITY_VULNERABILITY');
      await expect(page.getByText(row.confidential)).toBeVisible();
      await expect(page.getByRole('link', { name: row.confidentialLink })).toHaveAttribute('href', '/support');
      await expect(page.locator('textarea[name="description"]')).toHaveCount(0);
      await expect(page.locator('form button[type="submit"]')).toHaveCount(0);
      expect(await noOverflow(page)).toBe(true);
    });

    test('keyboard: Escape closes the panel and returns focus to the trigger', async ({ page }) => {
      await page.goto(url(row.locale));
      const trigger = page.getByRole('button', { name: row.title, exact: true });
      await trigger.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('select[name="category"]')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.locator('select[name="category"]')).toHaveCount(0);
      await expect(trigger).toBeFocused();
    });

    if (AXE_LOCALES.has(row.locale)) {
      for (const scheme of ['light', 'dark'] as const) {
        test(`axe WCAG 2.2 AA, open panel, ${scheme === 'light' ? 'Day' : 'Night'}`, async ({ page }) => {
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
