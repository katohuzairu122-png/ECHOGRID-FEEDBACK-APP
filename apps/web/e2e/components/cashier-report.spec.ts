import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * QUALITY-01 batch 5: the real cashier Account "Report an issue" card in a REAL browser in all 16 interface languages (LTR and RTL): it is an inline card (no dialog, no floating
 * trigger), the submit button needs a category, the confidential category is not offered at all, it submits exactly category, description and device (no route, role or identity
 * from the form), announces success, has no horizontal overflow (desktop and Pixel 7), is reachable by keyboard, and passes axe WCAG 2.2 AA in Day and Night for a representative set.
 * Automated evidence only: NO human screen-reader pass, and the page language drafts remain unreviewed.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
interface Row { locale: string; dir: 'ltr' | 'rtl'; title: string; categoryLabel: string; descriptionLabel: string; submit: string; success: string; wrong: string; security: string }
const rows: Row[] = JSON.parse(readFileSync(path.join(FIXTURE_DIR, 'cashier-report-manifest.json'), 'utf8'));
const url = (locale: string) => pathToFileURL(path.join(FIXTURE_DIR, `cashier-report-${locale}.html`)).href;
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const LEAKS = [/common\.reportIssue/, /reportIssue\./, /\bundefined\b/, /\[object Object\]/, /MISSING_MESSAGE/];
const noInternals = async (page: Page) => { const text = await page.locator('body').innerText(); for (const leak of LEAKS) expect(text, String(leak)).not.toMatch(leak); };
const submitted = (page: Page) => page.evaluate(() => (window as unknown as { __submitted?: Record<string, string>[] }).__submitted ?? []);
const AXE_LOCALES = new Set(['en', 'fr', 'ar', 'ur', 'zh-Hans', 'de']);

for (const row of rows) {
  test.describe(`cashier report card [${row.locale}]`, () => {
    test(`is inline, needs a category, submits only the typed values, announces success (${row.dir})`, async ({ page }) => {
      await page.goto(url(row.locale));
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(row.dir);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: row.title })).toBeVisible();
      const send = page.locator('form button[type="submit"]');
      await expect(send).toBeDisabled();
      await page.locator('select[name="category"]').selectOption('WRONG_TRANSLATION');
      await expect(send).toBeEnabled();
      await page.locator('textarea[name="description"]').fill('The wording is wrong here');
      await send.click();
      await expect(page.getByRole('status').filter({ hasText: row.success })).toBeVisible();
      const sent = (await submitted(page))[0]!;
      expect(sent).toMatchObject({ category: 'WRONG_TRANSLATION', description: 'The wording is wrong here' });
      expect(Object.keys(sent).sort()).toEqual(['category', 'description', 'deviceCategory']); // no route, role or identity leaves the form
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
    });

    test('the confidential category is not offered and there is no text-identifier field', async ({ page }) => {
      await page.goto(url(row.locale));
      const values = await page.locator('select[name="category"] option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
      expect(values).not.toContain('SECURITY_VULNERABILITY');
      expect(values.filter((v) => v !== '')).toHaveLength(13); // the fourteen categories minus the confidential one
      await expect(page.locator('input[name="translationKey"]')).toHaveCount(0);
      await expect(page.locator('input[name="route"]')).toHaveCount(0);
    });

    test('keyboard: the fields are reached in order and the form submits from the keyboard', async ({ page }) => {
      await page.goto(url(row.locale));
      await page.locator('select[name="category"]').focus();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Tab');
      await expect(page.locator('textarea[name="description"]')).toBeFocused();
      await page.keyboard.type('Typed with the keyboard');
      await page.keyboard.press('Tab');
      await expect(page.locator('form button[type="submit"]')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('status').filter({ hasText: row.success })).toBeVisible();
    });

    if (AXE_LOCALES.has(row.locale)) {
      for (const scheme of ['light', 'dark'] as const) {
        test(`axe WCAG 2.2 AA, ${scheme === 'light' ? 'Day' : 'Night'}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.goto(url(row.locale));
          await page.locator('select[name="category"]').selectOption('WRONG_TRANSLATION');
          const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
        });
      }
    }
  });
}
