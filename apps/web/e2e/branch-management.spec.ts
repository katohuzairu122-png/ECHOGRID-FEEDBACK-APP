import { test, expect } from '@playwright/test';
import { signUpBusinessOwner, skipProgrammeSetup } from './helpers/signup';

/**
 * One critical-path smoke test covering the full stack the Vitest/jsdom
 * layer structurally cannot reach: a real signup, real httpOnly session
 * cookies set by a Server Action, a real Server Component fetch to the
 * Hono API, and a real branch create/list round trip.
 *
 * Deliberately a SINGLE test, not a full suite -- this is the skeleton and
 * proof-of-concept for this test tier (mirroring how apps/api's
 * test:workers started as two smoke tests), not exhaustive E2E coverage.
 * Needs apps/api's dev server pointed at a real database with migrations
 * and `pnpm db:seed` already applied; unverified this session.
 */
test('signup, create a business, create a branch, see it listed', async ({ page }) => {
  const unique = Date.now();

  await signUpBusinessOwner(page, { fullName: 'E2E Test User', email: `e2e-${unique}@example.test`, password: 'a-strong-test-password' });

  await expect(page).toHaveURL('/dashboard');

  await page.getByLabel('Business name').fill(`E2E Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);

  // BCOMM-01: a new owner lands on the Community hub; these specs exercise the Business Overview, which keeps its own destination.
  await expect(page.getByRole('heading', { name: 'Community', exact: true })).toBeVisible();
  await page.goto('/dashboard/overview');
  await expect(page.getByRole('heading', { name: 'Business Overview', exact: true })).toBeVisible();
  await expect(page.getByText(`E2E Business ${unique}`, { exact: true }).first()).toBeVisible();

  await page.getByTestId('shortcut-grid').getByRole('link', { name: 'Branches' }).click();
  await expect(page).toHaveURL('/dashboard/branches');

  await page.getByRole('button', { name: 'Create branch' }).click();
  await page.getByLabel('Name').fill('Main');
  await page.getByRole('button', { name: 'Review branch details' }).click();
  await page.getByRole('button', { name: 'Create branch' }).click();
  // CASH-D01: an owner is offered the cashier next step; dismiss it to continue with the branch list.
  await page.getByRole('button', { name: 'Not now' }).click();

  await expect(page.getByText('Main').first()).toBeVisible();
  await expect(page.getByText('/main')).toBeVisible();
  await page.getByRole('link', { name: 'Manage branch: Main' }).click();
  await expect(page.getByRole('heading', { name: 'Main', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'QR codes', exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
});
