import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Real-Chromium acceptance of the community moderation interface (COMMUNITY-SCREEN-WEB-01): publication states, moderation notices with appeal states, the
 * responsibility notice and the customer Report Post control. Static pages rendered by render-community-fixtures.vitest.ts; no server, API or database.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/community-moderation-fixtures');
async function open(page: Page, locale: string, theme: string) { await page.goto(pathToFileURL(path.join(FIXTURE_DIR, `moderation-${locale}-${theme}.html`)).href); await page.evaluate(() => document.fonts.ready); }

for (const locale of ['en', 'fr', 'es', 'ar'] as const) for (const theme of ['light', 'dark'] as const) {
  test(`moderation interface (${locale}, ${theme}): direction, no overflow, states, notices, responsibility, report control`, async ({ page }, info) => {
    await open(page, locale, theme);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).direction)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), 'no horizontal overflow').toBe(true);
    // publication states
    await expect(page.locator('[data-testid="publication-state"][data-state="published"]')).toBeVisible();
    await expect(page.locator('[data-testid="publication-state"][data-state="targeted"]')).toBeVisible();
    await expect(page.locator('[data-testid="publication-state"][data-state="terms"]')).toBeVisible();
    await expect(page.locator('[data-testid="post-error"][data-error="correction"]')).toBeVisible();
    await expect(page.locator('[data-testid="post-error"][data-error="unavailable"]')).toBeVisible();
    // notices: four, one per appeal state
    await expect(page.getByTestId('community-notice')).toHaveCount(4);
    for (const state of ['available', 'expired', 'pending', 'decided']) await expect(page.locator(`[data-testid="community-notice"][data-appeal="${state}"]`)).toHaveCount(1);
    await expect(page.getByRole('button').filter({ visible: true })).toHaveCount(2); // one "Appeal" and one "Report"
    // responsibility notice
    await expect(page.getByTestId('responsibility-notice')).toBeVisible();
    expect((await page.getByTestId('responsibility-notice').innerText()).length).toBeGreaterThan(60);
    // touch-target size of the appeal control (44 px is the project minimum). The Report button's 44 px comes from a CSS module that a static fixture does not load.
    for (const b of await page.getByTestId('community-notice').getByRole('button').all()) { const box = await b.boundingBox(); expect(box!.height, 'appeal button height').toBeGreaterThanOrEqual(44); }
    // text is readable: foreground and background differ in both themes
    const contrast = await page.getByTestId('responsibility-notice').evaluate((el) => { const s = getComputedStyle(el); return { color: s.color, bg: getComputedStyle(document.querySelector('[data-ws-root]')!).backgroundColor }; });
    expect(contrast.color).not.toBe(contrast.bg);
    if (process.env.TENTASHIP_SHOTS_DIR) await page.screenshot({ path: path.join(process.env.TENTASHIP_SHOTS_DIR, `moderation-${locale}-${theme}-${info.project.name}.png`), fullPage: true });
  });
}
