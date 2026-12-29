import { test, expect, type Page } from '@playwright/test';
import { signUpBusinessOwner } from './helpers/signup';

/**
 * TENTASHIP-UGS-01: guided activation, tutorials and Help & Tutorials, through real browser actions on the disposable local stack.
 * Synthetic owner and business only. Tutorials explain and never change data, so these tests only pause, resume, step and restart guidance.
 */

async function newOwner(page: Page, label: string) {
  const unique = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  await signUpBusinessOwner(page, { fullName: `Guidance ${label}`, email: `guidance-${label}-${unique}@example.test`, password: 'a-strong-test-password' });
  await expect(page).toHaveURL('/dashboard');
  await page.getByLabel('Business name').fill(`Guidance ${label} ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await expect(page).toHaveURL('/dashboard/overview');
  await page.goto('/dashboard/loyalty'); // tapping Loyalty lands on the programme, where the guide opens
  await expect(page).toHaveURL(/\/dashboard\/loyalty\/programme/);
}

test('a new owner gets the five-step activation guide in one dialog; it pauses, stays paused and resumes', async ({ page }) => {
  await newOwner(page, 'activation');
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await expect(dialog.getByRole('heading', { name: 'Set up your loyalty programme' })).toBeVisible();
  await expect(dialog.getByText('Step 1 of 5', { exact: true })).toBeVisible();
  for (const step of ['Choose your programme', 'Set earning rules', 'Add rewards', 'Get your join QR code', 'Review and activate']) {
    await expect(dialog.getByRole('listitem').filter({ hasText: step })).toBeVisible();
  }

  await dialog.getByRole('button', { name: 'Finish later', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Continue getting started', exact: true })).toBeVisible();
  await expect(dialog).toBeHidden(); // a paused guide never reopens by itself

  await page.getByRole('button', { name: 'Continue getting started', exact: true }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Step 1 of 5', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});

test('Learn this page runs a read-only tutorial with progress, keyboard control and restart from Help & Tutorials', async ({ page }) => {
  await newOwner(page, 'tutorial');
  await page.getByTestId('ugs-activation-dialog').getByRole('button', { name: 'Finish later', exact: true }).click();

  await page.goto('/dashboard/loyalty/rewards');
  await expect(page.getByRole('button', { name: 'New reward' }).or(page.getByRole('link', { name: 'New reward' }))).toBeVisible();
  const rewardsBefore = await page.locator('main').innerText();
  await page.getByRole('button', { name: 'Help and tutorials', exact: true }).click();
  await page.getByRole('button', { name: 'Learn this page', exact: true }).click();

  const tour = page.getByRole('dialog', { name: 'Rewards' });
  await expect(tour).toBeVisible();
  await expect(tour.getByText(/^Step 1 of \d+$/)).toBeVisible();
  await expect(tour.getByText('Tutorials only explain. They never change your data.')).toBeVisible();
  // Focus is inside the card, and Escape pauses it without changing the page.
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  await tour.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(tour.getByText(/^Step 2 of \d+$/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tour).toBeHidden();
  expect(await page.locator('main').innerText()).toBe(rewardsBefore);

  await page.goto('/dashboard/help');
  await expect(page.getByRole('heading', { name: 'Help & Tutorials', level: 1 })).toBeVisible();
  const rewardsRow = page.locator('[data-tutorial-id="rewards"]');
  await expect(rewardsRow).toContainText('In progress');
  await rewardsRow.getByRole('button').click();
  await expect(page).toHaveURL('/dashboard/loyalty/rewards');
  const restarted = page.getByRole('dialog', { name: 'Rewards' });
  await expect(restarted.getByText(/^Step 1 of \d+$/)).toBeVisible();
  for (;;) {
    const done = restarted.getByRole('button', { name: 'Done', exact: true });
    if (await done.isVisible()) { await done.click(); break; }
    await restarted.getByRole('button', { name: 'Next', exact: true }).click();
  }
  await expect(restarted).toBeHidden();
  await page.goto('/dashboard/help');
  await expect(page.locator('[data-tutorial-id="rewards"]')).toContainText('Completed');
  await expect(page.locator('[data-tutorial-id="rewards"]').getByRole('button', { name: /Restart/ })).toBeVisible();
});

test('mobile and Arabic: the loyalty-first bar, the Help centre and right-to-left layout without overflow', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await newOwner(page, 'mobile');
  await page.getByTestId('ugs-activation-dialog').getByRole('button', { name: 'Finish later', exact: true }).click();
  const bottom = page.getByRole('navigation').filter({ has: page.getByRole('button', { name: 'Menu', exact: true }) }).last();
  await expect(bottom.getByRole('link').first()).toHaveText(/Dashboard/);
  await expect(bottom.getByRole('link').nth(1)).toHaveText(/Loyalty/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // Staff read their business's language. Set it with the owner's own session through the same API the Settings page uses.
  const api = 'http://localhost:8787/api/v1';
  const access = (await page.context().cookies('http://localhost:3000')).find((c) => c.name === 'ff_access_token')?.value;
  expect(access, 'the owner session cookie').toBeTruthy();
  const auth = { authorization: `Bearer ${access}` };
  const businesses = (await (await page.request.get(`${api}/businesses`, { headers: auth })).json()) as { data: { id: string }[] };
  const saved = await page.request.patch(`${api}/businesses/me`, {
    headers: { ...auth, 'x-business-id': businesses.data[0]!.id, 'content-type': 'application/json' }, data: { defaultLocale: 'ar' },
  });
  expect(saved.ok()).toBe(true);

  await page.goto('/dashboard/help');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('heading', { name: 'المساعدة والدروس', level: 1 })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/dashboard/loyalty');
  await page.getByRole('button', { name: 'متابعة البدء', exact: true }).click();
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog.getByRole('heading', { name: 'أعدّ برنامج الولاء الخاص بك' })).toBeVisible();
  expect(await dialog.evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'الإكمال لاحقًا', exact: true }).click();
  await expect(dialog).toBeHidden();
});
