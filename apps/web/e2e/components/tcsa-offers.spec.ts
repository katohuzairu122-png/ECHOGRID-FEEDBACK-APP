import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * HFR-11-R03: the customer's TCSA offers screen (claim, tickets) hydrated in a real browser with stubbed server actions and synthetic data. Proves offers and tickets
 * render, a failed or switched-off read is stated (never an empty list), claiming sends only the offer id, touch targets, Day/Night, Arabic RTL and no horizontal
 * overflow from 320 px with a very long product name. Server rules (audience, entitlement, qualification) are covered by the API suites.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
type L = 'en' | 'ar';
const open = async (page: Page, locale: L, state: string, theme: 'light' | 'dark' = 'dark') => {
  await page.goto(`${pathToFileURL(path.join(FIXTURE_DIR, `tcsa-offers-interactive-${locale}.html`)).href}?state=${state}&theme=${theme}`);
  await expect(page.locator('#root > *').first()).toBeVisible();
};
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

for (const locale of ['en', 'ar'] as const) {
  test.describe(`Customer offers ${locale}`, () => {
    test(`offers and tickets render; claim sends only the id; targets are comfortable (${locale})`, async ({ page }) => {
      await open(page, locale, 'ok');
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      await expect(page.getByTestId('offer-o1')).toBeVisible();
      await expect(page.getByTestId('product-o2')).toBeVisible();
      await expect(page.getByTestId('ticket-t1')).toBeVisible();
      // o3 is already claimed (ticket t1 holds it): no claim button on it; o1 and o2 have one.
      await expect(page.getByTestId('offer-o3').getByRole('button')).toHaveCount(0);
      const claim = page.getByTestId('offer-o1').getByRole('button');
      expect((await claim.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await claim.click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __claimed?: string[] }).__claimed ?? [])).toEqual(['o1']);
      expect(await noOverflow(page)).toBe(true);
    });

    test(`a failed claim is stated on that offer (${locale})`, async ({ page }) => {
      await open(page, locale, 'error');
      await page.getByTestId('offer-o1').getByRole('button').click();
      await expect(page.getByTestId('offer-o1').getByRole('alert')).toBeVisible();
    });

    test(`switched-off and unavailable reads are stated, never an empty list; empty is its own state (${locale})`, async ({ page }) => {
      await open(page, locale, 'off');
      await expect(page.getByRole('status')).toHaveAttribute('data-state', 'off');
      await expect(page.getByTestId('offers-empty')).toHaveCount(0);
      await open(page, locale, 'unavailable');
      await expect(page.getByRole('status')).toHaveAttribute('data-state', 'unavailable');
      await open(page, locale, 'empty');
      await expect(page.getByTestId('offers-empty')).toBeVisible();
      await expect(page.getByTestId('tickets-empty')).toBeVisible();
    });

    for (const width of [320, 375, 768, 1920]) {
      test(`Day and Night fit at ${width} px with a very long product name (${locale})`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        for (const theme of ['light', 'dark'] as const) {
          await open(page, locale, 'ok', theme);
          await expect(page.getByTestId('product-o2')).toBeVisible();
          expect(await noOverflow(page)).toBe(true);
        }
      });
    }
  });
}
