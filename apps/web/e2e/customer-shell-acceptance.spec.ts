import { pauseCustomerGuide } from './helpers/guidance';
import { test, expect, type Page } from '@playwright/test';
import { measure } from '../ux-acceptance/measure';

/**
 * GLOBAL-UX-02-OD-03 batch 3/4: the authenticated CUSTOMER workspace on the disposable customer-auth fixture (real registration,
 * mailbox confirmation and sign-in; synthetic account). Every customer route is measured at the ten acceptance widths in light
 * and dark, then in Arabic (RTL) and at 200% text. The customer is the simplified experience: its navigation must never
 * contain a business-console or platform destination, and the header must hold only the back arrow, the route title and
 * contextual icons.
 */
test.skip(
  process.env.CUSTOMER_AUTH_R5_TEST_ONLY !== 'true',
  'Disposable customer-auth fixture only',
);
test.describe.configure({ mode: 'serial' });
test.setTimeout(600_000);

const api = 'http://127.0.0.1:8792';
const fixtureHeaders = {
  Authorization: `Bearer ${process.env.CUSTOMER_AUTH_R5_MAILBOX_TOKEN ?? ''}`,
};
const recipient = (process.env.E2E_CUSTOMER_EMAIL ?? '').replace('@', '-shell@');
const password = process.env.E2E_CUSTOMER_PASSWORD ?? '';
const WIDTHS = [320, 360, 375, 390, 412, 768, 1024, 1280, 1440, 1920];
const ROUTES = [
  'community',
  'messages',
  'notifications',
  'profile',
  // CX-LOYALTY-UNIFIED-01: /qr is a redirect to loyalties (asserted below); loyalties is the unified My Loyalty page.
  'loyalties',
  'surveys',
  'settlements',
].map((r) => `/loyalty/dashboard/${r}`);

async function confirmationLink(page: Page, address: string): Promise<string> {
  const response = await page.request.get(
    `${api}/__test/mailbox?recipient=${encodeURIComponent(recipient)}`,
    { headers: fixtureHeaders },
  );
  expect(response.status()).toBe(200);
  const messages = (await response.json()).messages as Array<{ html: string }>;
  const link = [...messages]
    .reverse()
    .find((m) => m.html.includes('/loyalty/signup/verify'))
    ?.html.match(/href="([^"]+)"/)?.[1];
  expect(Boolean(link)).toBe(true);
  return link!.replaceAll('&amp;', '&');
}

