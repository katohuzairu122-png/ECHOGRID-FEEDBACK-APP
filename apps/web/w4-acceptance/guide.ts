import { expect, type Page } from '@playwright/test';

/** Real user action: if the automatically offered business guide appears over the page, pause it ("Finish later"); the page's own controls are then reachable. */
export async function pauseGuideIfOffered(page: Page) {
  const dialog = page.getByTestId('ugs-activation-dialog');
  if (await dialog.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true, () => false)) {
    await dialog.getByRole('button', { name: 'Finish later', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
}
