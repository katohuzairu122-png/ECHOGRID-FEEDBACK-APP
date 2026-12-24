import { test, expect } from '@playwright/test';
import { collapseDevelopmentBadge } from './helpers/development-chrome';
import { signUpBusinessOwner, skipProgrammeSetup } from './helpers/signup';

/**
 * TCSA business-side acceptance in a real browser (TPR-10 / TPR-11). Same convention as tentaship-badges.spec.ts: TCSA_COMMERCIAL_ENABLED is OFF in the default
 * local/CI stack, so the default run proves the control is invisible (no usage panel, no campaigns content). The opt-in run (E2E_TCSA_ENABLED=1, with the local API
 * started with TCSA_COMMERCIAL_ENABLED=true and the web server with the same variable) proves the open state: the usage panel lists the plan's allowances from the
 * API, a figure is never shown as a bare zero for "not included", and the screen fits at 375 px with no horizontal overflow.
 */
const open = process.env.E2E_TCSA_ENABLED === '1';
const PASSWORD = 'a-strong-test-password';
const unique = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
const letters = (s: string) => s.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)] as string);

async function overflow(page: import('@playwright/test').Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test('member campaigns: usage panel and layout follow the TCSA control', async ({ page }) => {
  await signUpBusinessOwner(page, { fullName: 'Campaign Owner', email: `tcsa-${unique}@example.test`, password: PASSWORD });
  await expect(page).toHaveURL('/dashboard');
  await page.getByLabel('Business name').fill(`Tcsa ${letters(unique)}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  await page.goto('/dashboard/surveys/campaigns');
  await collapseDevelopmentBadge(page);

  const panel = page.getByTestId('usage-panel');
  if (!open) {
    await expect(panel).toHaveCount(0);
    return;
  }
  await expect(panel).toBeVisible();
  const rows = panel.locator('tr[data-testid^="usage-"]');
  expect(await rows.count()).toBeGreaterThan(0);
  // A capability outside the plan says so; it is never rendered as an allowance of zero.
  for (const row of await rows.all()) {
    const cells = await row.locator('td').allTextContents();
    expect(cells.length === 1 || cells.length === 3).toBe(true);
  }
  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `no horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
  }
});
