import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { settleApiBudget } from './api-budget';
import { pauseGuideIfOffered } from './guide';
import authEn from '../messages/en/auth.json';
import dashboardEn from '../messages/en/dashboard.json';
import b2bEn from '../messages/en/b2b.json';

/**
 * TSL-UX-B2B-R01A in a REAL browser against the W4 local stack (disposable database, synthetic owner): the Business Network workspace has independent
 * routes with Discover as the entry, a persistent contextual panel on desktop and a two-level drawer on narrow screens. Also records the API requests each
 * navigation costs and the real screenshots the acceptance review needs. No data beyond the synthetic signup is written.
 */
const origin = 'http://localhost:3000';
const nav = b2bEn.nav;
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', process.env.PGPORT ?? '5432', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], {
  encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' },
}).trim();
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const budget = async () => ((await (await fetch('http://127.0.0.1:8788/__w4/budget')).json()) as { recent: number }).recent;
const shots = process.env.R01A_SHOTS;
const ROUTES = [
  ['/dashboard/network', nav.discover], ['/dashboard/network/procurement', nav.procurement], ['/dashboard/network/inquiries', null],
  ['/dashboard/network/partnerships', nav.partnerships], ['/dashboard/network/collaboration', nav.collaboration], ['/dashboard/network/notifications', nav.notifications],
  ['/dashboard/network/overview', nav.overview], ['/dashboard/network/settings', nav.settings],
] as const;

test.beforeEach(settleApiBudget);

async function signedInOwner(page: Page, slug: string) {
  await page.goto('/signup?role=business');
  await page.getByLabel(authEn.signup.fullNameLabel, { exact: true }).fill('Synthetic Network Owner');
  await page.getByLabel(authEn.signup.emailLabel, { exact: true }).fill(`${slug}@example.test`);
  await page.getByTestId('signup-next').click();
  await page.getByLabel(authEn.signup.passwordLabel, { exact: true }).fill('a-strong-test-password');
  await page.locator('#acceptTerms').check();
  await page.getByRole('button', { name: authEn.signup.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT status FROM users WHERE email = '${slug}@example.test'`)).toBe('invited');
  sql(`UPDATE users SET status = 'active', email_verified_at = now() WHERE email = '${slug}@example.test'`);
  await page.goto('/login?role=business');
  await page.getByLabel(authEn.login.emailLabel, { exact: true }).fill(`${slug}@example.test`);
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill('a-strong-test-password');
  await page.getByRole('button', { name: authEn.login.submit, exact: true }).click();
  await page.getByLabel(dashboardEn.createBusiness.nameLabel, { exact: true }).fill('Network W4 Cafe');
  await page.getByRole('button', { name: dashboardEn.createBusiness.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`)).not.toBe('');
}

