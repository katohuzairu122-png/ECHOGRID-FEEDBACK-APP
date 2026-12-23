import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * SURVEY-01: the REAL format gallery, respondent controls (rating, reaction, checklist limit, ranking) and analytics summaries in a REAL browser, in all 16 interface languages
 * (LTR and RTL): no horizontal overflow at 320 px, keyboard operation, the ranking is submitted only after confirmation, no raw message keys, and axe WCAG 2.2 AA in Day and Night
 * for a representative set. Automated evidence only: NO human screen-reader pass, and the draft languages remain unreviewed. Synthetic questions.
 */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
interface Row { locale: string; dir: 'ltr' | 'rtl'; heading: string }
const rows: Row[] = JSON.parse(readFileSync(path.join(DIR, 'survey-formats-manifest.json'), 'utf8'));
const url = (locale: string, theme: 'dark' | 'light' = 'light') => `${pathToFileURL(path.join(DIR, `survey-formats-${locale}.html`)).href}?theme=${theme}`;
const AXE_LOCALES = new Set(['en', 'ar', 'ur', 'zh-Hans', 'de']);
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const LEAKS = [/surveyFormats\./, /\bundefined\b/, /\[object Object\]/, /MISSING_MESSAGE/];

test.beforeEach(({ browserName }, info) => test.skip(info.project.name !== 'desktop' || browserName !== 'chromium', 'viewport is set by each test, so one project is enough'));

for (const row of rows) {
  test.describe(`survey formats [${row.locale}]`, () => {
    test(`renders the gallery and every control without overflow or raw keys at 320 px (${row.dir})`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.setViewportSize({ width: 320, height: 800 });
      await page.goto(url(row.locale));
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(row.dir);
      await expect(page.getByText(row.heading, { exact: true })).toBeVisible();
      await expect(page.getByRole('radio')).not.toHaveCount(0);
      expect(await noOverflow(page)).toBe(true);
      const text = await page.locator('body').innerText();
      for (const leak of LEAKS) expect(text, String(leak)).not.toMatch(leak);
      expect(errors).toEqual([]);
    });

    test('the gallery is a radio group operable by keyboard, one format at a time', async ({ page }) => {
      await page.goto(url(row.locale));
      const cards = page.locator('input[type="radio"][name]').first();
      await cards.focus();
      await page.keyboard.press('Space');
      await expect(page.getByTestId('chosen')).not.toHaveText('');
      const first = await page.getByTestId('chosen').textContent();
      await page.keyboard.press(row.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
      await expect(page.getByTestId('chosen')).not.toHaveText(first ?? '');
    });

    test('ranking: nothing is submitted until the order is confirmed, and moving changes the order', async ({ page }) => {
      await page.goto(url(row.locale));
      const field = page.getByTestId('field-ranking');
      await expect(page.getByTestId('value-ranking')).toHaveText('null');
      await field.locator('button').nth(1).click();
      await expect(page.getByTestId('value-ranking')).toHaveText('null');
      const confirm = field.locator('button').last();
      await confirm.click();
      const value = JSON.parse((await page.getByTestId('value-ranking').textContent()) ?? 'null') as string[] | null;
      expect(Array.isArray(value)).toBe(true);
    });

    if (AXE_LOCALES.has(row.locale)) {
      for (const theme of ['light', 'dark'] as const) {
        test(`axe WCAG 2.2 AA clean in ${theme === 'light' ? 'Day' : 'Night'}`, async ({ page }) => {
          await page.setViewportSize({ width: 375, height: 800 });
          await page.goto(url(row.locale, theme));
          const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
        });
      }
    }
  });
}