test('customer workspace: all routes, ten widths, light/dark, RTL, 200% text', async ({ page }) => {
  const reset = await page.request.post(`${api}/__test/reset-acceptance-budgets`, {
    headers: fixtureHeaders,
    data: {},
  });
  expect(reset.ok()).toBe(true);
  await page.goto('/loyalty/signup');
  await page.getByLabel('Name', { exact: true }).fill('Synthetic shell customer');
  await page.getByLabel('Email', { exact: true }).fill(recipient);
  await page.getByLabel('Choose a password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await confirmationLink(page, recipient));
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);
  await pauseCustomerGuide(page);
  await page.goto('/loyalty/dashboard/qr');
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);

  const failures: string[] = [];
  const hydration: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /hydrat/i.test(m.text())) hydration.push(m.text().slice(0, 140));
  });
  const check = async (route: string, tag: string, widths: number[], dir: 'ltr' | 'rtl') => {
    await page.setViewportSize({ width: widths[0]!, height: 900 });
    const response = await page.goto(route);
    if (response && response.status() >= 400) {
      failures.push(`${tag} ${route}: status ${response.status()}`);
      return;
    }
    await page
      .locator('[data-testid="context-title"]')
      .first()
      .waitFor({ state: 'visible', timeout: 15_000 })
      .catch(() => undefined);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(250);
      const m = await measure(page, route, width, tag);
      const dirNow = await page.evaluate(() => document.documentElement.dir || 'ltr');
      const foreign = m.navLinks.filter((l) => /^\/(dashboard|platform|cashier)(\/|$)/.test(l));
      const problems = [
        m.overflow > 1 && `overflow ${m.overflow}`,
        m.overlaps > 0 && `overlaps ${m.overlapDetail.join('|')}`,
        m.rawKeys.length > 0 && `raw keys ${m.rawKeys.join(',')}`,
        m.headerTitle === '' && 'empty header title',
        m.backControls > 1 && 'duplicate back controls',
        m.textBackLinks > 0 && 'text back link',
        foreign.length > 0 && `non-customer destinations ${foreign.join(',')}`,
        dirNow !== dir && `dir ${dirNow}`,
      ].filter(Boolean);
      if (problems.length) failures.push(`${tag} ${route} @${width}: ${problems.join('; ')}`);
    }
  };
  for (const theme of ['light', 'dark'] as const) {
    await page
      .context()
      .addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    for (const route of ROUTES) await check(route, theme, WIDTHS, 'ltr');
  }
  await page.context().addCookies([
    { name: 'tentaship-theme', value: 'light', url: 'http://localhost:3000' },
    { name: 'ff_locale', value: 'ar', url: 'http://localhost:3000' },
  ]);
  for (const route of ROUTES.slice(0, 5)) await check(route, 'ar', [320, 390, 1280], 'rtl');
  await page
    .context()
    .addCookies([{ name: 'ff_locale', value: 'en', url: 'http://localhost:3000' }]);
  for (const route of ROUTES.slice(0, 5)) {
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto(route);
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(400);
    const m = await measure(page, route, 320, 'text200');
    if (m.overflow > 1) failures.push(`text200 ${route} @320: overflow ${m.overflow}`);
    if (m.rawKeys.length) failures.push(`text200 ${route}: raw keys`);
  }
  if (hydration.length)
    failures.push(`hydration mismatches: ${hydration.length} e.g. ${hydration[0]}`);
  // RESTRICTED shell: the same customer now requests account deletion. Only the pending-deletion page is reachable and it is held to the same standard.
  await page
    .context()
    .addCookies([{ name: 'ff_locale', value: 'en', url: 'http://localhost:3000' }]);
  await page.goto('/loyalty/dashboard/profile/manage');
  await page.locator('#deletion-password').fill(password);
  await page.getByRole('checkbox', { name: /I understand that all sessions/ }).check();
  await page.getByRole('button', { name: 'Request account deletion' }).click();
  await expect(page).toHaveURL(/\/loyalty\/login\?next=/);
  await page.goto('/loyalty/login/email?next=%2Floyalty%2Fdeletion%2Fpending');
  await page.getByLabel('Email', { exact: true }).fill(recipient);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/loyalty\/deletion\/pending/);

  for (const theme of ['light', 'dark'] as const) {
    await page
      .context()
      .addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/loyalty/deletion/pending');
    await expect(
      page.getByRole('heading', { name: 'Your account deletion is pending' }),
    ).toBeVisible();
    for (const width of [320, 360, 390, 768, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(200);
      const m = await measure(page, '/loyalty/deletion/pending', width, theme);
      const foreign = m.navLinks.filter((l) =>
        /^\/(dashboard|platform|cashier|loyalty\/dashboard)(\/|$)/.test(l),
      );
      const problems = [
        m.overflow > 1 && `overflow ${m.overflow}`,
        m.overlaps > 0 && `overlaps ${m.overlapDetail.join('|')}`,
        m.rawKeys.length > 0 && `raw keys ${m.rawKeys.join(',')}`,
        foreign.length > 0 && `dashboard links ${foreign.join(',')}`,
      ].filter(Boolean);
      if (problems.length) failures.push(`${theme} @${width}: ${problems.join('; ')}`);
    }
  }
  for (const route of [
    '/loyalty/dashboard',
    '/loyalty/dashboard/community',
    '/loyalty/dashboard/profile',
  ]) {
    await page.goto(route);
    if (!/\/loyalty\/deletion\/pending/.test(page.url()))
      failures.push(`restricted customer reached ${route} -> ${new URL(page.url()).pathname}`);
  }

  console.log(`[ux] customer failures: ${failures.length}\n${failures.join('\n')}`);
  expect(failures).toEqual([]);
});
