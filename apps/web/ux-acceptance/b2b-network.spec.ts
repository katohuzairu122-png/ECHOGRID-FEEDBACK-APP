import { test, expect } from '@playwright/test';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { collapseDevelopmentChrome, gotoSettled } from './helpers';
import { measure } from './measure';

/**
 * B2B-EXT-10 block 4: the Business Network workspace (hub, catalogue, inquiries) for a real owner on the real local stack, at the
 * widths of the shared acceptance matrix, light and dark, and in right-to-left and long-label languages.
 * Scope note: this account has not been enrolled, verified or placed on a paid plan, so the routes are measured in the state a
 * new owner actually sees (readiness, locked or empty states). Populated states are covered by the API journey suites
 * (b2b-ext-10-*.integration.test.ts); they need a verified, enrolled, paid business that the browser sign-up flow cannot create.
 */
const ROUTES = ['/dashboard/network', '/dashboard/network/catalogue', '/dashboard/network/inquiries'];
const WIDTHS = [320, 360, 390, 768, 1024, 1280, 1920];

test('Business Network routes: widths, themes and RTL/long-label languages', async ({ page }) => {
  const unique = Date.now();
  await collapseDevelopmentChrome(page);
  await signUpBusinessOwner(page, { fullName: 'UX Network Owner', email: `ux-network-${unique}@example.test`, password: 'a-strong-test-password' });
  await page.getByLabel('Business name').fill(`UX Network Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  const failures: string[] = [];
  const check = async (route: string, width: number, tag: string, dir: 'ltr' | 'rtl') => {
    await page.setViewportSize({ width, height: 900 });
    await gotoSettled(page, route);
    await page.locator('[data-testid="context-title"]').first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
    await page.waitForTimeout(500);
    const m = await measure(page, route, width, tag);
    const dirNow = await page.evaluate(() => document.documentElement.dir);
    const problems = [
      m.overflow > 1 && `overflow ${m.overflow}`,
      m.overlaps > 0 && `overlaps ${m.overlapDetail.join('|')}`,
      m.rawKeys.length > 0 && `raw keys ${m.rawKeys.join(',')}`,
      m.headerTitle === '' && 'empty header title',
      m.backControls > 1 && 'duplicate back controls',
      m.textBackLinks > 0 && 'text back link',
      dirNow !== dir && `dir ${dirNow} expected ${dir}`,
    ].filter(Boolean);
    if (problems.length) failures.push(`${tag} ${route} @${width}: ${problems.join('; ')}`);
  };
  for (const theme of ['light', 'dark'] as const) {
    await page.context().addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    for (const route of ROUTES) for (const width of WIDTHS) await check(route, width, theme, 'ltr');
  }
  await page.context().addCookies([{ name: 'tentaship-theme', value: 'light', url: 'http://localhost:3000' }]);
  for (const { code, dir } of [{ code: 'ar', dir: 'rtl' }, { code: 'de', dir: 'ltr' }, { code: 'fr', dir: 'ltr' }, { code: 'es', dir: 'ltr' }] as const) {
    await page.context().addCookies([{ name: 'ff_locale', value: code, url: 'http://localhost:3000' }]);
    for (const route of ROUTES) for (const width of [320, 390]) await check(route, width, code, dir);
  }
  expect(failures, failures.join('\n')).toEqual([]);
});
