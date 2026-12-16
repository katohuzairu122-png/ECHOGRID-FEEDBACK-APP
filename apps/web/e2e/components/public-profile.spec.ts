import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * BDPN-FIX-03C: the real business public-listing form in a REAL browser, in every one of the 16 interface languages (LTR and RTL), with a stubbed server action
 * that answers like the API's field-level validation. Proves: the refused fields are marked, explained in the page language, the first one is focused, nothing
 * typed is lost, no internal code / key path / stack is shown, and there is no horizontal overflow. Desktop and Pixel 7.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
interface Row { locale: string; dir: 'ltr' | 'rtl'; contactPattern: string; invalidCountry: string; invalidUrl: string; failed: string }
const rows: Row[] = JSON.parse(readFileSync(path.join(FIXTURE_DIR, 'public-profile-manifest.json'), 'utf8'));
const open = (page: Page, locale: string, query = '') => page.goto(`${pathToFileURL(path.join(FIXTURE_DIR, `public-profile-${locale}.html`)).href}?${query}`);
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const LEAKS = [/PROFILE_VALIDATION/, /contact_pattern/, /invalid_country/, /invalid_host/, /translations\[\d+\]/, /\bundefined\b/, /\[object Object\]/, /dashboard\.publicProfile/, /fieldErrors\./, /\bat .*\(.*:\d+:\d+\)/];
const expectNoInternals = async (page: Page) => { const text = await page.locator('body').innerText(); for (const leak of LEAKS) expect(text, String(leak)).not.toMatch(leak); };

for (const row of rows) {
  test.describe(`public listing form [${row.locale}]`, () => {
    test(`field errors are marked, explained, focused and preserved (${row.dir})`, async ({ page }) => {
      await open(page, row.locale);
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(row.dir);
      await page.locator('#pp-name-en').fill('Cafe Aroma');
      await page.locator('#pp-summary-en').fill('Call 0123 456 7890');
      await page.locator('#pp-loc-label-0').fill('Main shop');
      await page.locator('#pp-loc-city-0').fill('London');
      await page.locator('#pp-loc-country-0').fill('ZZ');
      await page.locator('#pp-website').fill('https://bad');
      await page.locator('button[type="submit"][value="save"]').click();

      const errors = page.getByTestId('field-error');
      await expect(errors).toHaveCount(3);
      const texts = await errors.allTextContents();
      expect(texts).toContain(row.contactPattern);
      expect(texts).toContain(row.invalidCountry);
      expect(texts).toContain(row.invalidUrl);

      const summary = page.locator('#pp-summary-en');
      await expect(summary).toHaveAttribute('aria-invalid', 'true');
      await expect(summary).toHaveAttribute('aria-describedby', 'pp-summary-en-error');
      await expect(summary).toBeFocused(); // the first refused field takes focus
      await expect(page.locator('#pp-name-en')).not.toHaveAttribute('aria-invalid', 'true');
      await expect(summary).toHaveValue('Call 0123 456 7890'); // nothing typed was lost
      await expect(page.locator('#pp-loc-country-0')).toHaveValue('ZZ');
      await expect(page.locator('#pp-website')).toHaveValue('https://bad');
      for (const message of texts) expect(message.trim().length).toBeGreaterThan(0);
      expect(await noOverflow(page)).toBe(true);
      await expectNoInternals(page);
      // Errors are announced: each sits in an alert region.
      await expect(page.locator('[role="alert"][data-testid="field-error"]')).toHaveCount(3);
    });

    test('an unexpected server failure shows one translated message and no internals', async ({ page }) => {
      await open(page, row.locale, 'mode=internal');
      await page.locator('#pp-name-en').fill('Cafe Aroma');
      await page.locator('button[type="submit"][value="save"]').click();
      await expect(page.getByText(row.failed, { exact: true })).toBeVisible();
      await expect(page.getByTestId('field-error')).toHaveCount(0);
      expect(await noOverflow(page)).toBe(true);
      await expectNoInternals(page);
    });
  });
}

test.describe('right-to-left content language', () => {
  for (const ui of ['ar', 'ur'] as const) {
    test(`Arabic listing fields inside a ${ui} page keep their own direction and errors still focus the field`, async ({ page }) => {
      await open(page, ui, 'primary=ar');
      const fieldset = page.locator('fieldset[lang="ar"]');
      await expect(fieldset).toHaveAttribute('dir', 'rtl');
      await page.locator('#pp-name-ar').fill('مقهى');
      await page.locator('#pp-summary-ar').fill('اتصل 0123 456 7890');
      await page.locator('button[type="submit"][value="save"]').click();
      await expect(page.locator('#pp-summary-ar')).toBeFocused();
      await expect(page.locator('#pp-summary-ar')).toHaveValue('اتصل 0123 456 7890');
      expect(await noOverflow(page)).toBe(true);
    });
  }
});