test('Business Network: independent routes, Discover entry, contextual panel, two-level drawer, request cost and screenshots', async ({ page, context }) => {
  test.setTimeout(420_000);
  const slug = 'w4n-' + randomUUID();
  await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedInOwner(page, slug);

  const cost: string[] = [];
  await test.step('desktop: Discover is the entry, the contextual panel is persistent and the active route is highlighted', async () => {
    await page.goto('/dashboard/network', { waitUntil: 'networkidle' });
    await pauseGuideIfOffered(page);
    await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(nav.discover);
    const panel = page.getByTestId('network-context-nav');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('link')).toHaveCount(8);
    await expect(panel.getByRole('link', { name: nav.discover, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('network-discover-tabs')).toBeVisible();
    await expect(page.getByTestId('feature-menu-button')).toBeHidden();
    expect(await noOverflow(page)).toBe(true);
    if (shots) await page.screenshot({ path: `${shots}/discover-1440-light.png` });
  });

  await test.step('client navigation between routes keeps the panel mounted and costs API requests per route only', async () => {
    // The proxy reports a rolling 60 s window; wait for the signup burst to leave it so each delta below is this navigation's own cost.
    if (shots) for (let i = 0; i < 90 && (await budget()) > 2; i += 1) await page.waitForTimeout(1000); // measurement mode only (R01A_SHOTS); never in CI
    await page.evaluate(() => { (window as unknown as { __r01a: number }).__r01a = 1; });
    const panel = page.getByTestId('network-context-nav');
    for (const [href, title] of ROUTES.slice(1)) {
      const before = await budget();
      await panel.locator(`a[href="${href}"]`).click();
      await expect(page).toHaveURL(new RegExp(`${href}$`));
      await page.waitForLoadState('networkidle');
      await pauseGuideIfOffered(page);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      if (title) await expect(page.getByRole('heading', { level: 1 }).first()).toHaveText(title);
      await expect(panel.locator(`a[href="${href}"]`)).toHaveAttribute('aria-current', 'page');
      cost.push(`${href}: ${(await budget()) - before} API requests`);
      expect(await noOverflow(page)).toBe(true);
    }
    expect(await page.evaluate(() => (window as unknown as { __r01a?: number }).__r01a)).toBe(1); // never a full document load
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard\/network\/overview$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/dashboard\/network\/settings$/);
  });

  await test.step('collapse is local: no request', async () => {
    const before = await budget();
    await page.getByTestId('network-context-toggle').click();
    await expect(page.getByTestId('network-context-nav')).toHaveAttribute('data-collapsed', 'true');
    await page.getByTestId('network-context-toggle').click();
    await expect(page.getByTestId('network-context-nav')).toHaveAttribute('data-collapsed', 'false');
    expect((await budget()) - before).toBe(0);
  });

  await test.step('deep link to a route opens it directly with the correct highlight', async () => {
    await page.goto('/dashboard/network/notifications', { waitUntil: 'networkidle' });
    await expect(page.getByTestId('network-context-nav').getByRole('link', { name: nav.notifications, exact: true })).toHaveAttribute('aria-current', 'page');
  });

  await test.step('mobile: one hierarchical drawer, global list behind the back control, no request to open or close', async () => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/dashboard/network', { waitUntil: 'networkidle' });
    await pauseGuideIfOffered(page);
    await expect(page.getByTestId('network-context-nav')).toBeHidden();
    if (shots) await page.waitForTimeout(3000); // measurement mode: let background polling settle so only the menu's own cost is counted
    const before = await budget();
    const seen: string[] = [];
    const onRequest = (r: { url(): string; method(): string }) => seen.push(`${r.method()} ${r.url().replace(origin, '')}`);
    page.on('request', onRequest);
    await page.getByTestId('feature-menu-button').click();
    const menu = page.getByTestId('feature-menu');
    await expect(menu.getByRole('link', { name: nav.discover, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(menu.getByRole('link')).toHaveCount(8);
    if (shots) await page.screenshot({ path: `${shots}/drawer-context-375-light.png` });
    await menu.getByTestId('feature-menu-all-workspaces').click();
    await expect(menu.getByTestId('feature-menu-global')).toBeVisible();
    await expect(menu.getByTestId('feature-menu-parent')).toHaveAttribute('aria-current', 'page');
    if (shots) await page.screenshot({ path: `${shots}/drawer-global-375-light.png` });
    await menu.getByTestId('feature-menu-parent').click();
    await expect(menu.getByRole('link', { name: nav.inquiries, exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    page.off('request', onRequest);
    console.log('R01A_MENU_REQUESTS ' + JSON.stringify(seen) + ' api=' + ((await budget()) - before));
    expect((await budget()) - before).toBe(0);
    await page.getByTestId('feature-menu-button').click();
    await page.getByTestId('feature-menu').getByRole('link', { name: nav.settings, exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/network\/settings$/);
    await expect(page.getByTestId('feature-menu')).toHaveCount(0);
  });

  await test.step('real screenshots at the required widths, light and dark, and Arabic RTL; no horizontal overflow', async () => {
    for (const width of [320, 375, 768, 1440, 1920]) {
      await page.setViewportSize({ width, height: width < 700 ? 800 : 900 });
      for (const theme of ['light', 'dark'] as const) {
        await context.addCookies([{ name: 'tentaship-theme', value: theme, url: origin }]);
        await page.goto('/dashboard/network', { waitUntil: 'networkidle' });
        await pauseGuideIfOffered(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        expect(await noOverflow(page), `${width} ${theme}`).toBe(true);
        if (shots) await page.screenshot({ path: `${shots}/discover-${width}-${theme}.png` });
      }
    }
    await context.addCookies([{ name: 'ff_locale', value: 'ar', url: origin }, { name: 'tentaship-theme', value: 'dark', url: origin }]);
    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      await page.goto('/dashboard/network', { waitUntil: 'networkidle' });
      await pauseGuideIfOffered(page);
      expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
      expect(await noOverflow(page)).toBe(true);
      if (shots) await page.screenshot({ path: `${shots}/discover-${width}-ar-rtl.png` });
    }
  });
  console.log('R01A_COST\n' + cost.join('\n'));
});
