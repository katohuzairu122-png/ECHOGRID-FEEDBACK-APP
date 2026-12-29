import { test, expect, type Page } from '@playwright/test';
import { signInThroughForm, signUpBusinessOwner } from './helpers/signup';

/**
 * TENTASHIP-UGS-02 in a real browser on the disposable local stack: a new business completes guided activation end to end, a cashier lands on
 * Serve customers, guidance progress follows the account to another browser, and a business's join link survives sign-in.
 * Synthetic owner, business, branch and cashier only. No join link, code or token is printed or kept as evidence.
 */

const API = 'http://localhost:8787/api/v1';
const PASSWORD = 'a-strong-test-password';

async function newOwner(page: Page, label: string) {
  const unique = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  const email = `ugs02-${label}-${unique}@example.test`;
  await signUpBusinessOwner(page, { fullName: `UGS-02 ${label}`, email, password: PASSWORD });
  await expect(page).toHaveURL('/dashboard');
  await page.getByLabel('Business name').fill(`UGS-02 ${label} ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await expect(page).toHaveURL('/dashboard/overview');
  await page.goto('/dashboard/loyalty'); // tapping Loyalty lands on the programme, where the guide opens
  await expect(page).toHaveURL(/\/dashboard\/loyalty\/programme/);
  return email;
}

/**
 * One setup call through the API. The local stack shares one source address with every spec, so a per-minute limit can refuse a call that has
 * nothing to do with what is verified; a refused call creates nothing, so it is repeated after the window clears (other failures are not).
 */
async function api<T>(page: Page, method: 'GET' | 'POST', path: string, options: { headers: Record<string, string>; data?: unknown }): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await page.request.fetch(`${API}${path}`, { method, headers: options.headers, ...(options.data === undefined ? {} : { data: options.data }) });
    if (response.status() === 429 && attempt < 4) { await page.waitForTimeout(20_000); continue; }
    expect(response.ok(), `${method} ${path} answered ${response.status()}`).toBe(true);
    return ((await response.json()) as { data: T }).data;
  }
}

/**
 * Opens a page once any navigation the previous click started has finished. Firefox and WebKit abort a new navigation that overlaps one
 * still in flight, so an overlapping attempt is repeated once the page has settled; any other failure is not.
 */
async function gotoSettled(page: Page, path: string) {
  for (let attempt = 1; ; attempt += 1) {
    try { await page.goto(path); return; } catch (error) {
      if (attempt >= 3 || !/NS_BINDING_ABORTED|ERR_ABORTED|frame was detached|interrupted by another navigation/.test(String(error))) throw error;
      await page.waitForLoadState('load');
    }
  }
}

/** The owner's own session, for setup steps the Settings and Branches pages perform through the same API. */
async function ownerApi(page: Page) {
  const access = (await page.context().cookies('http://localhost:3000')).find((c) => c.name === 'ff_access_token')?.value;
  expect(access, 'the owner session cookie').toBeTruthy();
  const auth = { authorization: `Bearer ${access}` };
  const businesses = await api<{ id: string }[]>(page, 'GET', '/businesses', { headers: auth });
  return { headers: { ...auth, 'x-business-id': businesses[0]!.id, 'content-type': 'application/json' } };
}

test('a new business completes guided activation end to end and is told its loyalty programme is ready', async ({ page }) => {
  test.setTimeout(120_000);
  await newOwner(page, 'complete');
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });

  // 1-2: choose a programme and save its earning rules as a draft.
  await dialog.getByRole('button', { name: 'Fixed points per purchase' }).click();
  await dialog.getByRole('button', { name: 'Save draft' }).click();

  // 3: one reward customers can save up for.
  await expect(dialog.getByRole('heading', { name: 'Add rewards' })).toBeVisible({ timeout: 20_000 });
  await dialog.locator('#ugs-reward-name').fill('Free coffee');
  await dialog.locator('#ugs-reward-type').selectOption({ label: 'Points' });
  await dialog.locator('#ugs-reward-cost').fill('100');
  await dialog.getByRole('button', { name: 'Create reward' }).click();

  // 4: the guide sends the owner to add a branch, then picks up where it stopped.
  await expect(dialog.getByRole('heading', { name: 'Get your join QR code' })).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('link', { name: 'Add a branch' }).click();
  await expect(page).toHaveURL('/dashboard/branches');
  await page.getByRole('button', { name: 'Create branch' }).click();
  await page.getByLabel('Name').fill('Main');
  await page.getByRole('button', { name: 'Review branch details' }).click();
  await page.getByRole('button', { name: 'Create branch' }).click();
  await page.getByRole('button', { name: 'Not now' }).click();
  // The branch list shows the new branch once the page has finished its own navigation after creation.
  await expect(page.getByText('/main')).toBeVisible({ timeout: 30_000 });
  await gotoSettled(page, '/dashboard/loyalty');
  await expect(dialog.getByRole('heading', { name: 'Get your join QR code' })).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Show join code' }).click();

  // 5: review, the join link to share, explicit confirmation, activation.
  await expect(dialog.getByRole('heading', { name: 'Review and activate' })).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByText('Active rewards: 1')).toBeVisible();
  const joinLink = dialog.getByTestId('ugs-join-link');
  await expect(joinLink.getByRole('button', { name: 'Copy join link' })).toBeVisible();
  await expect(joinLink).toContainText('/loyalty/dashboard/loyalties?join=');
  const activate = dialog.getByRole('button', { name: 'Validate and activate' });
  await dialog.getByLabel('I understand and want to activate this programme.').check();
  await activate.click();

  await expect(dialog.getByTestId('ugs-business-complete').getByRole('status')).toHaveText('Your loyalty programme is ready.', { timeout: 30_000 });
  await expect(dialog.getByRole('link', { name: 'Serve your first customer' })).toHaveAttribute('href', '/dashboard/loyalty/scan');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('a cashier signed in with a business code lands on Serve customers and sees only counter navigation', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await newOwner(page, 'cashier');
  await page.getByTestId('ugs-activation-dialog').getByRole('button', { name: 'Finish later', exact: true }).click();
  const owner = await ownerApi(page);
  const branchId = (await api<{ id: string }>(page, 'POST', '/branches', { ...owner, data: { name: 'Counter' } })).id;
  const { proof } = await api<{ proof: string }>(page, 'POST', '/cashier-accounts/reauth', { ...owner, data: { password: PASSWORD } });
  const username = `counter${Math.floor(Math.random() * 1e6)}`;
  const cashierPassword = 'a-strong-cashier-password';
  await api(page, 'POST', '/cashier-accounts', {
    headers: { ...owner.headers, 'x-reauth-proof': proof }, data: { username, displayName: 'Synthetic cashier', branchIds: [branchId], password: cashierPassword },
  });
  const code = (await api<{ cashierCode: string | null }>(page, 'GET', '/cashier-accounts/business-code', owner)).cashierCode;
  expect(code, 'the business code').toBeTruthy();

  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const cashier = await context.newPage();
  await cashier.goto('/cashier/login');
  // A tap that lands before the form has hydrated switches nothing (seen on the slower mobile WebKit run), so tap until the code form shows.
  const useCode = cashier.getByRole('button', { name: 'Sign in with a business code instead' });
  await expect(async () => {
    if (await useCode.isVisible()) await useCode.click();
    await expect(cashier.getByLabel('Business code')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
  await cashier.getByLabel('Business code').fill(code!);
  await cashier.getByLabel('Username').fill(username);
  await cashier.getByLabel('Password').fill(cashierPassword);
  await cashier.locator('button[type=submit]').click();
  await cashier.waitForURL(/\/cashier\/?$/, { timeout: 30_000 });
  const nav = cashier.getByRole('navigation', { name: 'Cashier navigation' }).first();
  await expect(nav.getByRole('link', { name: 'Serve customers' })).toHaveAttribute('href', '/cashier');
  // Counter staff never reach a management area from here.
  for (const name of ['Billing', 'Team', 'Settings', 'Analytics']) await expect(cashier.getByRole('link', { name, exact: true })).toHaveCount(0);
  expect(await cashier.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await context.close();
});

test('guidance progress follows the account: a guide paused in one browser stays paused in another', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const email = await newOwner(page, 'devices');
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Finish later', exact: true }).click();
  await expect(dialog).toBeHidden();
  // The save is debounced; give it time to reach the account before the second browser signs in.
  await page.waitForTimeout(2_500);

  const other = await browser.newContext();
  const second = await other.newPage();
  await signInThroughForm(second, email, PASSWORD);
  // An owner's sign-in lands on the dashboard by itself; wait for that, then tap Loyalty (the programme page) rather than racing two navigations.
  await second.waitForURL('**/dashboard/overview', { timeout: 30_000 });
  await second.goto('/dashboard/loyalty');
  await expect(second).toHaveURL(/\/dashboard\/loyalty\/programme/);
  await expect(second.getByRole('button', { name: 'Continue getting started', exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(second.getByTestId('ugs-activation-dialog')).toBeHidden();
  // Resuming in the second browser still works, and starts where the account left off.
  await second.getByRole('button', { name: 'Continue getting started', exact: true }).click();
  await expect(second.getByTestId('ugs-activation-dialog').getByText('Step 1 of 5', { exact: true })).toBeVisible();
  await other.close();
});

test('a business join link keeps the business through customer sign-in and never leaves the site', async ({ page }) => {
  // A well-formed but synthetic business token: the page only passes on what looks like a business code; the API verifies it after sign-in.
  const token = 'abcdefgh.ijklmnop.qrstuvwx';
  await page.goto('/loyalty/dashboard/loyalties?join=' + token);
  await expect(page).toHaveURL(/\/loyalty\/login/);
  const next = new URL(page.url()).searchParams.get('next') ?? '';
  expect(next).toBe('/loyalty/dashboard/loyalties?join=' + token);

  // A join value that is not a business code can only return the customer to their own wallet: sign-in never leaves this site for it,
  // and the page drops the value (unit-tested with businessQrTarget).
  await page.goto('/loyalty/dashboard/loyalties?join=' + encodeURIComponent('https://example.test/elsewhere'));
  await expect(page).toHaveURL(/\/loyalty\/login/);
  expect(new URL(page.url()).searchParams.get('next') ?? '').toMatch(/^\/loyalty\/dashboard\/loyalties\?/);
});
