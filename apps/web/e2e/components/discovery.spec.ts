import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * TSH-OD-02 Group 5: the redesigned Shuffle discovery screens in a REAL browser, in every one of the 16 interface languages (LTR and RTL): the customer
 * preferences form and the business participation form (hydrated, stubbed actions) and the analytics panel (static render of its three states). Proves
 * the choices are voluntary and unticked by default, exactly what would be submitted, translated status and error messages, no internal keys, no horizontal
 * overflow (desktop and Pixel 7), and axe WCAG 2.2 AA in Day and Night for a representative set. This is automated evidence only: NO human screen-reader pass.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
interface Row { locale: string; dir: 'ltr' | 'rtl'; save: string; clear: string; saved: string; cleared: string; unavailable: string; optIn: string; withdraw: string; optedIn: string; withdrawnDone: string; bizUnavailable: string; hidden: string }
const rows: Row[] = JSON.parse(readFileSync(path.join(FIXTURE_DIR, 'discovery-manifest.json'), 'utf8'));
const url = (file: string, query = '') => `${pathToFileURL(path.join(FIXTURE_DIR, file)).href}?${query}`;
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const LEAKS = [/common\.discovery/, /discovery\.(customer|business)/, /\bundefined\b/, /\[object Object\]/, /\bFAILED\b/, /MISSING_MESSAGE/, /\bat .*\(.*:\d+:\d+\)/];
const noInternals = async (page: Page) => { const text = await page.locator('body').innerText(); for (const leak of LEAKS) expect(text, String(leak)).not.toMatch(leak); };
const submitted = (page: Page) => page.evaluate(() => (window as unknown as { __submitted?: { name: string; fields: [string, string][] }[] }).__submitted ?? []);
const AXE_LOCALES = new Set(['en', 'fr', 'ar', 'ur', 'zh-Hans']);

for (const row of rows) {
  test.describe(`discovery screens [${row.locale}]`, () => {
    test(`customer preferences: voluntary, translated, submits exactly the choices (${row.dir})`, async ({ page }) => {
      await page.goto(url(`discovery-${row.locale}.html`, 'view=prefs'));
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(row.dir);
      await expect(page.getByRole('button', { name: row.save, exact: true })).toBeVisible();
      for (const box of await page.getByRole('checkbox').all()) await expect(box).not.toBeChecked(); // nothing pre-selected
      await expect(page.locator('input[name="latitude"], input[name="longitude"], input[name="address"]')).toHaveCount(0); // no device location
      await page.locator('#discover-country').selectOption('GB');
      await page.locator('#discover-city').fill('London');
      await page.getByRole('checkbox').first().check();
      await page.getByRole('button', { name: row.save, exact: true }).click();
      await expect(page.getByRole('status')).toHaveText(row.saved);
      const sent = (await submitted(page))[0]!;
      expect(sent.name).toBe('save');
      expect(sent.fields).toEqual(expect.arrayContaining([['countryCode', 'GB'], ['city', 'London'], ['interest', '11111111-1111-4111-8111-111111111111']]));
      await page.getByRole('button', { name: row.clear, exact: true }).click();
      await expect(page.getByRole('status')).toHaveText(row.cleared);
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
    });

    test('customer preferences: a failure shows one translated message and keeps what was typed', async ({ page }) => {
      await page.goto(url(`discovery-${row.locale}.html`, 'view=prefs&mode=error'));
      await page.locator('#discover-city').fill('Leeds');
      await page.getByRole('checkbox').first().check();
      await page.getByRole('button', { name: row.save, exact: true }).click();
      await expect(page.getByRole('alert')).toHaveText(row.unavailable);
      await expect(page.locator('#discover-city')).toHaveValue('Leeds');
      await expect(page.getByRole('checkbox').first()).toBeChecked();
      await noInternals(page);
    });

    test('business participation: unticked, opt-in needs the acknowledgement, withdrawal is one click', async ({ page }) => {
      await page.goto(url(`discovery-${row.locale}.html`, 'view=optin'));
      const ack = page.getByRole('checkbox');
      await expect(ack).not.toBeChecked();
      await expect(ack).toBeEnabled();
      await page.getByRole('button', { name: row.optIn, exact: true }).click();
      await expect(page.getByRole('status')).toHaveText(row.optedIn);
      expect((await submitted(page))[0]!.fields).toEqual(expect.arrayContaining([['intent', 'opt_in']]));
      await page.goto(url(`discovery-${row.locale}.html`, 'view=participating'));
      await page.getByRole('button', { name: row.withdraw, exact: true }).click();
      await expect(page.getByRole('status')).toHaveText(row.withdrawnDone);
      expect((await submitted(page))[0]!.fields).toEqual(expect.arrayContaining([['intent', 'withdraw']]));
      await page.goto(url(`discovery-${row.locale}.html`, 'view=ineligible'));
      await expect(page.getByRole('checkbox')).toBeDisabled();
      await expect(page.getByRole('button', { name: row.optIn, exact: true })).toBeDisabled();
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
    });

    test('analytics: a figure from a small group is shown as hidden, never as a number', async ({ page }) => {
      await page.goto(url(`discovery-analytics-suppressed-${row.locale}.html`));
      await expect(page.getByTestId('discovery-analytics')).toContainText(row.hidden);
      await expect(page.getByTestId('discovery-analytics').locator('dd')).toHaveCount(2);
      const text = await page.getByTestId('discovery-analytics').innerText();
      expect(text).not.toMatch(/\b(42|318)\b/);
      await page.goto(url(`discovery-analytics-advanced-${row.locale}.html`));
      await expect(page.getByTestId('discovery-analytics')).toContainText(row.hidden);
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
    });

    if (AXE_LOCALES.has(row.locale)) {
      for (const theme of (process.env.G5_THEMES ?? 'light,dark').split(',') as ('light' | 'dark')[]) {
        test(`axe WCAG 2.2 AA, ${theme}, all discovery views`, async ({ browser }) => {
          const context = await browser.newContext({ colorScheme: theme, viewport: { width: 390, height: 900 } });
          const page = await context.newPage();
          for (const file of [`discovery-${row.locale}.html`, `discovery-analytics-shown-${row.locale}.html`, `discovery-analytics-advanced-${row.locale}.html`]) {
            for (const view of file.startsWith('discovery-analytics') ? [''] : ['view=prefs&filled=1', 'view=optin']) {
              await page.goto(url(file, view));
              await page.evaluate((t) => { document.documentElement.setAttribute('data-theme', t); document.querySelector('[data-ws-root]')?.setAttribute('data-ws-theme', t); }, theme);
              await page.waitForTimeout(600);
              const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
              expect(result.violations.map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(" ") + " " + (n.any[0]?.message ?? "")).join(" | ")}`), `${file} ${view} ${theme}`).toEqual([]);
            }
          }
          await context.close();
        });
      }
    }
  });
}
