import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { measure, type PageMetrics } from './measure';
import { safeGoto } from './helpers';

/** GLOBAL-UX-02L-A: real authenticated business-owner routes, measured and photographed. UX_OUT names the output folder (baseline or after). */
const OUT = process.env.UX_OUT ?? path.resolve(__dirname, '../test-results/ux');
const ROUTES = [
  '/dashboard/overview',
  '/dashboard/loyalty',
  '/dashboard/branches',
  '/dashboard/community',
  '/dashboard/feedback',
  '/dashboard/settings',
];
const WIDTHS = (process.env.UX_WIDTHS ?? '360,390,768,1280,1920').split(',').map(Number);

/**
 * The API enforces a real per-minute request limit (not relaxed for tests). A long measurement run can reach it, which
 * renders the route's error boundary instead of the shell; wait for the window to pass and reload, up to three times.
 */
async function gotoWithRecovery(page: Page, route: string) {
  let response = await safeGoto(page, route);
  for (let i = 0; i < 3; i++) {
    const shellVisible = await page
      .locator('[data-testid="context-title"]')
      .first()
      .waitFor({ state: 'visible', timeout: 10_000 })
      .then(
        () => true,
        () => false,
      );
    if (shellVisible) break;
    console.log(
      `[ux] ${route}: shell not rendered (likely rate limited); waiting 35s before reload ${i + 1}`,
    );
    await page.waitForTimeout(35_000);
    response = await safeGoto(page, route);
  }
  return response;
}

test('business owner routes: measurements and screenshots', async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const hydration: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /hydrat/i.test(msg.text()))
      hydration.push(msg.text().slice(0, 160));
  });
  const unique = Date.now();
  await collapseDevelopmentBadge(page);
  await signUpBusinessOwner(page, {
    fullName: 'UX Acceptance Owner',
    email: `ux-owner-${unique}@example.test`,
    password: 'a-strong-test-password',
  });
  await page
    .getByLabel('Business name')
    .fill(`UX Acceptance Business with a rather long trading name ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  const all: PageMetrics[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await page
      .context()
      .addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    for (const route of ROUTES) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        const response = await gotoWithRecovery(page, route);
        expect(response?.status(), `${route} status`).toBeLessThan(400);
        // Some routes poll by design (unread counters); idle is awaited briefly, never indefinitely.
        const idle = await page.waitForLoadState('networkidle', { timeout: 20_000 }).then(
          () => true,
          () => false,
        );
        if (!idle) console.log(`[ux] ${route} ${width} ${theme}: network never idle within 20s`);
        let m = await measure(page, route, width, theme);
        // Hydration may finish just after the network goes idle: the de-duplication of a repeated page title is applied by the client, so allow it to settle.
        for (
          let i = 0;
          i < 10 && m.visibleH1.some((h) => h.toLowerCase() === m.headerTitle.toLowerCase());
          i++
        ) {
          await page.waitForTimeout(300);
          m = await measure(page, route, width, theme);
        }
        all.push(m);
        if (process.env.UX_ASSERT === '1') {
          expect(m.overflow, `${route} ${width} ${theme} overflow`).toBeLessThanOrEqual(1);
          expect(
            m.overlaps,
            `${route} ${width} ${theme} overlaps ${m.overlapDetail.join(' | ')}`,
          ).toBe(0);
          expect(m.rawKeys, `${route} ${width} ${theme} unresolved translation keys`).toEqual([]);
          expect(m.headerTitle, `${route} header title is the workspace`).not.toBe('');
          expect(m.headerTitle, `${route} header must not carry the business name`).not.toMatch(
            /UX Acceptance Business/,
          );
          expect(m.backControls, `${route} at most one backward control`).toBeLessThanOrEqual(1);
          expect(m.textBackLinks, `${route} no text-based Back control`).toBe(0);
          expect(
            m.visibleH1.filter((h) => h.toLowerCase() === m.headerTitle.toLowerCase()),
            `${route} page title shown once`,
          ).toEqual([]);
          if (width < 1024) {
            expect(m.headerHeight, `${route} ${width} header height`).toBeLessThanOrEqual(64);
            if (m.headerTitle === 'Tentaship Loyalty') {
              // COMMUNITY-HUB-UX-01 (Owner instruction 2027-01-02): when the header title IS the platform name, the compact logo line is omitted
              // so the brand is never repeated; the identity is still on screen, as the title itself.
              await expect(page.getByTestId('context-title')).toContainText('Tentaship');
              await expect(page.getByTestId('workspace-brand')).toHaveCount(0);
            } else {
              await expect(page.getByTestId('workspace-brand')).toBeVisible();
              await expect(page.getByTestId('workspace-brand')).toContainText('Tentaship');
            }
          }
        }
        if (width === 390 || width === 1280)
          await page.screenshot({
            path: path.join(OUT, `owner${route.replaceAll('/', '_')}-${theme}-${width}.png`),
          });
      }
    }
  }
  if (process.env.UX_ASSERT === '1')
    expect(hydration, 'no hydration mismatch on any measured route').toEqual([]);
  // OD-03: the Menu is the central workspace for secondary destinations and account controls; root destinations show no backward arrow.
  await page.setViewportSize({ width: 390, height: 900 });
  await gotoWithRecovery(page, '/dashboard/loyalty');
  await expect(page.getByTestId('back-button')).toHaveCount(0);
  await gotoWithRecovery(page, '/dashboard/branches');
  const back = page.getByTestId('back-button');
  await expect(back).toHaveCount(1);
  const box = (await back.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(43);
  expect(box.height).toBeGreaterThanOrEqual(43);
  const sheet = page.getByRole('dialog');
  // The button is server-rendered before it is hydrated, so a click that lands too early is repeated until the Menu opens. If the shared API's
  // per-minute limit left the Menu without its destinations, wait the window out, reload and open it again (never relaxed, never skipped).
  for (let attempt = 0; attempt < 3; attempt++) {
    await expect(async () => {
      if (!(await sheet.isVisible())) {
        await page
          .getByRole('navigation', { name: 'Business workspace' })
          .getByRole('button', { name: /Menu/ })
          .click({ timeout: 3_000 });
      }
      await expect(sheet).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    if (await sheet.getByRole('link', { name: 'Branches' }).isVisible()) break;
    console.log(`[ux] Menu without destinations (likely rate limited); waiting 35s, reload ${attempt + 1}`);
    await page.waitForTimeout(35_000);
    await gotoWithRecovery(page, '/dashboard/branches');
  }
  await expect(sheet.getByRole('link', { name: 'Branches' })).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Legal Center' })).toBeVisible();
  await expect(sheet.getByRole('link', { name: 'Support' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: /Switch to (Day|Night) mode/ })).toBeVisible();
  await expect(sheet.getByRole('button', { name: /sign out|log out/i })).toBeVisible();
  await page.screenshot({ path: path.join(OUT, 'owner-menu-390.png') });
  writeFileSync(path.join(OUT, 'owner-metrics.json'), JSON.stringify(all, null, 1));
});
