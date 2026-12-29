import { expect, type Page } from '@playwright/test';

/** Real user action: pause the automatically offered business guide ("Finish later"), not its operational requirements. */
export async function pauseActivationGuide(page: Page) {
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Finish later', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/**
 * Tapping Loyalty lands on the programme page. The API's real per-minute limit can briefly make the permission lookup fail (the entry then
 * shows the restricted state and stays put), so the tap is repeated until the redirect happens (never relaxed, never skipped).
 */
export async function openLoyalty(page: Page) {
  await expect(async () => {
    await page.goto('/dashboard/loyalty');
    await expect(page).toHaveURL(/\/dashboard\/loyalty\/programme/, { timeout: 5_000 });
  }).toPass({ timeout: 90_000, intervals: [1_000, 5_000, 15_000] });
}

/**
 * The business guide opens where the programme is set up. After landing on the dashboard the owner taps Loyalty (the programme page),
 * pauses the guide there and returns to the dashboard.
 */
export async function pauseActivationGuideFromHome(page: Page) {
  // The guide's state is read from the API, which is optional on the page: under the real rate limit it can be absent for one render, so the visit is repeated.
  await expect(async () => {
    await openLoyalty(page);
    await expect(page.getByTestId('ugs-activation-dialog')).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 120_000, intervals: [1_000, 10_000, 20_000] });
  await pauseActivationGuide(page);
  await page.goto('/dashboard/overview');
  await expect(page).toHaveURL('/dashboard/overview');
}

/** Real user action: a new customer chooses "Browse first" in the getting-started guide on My loyalties. */
export async function pauseCustomerGuide(page: Page) {
  const dialog = page.getByTestId('ugs-customer-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Browse first', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/**
 * For a shared acceptance account whose membership depends on which tests ran before: members get no automatic guide, a customer with no
 * membership does. Waits for the page to settle, then pauses the guide only when it is showing.
 */
export async function pauseCustomerGuideIfShown(page: Page) {
  const dialog = page.getByTestId('ugs-customer-activation-dialog');
  await page.waitForLoadState('networkidle');
  if (await dialog.waitFor({ state: 'visible', timeout: 3_000 }).then(() => true, () => false)) await pauseCustomerGuide(page);
}
