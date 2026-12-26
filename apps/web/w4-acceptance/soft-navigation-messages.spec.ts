import { expect, test } from '@playwright/test';

/**
 * Regression: the root layout sends only the small shell set of translations on the public entry pages. A client-side navigation from the landing page
 * keeps that layout, so the sign-in page used to render raw keys such as "loyalty.customer.emailAuth.signInDescription" until the visitor reloaded.
 * app/template.tsx now supplies the full catalogue on every non-entry page. Anonymous, no data written.
 */
const origin = 'http://localhost:3000';
const rawKeys = (text: string) => text.match(/\b(?:loyalty|dashboard|auth|common)\.[a-z][A-Za-z]*\.[A-Za-z.]+/g) ?? [];

test('sign-in shows real text after a client-side click from the landing page, and after a reload', async ({ page }) => {
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' });
  await page.locator('a[href="/loyalty/login"]:visible').first().click();
  await page.waitForURL(/\/loyalty\/login/);
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('heading').first()).toBeVisible();
  expect(rawKeys(await page.locator('body').innerText())).toEqual([]);
  await page.locator('a[href^="/loyalty/login/email"]:visible').first().click();
  await page.waitForURL(/\/loyalty\/login\/email/);
  await page.waitForLoadState('networkidle');
  expect(rawKeys(await page.locator('body').innerText())).toEqual([]);
  await page.reload({ waitUntil: 'networkidle' });
  expect(rawKeys(await page.locator('body').innerText())).toEqual([]);
});
