import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { shot } from './shot-manifest';

/**
 * OD-37 block 6: the customer's "Show QR" action on a loyalty card, in a REAL browser with the hydrated component (server actions stubbed with synthetic
 * credentials). Covers the valid, expired, unavailable and unauthorized states, mobile usability, Arabic RTL, Day and Night. The server-side rules
 * (identity-only token, expiry, revocation, scan awards nothing) are tested in the API suites; this proves the interface.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
type L = 'en' | 'ar';
const open = async (page: Page, locale: L, state: string, theme: 'light' | 'dark' = 'dark') => {
  await page.goto(`${pathToFileURL(path.join(FIXTURE_DIR, `qr-interactive-${locale}.html`)).href}?state=${state}&theme=${theme}`);
  await expect(page.getByTestId('card-show-qr')).toBeVisible();
};
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const meta = (locale: L, theme: 'day' | 'night', state: string) => ({ interfaceName: `show-qr-${state}`, fixture: `qr-interactive-${locale}.html?state=${state}`, programmeType: 'LP-01', template: 'default', language: locale, theme, dataSource: 'synthetic hydrated component fixture (stubbed server actions)' as const });

for (const locale of ['en', 'ar'] as const) {
  test.describe(`Show QR ${locale}`, () => {
    test(`valid: the action is prominent, no credential is in the page until it is opened, then the QR and the "not proof" note show (${locale})`, async ({ page }, info) => {
      await open(page, locale, 'ok');
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      expect(await page.content()).not.toContain('synthetic-identity-token');
      const button = page.getByTestId('card-show-qr');
      const box = (await button.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44); // comfortable touch target
      await button.click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator('svg').first()).toBeVisible(); // the QR image
      await expect(dialog.getByTestId('card-qr-note')).toBeVisible();
      await expect(dialog.getByText('synthetic-identity-token-0001')).toBeAttached(); // manual-entry token lives only inside the opened dialog
      const vp = page.viewportSize()!;
      const d = (await dialog.boundingBox())!;
      expect(d.x).toBeGreaterThanOrEqual(0);
      expect(d.x + d.width).toBeLessThanOrEqual(vp.width + 1);
      expect(await noOverflow(page)).toBe(true);
      await shot(page, info, meta(locale, 'night', 'valid'), { fullPage: false });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page.getByText('synthetic-identity-token-0001')).toHaveCount(0); // dropped when closed
    });

    test(`valid in Day mode (${locale})`, async ({ page }, info) => {
      await open(page, locale, 'ok', 'light');
      await page.getByTestId('card-show-qr').click();
      await expect(page.getByRole('dialog').locator('svg').first()).toBeVisible();
      await shot(page, info, meta(locale, 'day', 'valid'), { fullPage: false });
    });

    test(`expired credential is renewed, never shown stale (${locale})`, async ({ page }, info) => {
      await open(page, locale, 'expired');
      await page.getByTestId('card-show-qr').click();
      await expect(page.getByText('synthetic-renewed-token-1')).toBeAttached();
      await expect(page.getByText('synthetic-expired-token')).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as { __renewals: number }).__renewals)).toBeGreaterThanOrEqual(1);
      await shot(page, info, meta(locale, 'night', 'expired-renewed'), { fullPage: false });
    });

    test(`unavailable: clear message and a retry (${locale})`, async ({ page }, info) => {
      await open(page, locale, 'unavailable');
      await page.getByTestId('card-show-qr').click();
      await expect(page.getByTestId('card-qr-error')).toBeVisible();
      await expect(page.getByRole('dialog').locator('svg')).toHaveCount(0);
      await expect(page.getByRole('dialog').getByRole('button')).toHaveCount(2); // retry + close
      await shot(page, info, meta(locale, 'night', 'unavailable'), { fullPage: false });
    });

    test(`unauthorized: sign-in message, no QR, no retry (${locale})`, async ({ page }, info) => {
      await open(page, locale, 'unauthorized');
      await page.getByTestId('card-show-qr').click();
      await expect(page.getByTestId('card-qr-error')).toBeVisible();
      await expect(page.getByRole('dialog').locator('svg')).toHaveCount(0);
      await expect(page.getByRole('dialog').getByRole('button')).toHaveCount(1); // close only
      await shot(page, info, meta(locale, 'night', 'unauthorized'), { fullPage: false });
    });
  });
}
