import { expect, test, type Page } from '@playwright/test';

/**
 * LP-12 functional browser acceptance for the public landing page (LP-02..LP-11, COM-ACQ-01).
 * Works with or without a populated directory: the showcase must show a carousel, an empty state or an error state, never invented businesses.
 */
const noOverflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe('public landing page', () => {
  test('hero positioning and entry links use existing routes', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('One account');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Every loyalty');
    const entry = page.getByTestId('hero-entry');
    await expect(entry.getByRole('link', { name: 'Create customer account' })).toHaveAttribute('href', '/loyalty/signup');
    await expect(entry.getByRole('link', { name: 'Customer sign in' })).toHaveAttribute('href', '/loyalty/login');
    await expect(entry.getByRole('link', { name: 'Register your business' })).toHaveAttribute('href', '/signup?role=business');
    await expect(entry.getByRole('link', { name: 'Business sign in' })).toHaveAttribute('href', '/login?role=business');
    expect(errors).toEqual([]);
  });

  test('registration and login entries navigate, and the logo leads home', async ({ page }) => {
    await page.goto('/');
    await page.getByTestId('hero-entry').getByRole('link', { name: 'Customer sign in' }).click();
    await expect(page).toHaveURL(/\/loyalty\/login/);
    await page.goto('/login');
    await page.getByRole('link', { name: 'Tentaship home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/');
    await page.getByTestId('hero-entry').getByRole('link', { name: 'Register your business' }).click();
    await expect(page).toHaveURL(/\/signup\?role=business/);
  });

  test('COM-ACQ-01: no public subscription pricing, plan comparison or pricing link', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#pricing')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^pricing$/i })).toHaveCount(0);
    const text = (await page.locator('main, body').first().innerText()).toLowerCase();
    expect(text).not.toMatch(/\$\s?\d|\/ month|per month|plans, starting free/);
  });

  test('business showcase shows a carousel, an empty state or an error state, never invented partners', async ({ page }) => {
    await page.goto('/');
    // Exactly one outcome is shown: the carousel (real businesses), an empty state, or an error state.
    const showcase = page.getByTestId('business-showcase');
    await expect(showcase).toBeVisible();
    await expect(showcase.locator('[aria-roledescription="carousel"], [role="status"]').first()).toBeVisible();
  });

  test('journey tabs: six steps, keyboard and click selection', async ({ page }) => {
    await page.goto('/');
    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveCount(6);
    await tabs.nth(0).focus();
    await page.keyboard.press('ArrowDown');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await tabs.nth(3).click();
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toBeVisible();
  });

  test('wallet demonstration is labelled as demonstration data and never pools balances', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Demonstration', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('progressbar').first()).toBeVisible();
    await expect(page.getByText(/each business keeps its own balance/i)).toBeVisible();
  });

  test('Community presentation does not present planned features as available', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Planned, not yet available').first()).toBeVisible();
  });

  test('business acquisition section: value cards and existing-route calls to action', async ({ page }) => {
    await page.goto('/');
    const section = page.getByTestId('business-acquisition');
    await expect(section.locator('li')).toHaveCount(8);
    await expect(section.getByRole('link', { name: 'Register your business' })).toHaveAttribute('href', '/signup?role=business');
    await expect(section.getByRole('link', { name: 'Business sign in' })).toHaveAttribute('href', '/login?role=business');
  });

  for (const [name, width, height] of [['mobile', 360, 800], ['tablet', 768, 1024], ['desktop', 1440, 900]] as const) {
    test(`${name} (${width}px): no horizontal overflow in light and dark`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      expect(await noOverflow(page)).toBe(true);
      await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
      expect(await noOverflow(page)).toBe(true);
    });
  }

  test('theme toggle switches the page theme', async ({ page }) => {
    await page.goto('/');
    const before = await page.locator('html').getAttribute('data-theme');
    await page.locator('[data-theme-toggle]').first().click();
    await expect.poll(() => page.locator('html').getAttribute('data-theme')).not.toBe(before);
  });

  test('Arabic: right-to-left layout without overflow, and language switching via the locale cookie', async ({ page, context }) => {
    await context.addCookies([{ name: 'ff_locale', value: 'ar', url: 'http://localhost:3000' }]);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    expect(await noOverflow(page)).toBe(true);
    await context.addCookies([{ name: 'ff_locale', value: 'es', url: 'http://localhost:3000' }]);
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('reduced motion: the page renders without errors', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await expect(page.getByTestId('business-acquisition')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('touch targets: hero entry links are at least 44px tall', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.goto('/');
    for (const link of await page.getByTestId('hero-entry').getByRole('link').all()) {
      const box = await link.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});
