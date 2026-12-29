import { expect, type Page } from '@playwright/test';

/** Real user action: pause the automatically offered business guide ("Finish later"), not its operational requirements. */
export async function pauseActivationGuide(page: Page) {
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Finish later', exact: true }).click();
  await expect(dialog).toBeHidden();
}

/**
 * The business guide opens where the programme is set up. After landing on the dashboard the owner taps Loyalty (the programme page),
 * pauses the guide there and returns to the dashboard.
 */
export async function pauseActivationGuideFromHome(page: Page) {
  await page.goto('/dashboard/loyalty');
  await expect(page).toHaveURL(/\/dashboard\/loyalty\/programme/);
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
