import { test, expect, type Page } from '@playwright/test';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';

/**
 * BRANCH-PRO-03 signed-in browser acceptance against a DISPOSABLE local stack (playwright.cp2-local.config.ts; NOT hosted CI). Synthetic fixtures only.
 * Journey: owner opens a branch card, expands Access Details, reveals and copies identifiers, sets a new cashier password (owner password re-asked),
 * the cashier signs in with the replacement and the old password fails, the branch assignment is intact; Arabic RTL and mobile layouts.
 */
const PASSWORD = 'a-strong-test-password';
const SHOTS = process.env.BP03_SHOTS ?? '/tmp/bp03-shots';
const API = 'http://localhost:8787/api/v1';
const run = `${Date.now()}`.slice(-8);
const username = `till${run}`;
let ownerEmail = '';
let code = '';

async function owner(page: Page) {
  const access = (await page.context().cookies('http://localhost:3000')).find((c) => c.name === 'ff_access_token')?.value;
  const auth = { authorization: `Bearer ${access}` };
  const businesses = (await (await page.request.get(`${API}/businesses`, { headers: auth })).json()) as { data: { id: string }[] };
  return { ...auth, 'x-business-id': businesses.data[0]!.id, 'content-type': 'application/json' };
}

test.describe.configure({ mode: 'serial' });

test('Access Details: reveal, copy, set a new password, cashier signs in with it, assignment intact; RTL and mobile', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  ownerEmail = `bp03-${run}@example.test`;
  await signUpBusinessOwner(page, { fullName: 'BP03 Owner', email: ownerEmail, password: PASSWORD });
  await page.getByLabel('Business name').fill(`Harbour Cafe ${run}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  const h = await owner(page);
  const made = await page.request.post(`${API}/branches`, { headers: h, data: { name: `Harbour Branch ${run}`, city: 'Kampala', countryCode: 'UG' } });
  expect(made.status()).toBe(201);
  const branch = ((await made.json()) as { data: { id: string; name: string } }).data;
  const proof = ((await (await page.request.post(`${API}/cashier-accounts/reauth`, { headers: h, data: { password: PASSWORD } })).json()) as { data: { proof: string } }).data.proof;
  const created = await page.request.post(`${API}/cashier-accounts`, { headers: { ...h, 'x-reauth-proof': proof }, data: { username, displayName: 'Sara Till', branchIds: [branch.id], accessMode: 'single', password: 'first-till-pass-1' } });
  expect(created.status()).toBe(201);
  code = ((await created.json()) as { data: { cashierCode: string } }).data.cashierCode;

  await page.goto('/dashboard/branches'); await collapseDevelopmentBadge(page);
  const html = await page.content();
  expect(html).not.toContain(username); expect(html).not.toContain(code); // hidden values are not in the initial payload
  const card = page.locator('li', { hasText: branch.name }).first();
  await card.getByRole('button', { name: 'Access Details' }).click();
  await expect(card.getByText('Sara Till')).toBeVisible();
  const secrets = card.getByTestId('access-secret');
  await expect(secrets.first()).not.toContainText(code);
  await secrets.first().getByRole('button', { name: 'Show' }).click();
  await expect(secrets.first()).toContainText(code);
  await secrets.first().getByRole('button', { name: 'Hide' }).click();
  await expect(secrets.first()).not.toContainText(code);
  await secrets.nth(1).getByRole('button', { name: 'Show' }).click();
  await expect(secrets.nth(1)).toContainText(username);
  await secrets.nth(1).getByRole('button', { name: 'Copy' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(username);
  await page.screenshot({ path: `${SHOTS}/01-access-details.png`, fullPage: true });

  await card.getByRole('button', { name: 'Set new password' }).click();
  await card.getByLabel('Your password').fill('wrong-owner-password');
  await card.getByLabel('New cashier password').fill('second-till-pass-2');
  await card.getByRole('button', { name: 'Save password' }).click();
  await expect(card.getByText('Your password is incorrect.')).toBeVisible();
  const signIn = (pw: string) => page.request.post(`${API}/auth/cashier/managed-login`, { data: { businessCode: code, username, password: pw } });
  expect((await signIn('second-till-pass-2')).status()).toBe(401); // nothing changed
  await card.getByLabel('Your password').fill(PASSWORD);
  await card.getByRole('button', { name: 'Save password' }).click();
  await expect(card.getByText(/password for Sara Till was changed/i)).toBeVisible();
  expect((await signIn('first-till-pass-1')).status()).toBe(401);
  const ok = await signIn('second-till-pass-2');
  expect(ok.status()).toBe(200);
  const accounts = (await (await page.request.get(`${API}/cashier-accounts`, { headers: h })).json()) as { data: { username: string; status: string; branches: { id: string }[] }[] };
  const mine = accounts.data.find((a) => a.username === username)!;
  expect(mine.status).toBe('active'); expect(mine.branches.map((b) => b.id)).toEqual([branch.id]);

  // workspace page offers the same section
  await page.goto(`/dashboard/branches/${branch.id}`); await collapseDevelopmentBadge(page);
  await page.getByRole('button', { name: 'Access Details' }).click();
  await expect(page.getByText('Sara Till')).toBeVisible();

  // mobile + Arabic RTL (staff see their BUSINESS language, set through the same saved setting)
  expect((await page.request.patch(`${API}/businesses/me`, { headers: h, data: { defaultLocale: 'ar' } })).ok()).toBe(true);
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await mobile.addCookies(await ctx.cookies());
  const m = await mobile.newPage(); await m.goto('/dashboard/branches'); await collapseDevelopmentBadge(m);
  await expect(m.locator('html')).toHaveAttribute('dir', 'rtl');
  await m.getByRole('button', { name: 'تفاصيل الوصول' }).first().click();
  await expect(m.getByText('Sara Till')).toBeVisible();
  expect(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await m.screenshot({ path: `${SHOTS}/02-access-details-arabic-mobile.png`, fullPage: true });
  await mobile.close();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('a cashier session cannot reach the credential-management routes', async ({ request }) => {
  const login = await request.post(`${API}/auth/cashier/managed-login`, { data: { businessCode: code, username, password: 'second-till-pass-2' } });
  expect(login.status()).toBe(200);
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  // D6: a cashier has no credential-management, publishing or moderation-management authority (server-side, whatever the UI shows)
  for (const path of ['/cashier-accounts', '/cashier-accounts/business-code', '/network/business-posts', '/network/business-posts/eligibility', '/network/business-posts/notices']) {
    const res = await request.get(`${API}${path}`, { headers: { authorization: `Bearer ${token}` } });
    expect([401, 403, 404], path).toContain(res.status());
  }
  const post = await request.post(`${API}/network/business-posts`, { headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, data: { body: 'cashier attempt' } });
  expect([401, 403, 404]).toContain(post.status());
});
