import { test, expect } from '@playwright/test';
import { signUpBusinessOwner, skipProgrammeSetup } from './helpers/signup';

/**
 * Staff-side loyalty program setup, end to end: signup -> business ->
 * create a tier -> create a reward -> update earning-rate settings.
 * Deliberately does NOT exercise the customer-facing SMS OTP flow --
 * ConsoleSmsService (customer-auth/sms.service.ts) logs the verification
 * code to the API dev server's stdout in non-production environments
 * rather than sending a real SMS, and Playwright has no reliable way to
 * read that log output back out of the webServer process this config
 * starts. Covering OTP-gated check-in/redemption end to end would need a
 * dedicated test-only backdoor (e.g. a dev-only endpoint that returns the
 * last issued code for a phone) -- flagged here as a real gap, not silently
 * skipped: recommend adding that backdoor, gated behind
 * ENVIRONMENT !== 'production' same as ConsoleSmsService itself, as a
 * follow-up if customer-flow E2E coverage becomes a priority.
 *
 * One test, not a full suite -- same skeleton/proof-of-concept framing as
 * branch-management.spec.ts and qr-engagement.spec.ts.
 */
test('staff sets up a loyalty tier, reward, and earning rates, end to end', async ({ page }) => {
  const unique = Date.now();

  await signUpBusinessOwner(page, { fullName: 'Loyalty E2E Test User', email: `loyalty-e2e-${unique}@example.test`, password: 'a-strong-test-password' });
  await expect(page).toHaveURL('/dashboard');

  await page.getByLabel('Business name').fill(`Loyalty E2E Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);

  await page.getByRole('link', { name: 'Loyalty', exact: true }).first().click(); // the sidebar and the bottom bar both offer it
  await expect(page).toHaveURL('/dashboard/loyalty');
  await expect(page.getByTestId('loyalty-overview')).toBeVisible();
  await page.getByTestId('feature-menu-button').click();
  await page.getByTestId('feature-menu').getByRole('link', { name: 'Programmes', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/loyalty/programme');

  // --- Tiers ---
  await page.getByRole('link', { name: 'Tiers' }).click();
  await page.getByRole('button', { name: 'New tier' }).click();
  await page.getByLabel('Name').fill('Gold');
  await page.getByLabel('Minimum points').fill('200');
  await page.getByRole('button', { name: 'Create tier' }).click();
  await expect(page.getByText('Gold').first()).toBeVisible();
  await expect(page.getByText('200+ pts')).toBeVisible();

  // --- Rewards (inside Cards & Rewards) ---
  await page.getByTestId('loyalty-sections').getByRole('link', { name: 'Cards & Rewards', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/loyalty/card');
  await page.getByTestId('loyalty-sections').getByRole('link', { name: 'Rewards', exact: true }).click();
  await page.getByRole('button', { name: 'New reward' }).click();
  await page.getByLabel('Name').fill('Free coffee');
  await page.getByLabel('Points cost').fill('100');
  await page.getByRole('button', { name: 'Create reward' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Free coffee').first()).toBeVisible();
  await expect(page.getByText('Active')).toBeVisible();

  // Deactivate it and confirm the badge flips -- a full round trip through
  // toggleRewardStatusAction, not just the create path.
  await page.getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByText('Inactive')).toBeVisible();

  // --- Settings ---
  // Scoped to <main> -- the top nav also has its own "Settings" link
  // (business-wide /dashboard/settings), ambiguous with the loyalty
  // subnav's "Settings" (/dashboard/loyalty/settings) under a bare
  // getByRole('link', { name: 'Settings' }).
  await page.getByTestId('loyalty-sections').getByRole('link', { name: 'Programmes', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/loyalty/programme');
  await page.getByTestId('loyalty-sections').getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page).toHaveURL('/dashboard/loyalty/settings');
  // The programme template editor has similarly named fields. Wait for the specific settings form after navigation.
  const rate = page.locator('#pointsPerCheckin');
  await expect(rate).toBeVisible();
  await rate.fill('15');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();

  // Reloading proves the value actually persisted server-side, not just in
  // local form state.
  await page.reload();
  await expect(rate).toHaveValue('15');
});

