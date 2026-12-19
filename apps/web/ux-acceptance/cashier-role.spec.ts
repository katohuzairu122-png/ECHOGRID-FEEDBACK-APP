import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { collapseDevelopmentChrome, measureSettled } from './helpers';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { measure } from './measure';

/**
 * GLOBAL-UX-02-OD-03 batch 3: the authenticated CASHIER on the real stack. The owner creates a managed cashier with the real
 * cashier-account API (password re-authentication included); the cashier signs in through the real cashier sign-in with the
 * business code, username and password. Local development serves the cashier app on any host (CASHIER_DEV_ANY_HOST, never
 * honoured in production). The cashier is transaction-first: the header keeps the business and branch (transaction safety) and
 * must hold no language, theme or navigation controls; those live in the Account tab.
 */
const OUT = process.env.UX_OUT ?? path.resolve(__dirname, '../test-results/ux');
const WIDTHS = (process.env.UX_WIDTHS ?? '320,360,390,412,768,1280').split(',').map(Number);
const ROUTES = ['/cashier', '/cashier/redeem', '/cashier/account'];
const API = 'http://localhost:8787/api/v1';
const PASSWORD = 'a-strong-test-password';

test('cashier: transaction-first routes are clean; account menu holds language and theme', async ({
  page,
  browser,
}) => {
  mkdirSync(OUT, { recursive: true });
  const unique = Date.now();
  await collapseDevelopmentChrome(page);
  await signUpBusinessOwner(page, {
    fullName: 'UX Cashier Owner',
    email: `ux-cash-owner-${unique}@example.test`,
    password: PASSWORD,
  });
  await page.getByLabel('Business name').fill(`UX Cashier Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  const access = (await page.context().cookies('http://localhost:3000')).find(
    (c) => c.name === 'ff_access_token',
  )?.value;
  const call = async <T>(
    method: 'get' | 'post',
    url: string,
    headers: Record<string, string>,
    data?: unknown,
  ): Promise<T> => {
    for (let i = 0; i < 5; i++) {
      const res = await page.request[method](`${API}${url}`, { headers, data });
      if (res.status() === 429) {
        await page.waitForTimeout(20_000);
        continue;
      }
      expect(res.ok(), `${method} ${url}: ${(await res.text()).slice(0, 200)}`).toBe(true);
      return ((await res.json()) as { data: T }).data;
    }
    throw new Error(`${url} stayed rate limited`);
  };
  const base = { authorization: `Bearer ${access}`, 'content-type': 'application/json' };
  const businesses = await call<{ id: string }[]>('get', '/businesses', base);
  const biz = { ...base, 'x-business-id': businesses[0]!.id };
  const branch = await call<{ id: string }>('post', '/branches', biz, {
    name: 'Main Counter',
    slug: `main-${unique}`,
    timezone: 'Africa/Kampala',
  });
  const { proof } = await call<{ proof: string }>('post', '/cashier-accounts/reauth', biz, {
    password: PASSWORD,
  });
  const username = `till${String(unique).slice(-6)}`;
  await call(
    'post',
    '/cashier-accounts',
    { ...biz, 'x-reauth-proof': proof },
    { username, displayName: 'UX Cashier', branchId: branch.id, password: PASSWORD },
  );
  const { cashierCode } = await call<{ cashierCode: string }>(
    'get',
    '/cashier-accounts/business-code',
    biz,
  );

  const ctx = await browser.newContext({ baseURL: 'http://localhost:3000' });
  const p = await ctx.newPage();
  await collapseDevelopmentChrome(p);
  const consoleErrors: string[] = [];
  p.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200));
  });
  await p.goto('/cashier/login');
  await p.getByRole('button', { name: /business code instead/i }).click();
  await p.getByLabel(/business code/i).fill(cashierCode);
  await p.getByLabel(/username/i).fill(username);
  await p.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await p.locator('button[type=submit]').click();
  await p.waitForURL(/\/cashier(\/)?$/, { timeout: 40_000 });

  const failures: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await ctx.addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    for (const route of ROUTES) {
      await p.setViewportSize({ width: WIDTHS[0]!, height: 900 });
      for (let attempt = 0; attempt < 3; attempt++) {
        await p.goto(route);
        await p.waitForTimeout(500);
        if ((await p.locator('[data-testid="error-state"]').count()) === 0) break;
        await p.waitForTimeout(35_000); // the API's real per-minute limit; wait the window out
      }
      await p.waitForTimeout(500);
      for (const width of WIDTHS) {
        await p.setViewportSize({ width, height: 900 });
        const m = await measureSettled(p, () => measure(p, route, width, theme));
        const headerControls = await p
          .locator(
            'header select, header [aria-label*="Day" i], header [aria-label*="Night" i], header input',
          )
          .count();
        const problems = [
          m.overflow > 1 && `overflow ${m.overflow}`,
          m.overlaps > 0 && `overlaps ${m.overlapDetail.join('|')}`,
          m.rawKeys.length > 0 && `raw keys ${m.rawKeys.join(',')}`,
          headerControls > 0 && `header holds ${headerControls} language/theme control(s)`,
        ].filter(Boolean);
        if (problems.length) failures.push(`${theme} ${route} @${width}: ${problems.join('; ')}`);
      }
      if (theme === 'light' && route === '/cashier')
        await p.screenshot({ path: path.join(OUT, 'cashier-serve-light.png') });
    }
  }
  // Language and appearance are reachable from the Account tab.
  await p.setViewportSize({ width: 390, height: 900 });
  await p.goto('/cashier/account');
  await expect(p.getByRole('combobox', { name: /language/i }).first()).toBeVisible();
  await expect(p.getByRole('button', { name: /(day|night) mode/i }).first()).toBeVisible();
  console.log(`[ux] cashier console errors: ${[...new Set(consoleErrors)].join(' || ') || 'none'}`);
  if (consoleErrors.some((e) => /hydrat/i.test(e)))
    failures.push('hydration mismatch on a cashier route');
  console.log(`[ux] cashier failures: ${failures.length}\n${failures.join('\n')}`);
  if (process.env.UX_ASSERT === '1') expect(failures).toEqual([]);
  await ctx.close();
});
