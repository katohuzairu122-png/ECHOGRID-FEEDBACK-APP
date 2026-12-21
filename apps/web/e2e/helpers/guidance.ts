import { expect, type Page } from '@playwright/test';

/** Real user action: pause the automatically offered guide, not its operational requirements. */
export async function pauseActivationGuide(page: Page) {
  const dialog = page.getByTestId('ugs-activation-dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
}
