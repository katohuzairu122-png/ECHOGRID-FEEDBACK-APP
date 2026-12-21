import { expect, type Page } from '@playwright/test';

/** Real user action: pause the automatically offered business guide ("Finish later"), not its operational requirements. */
export async function pauseActivationGuide(page: Page) {
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Finish later', exact: true }).click();
  await expect(dialog).toBeHidden();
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
