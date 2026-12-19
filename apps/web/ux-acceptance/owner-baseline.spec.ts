import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { measure, type PageMetrics } from './measure';

/** GLOBAL-UX-02L-A: real authenticated business-owner routes, measured and photographed. UX_OUT names the output folder (baseline or after). */
const OUT = process.env.UX_OUT ?? path.resolve(__dirname, '../test-results/ux');
const ROUTES = ['/dashboard/overview', '/dashboard/loyalty', '/dashboard/branches', '/dashboard/community', '/dashboard/feedback', '/dashboard/settings'];
const WIDTHS = (process.env.UX_WIDTHS ?? '360,390,768,1280,1920').split(',').map(Number);

test('business owner routes: measurements and screenshots', async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const unique = Date.now();
  await collapseDevelopmentBadge(page);
  await signUpBusinessOwner(page, { fullName: 'UX Acceptance Owner', email: `ux-owner-${unique}@example.test`, password: 'a-strong-test-password' });
  await page.getByLabel('Business name').fill(`UX Acceptance Business with a rather long trading name ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  const all: PageMetrics[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await page.context().addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    for (const route of ROUTES) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        const response = await page.goto(route);
        expect(response?.status(), `${route} status`).toBeLessThan(400);
        await page.waitForLoadState('networkidle');
        const m = await measure(page, route, width, theme);
        all.push(m);
        if (process.env.UX_ASSERT === '1') {
          expect(m.overflow, `${route} ${width} ${theme} overflow`).toBeLessThanOrEqual(1);
          expect(m.overlaps, `${route} ${width} ${theme} overlaps ${m.overlapDetail.join(' | ')}`).toBe(0);
          expect(m.rawKeys, `${route} ${width} ${theme} unresolved translation keys`).toEqual([]);
          if (width < 1024) expect(m.headerHeight, `${route} ${width} header height`).toBeLessThanOrEqual(64);
        }
        if (width === 390 || width === 1280) await page.screenshot({ path: path.join(OUT, `owner${route.replaceAll('/', '_')}-${theme}-${width}.png`) });
      }
    }
  }
  writeFileSync(path.join(OUT, 'owner-metrics.json'), JSON.stringify(all, null, 1));
});
