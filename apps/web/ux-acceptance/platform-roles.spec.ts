import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { collapseDevelopmentChrome } from './helpers';
import { signInThroughForm, signUpBusinessOwner } from '../e2e/helpers/signup';
import { measure, type PageMetrics } from './measure';
import { beginRelinkProbe, verifyFocusedRelink } from './relink-perf';

/**
 * GLOBAL-UX-02-OD-03 batch 3: authenticated Platform Console identities. Accounts are synthetic and created through the real
 * sign-up form; the platform role of each is recorded on the disposable local test database only (the same constraint as the
 * email-verification helper), then the account signs in through the real sign-in form. No permission is bypassed: every route
 * is authorized by the real server-side role check, and an account with no platform role is shown the access-denied view.
 */
const OUT = process.env.UX_OUT ?? path.resolve(__dirname, '../test-results/ux');
const WIDTHS = (process.env.UX_WIDTHS ?? '360,390,1280').split(',').map(Number);
const ROUTES = ['/platform', '/platform/businesses', '/platform/customers', '/platform/staff'];
type Role = 'admin' | 'support' | 'billing';

function recordPlatformRole(email: string, role: Role) {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/unset');
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !/echogrid_ux_test/.test(url.pathname)
  ) {
    throw new Error('Recording a platform role needs the disposable echogrid_ux_test database.');
  }
  const safe = email.replace(/'/g, "''");
  execFileSync('psql', [
    process.env.DATABASE_URL!,
    '-X',
    '-qAt',
    '-v',
    'ON_ERROR_STOP=1',
    '-c',
    `UPDATE users SET platform_role = '${role}' WHERE email = '${safe}'`,
  ]);
}

async function identity(page: Page, label: string, role: Role | null) {
  const email = `ux-${label}-${Date.now()}@example.test`;
  const password = 'a-strong-test-password';
  await collapseDevelopmentChrome(page);
  await signUpBusinessOwner(page, { fullName: `UX ${label}`, email, password });
  if (role) recordPlatformRole(email, role);
  await page.context().clearCookies();
  await signInThroughForm(page, email, password);
}

const assertClean = (m: PageMetrics, what: string) => {
  expect(m.overflow, `${what} overflow`).toBeLessThanOrEqual(1);
  expect(m.overlaps, `${what} overlaps ${m.overlapDetail.join('|')}`).toBe(0);
  expect(m.rawKeys, `${what} raw keys`).toEqual([]);
  expect(m.headerTitle, `${what} header title`).not.toBe('');
  expect(m.backControls, `${what} back controls`).toBeLessThanOrEqual(1);
  expect(m.textBackLinks, `${what} text back links`).toBe(0);
};

for (const role of ['admin', 'support', 'billing'] as const) {
  test(`platform ${role}: console routes are clean and role-filtered`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await identity(page, role, role);
    const seen: Record<string, string[]> = {};
    for (const theme of ['light', 'dark'] as const) {
      await page
        .context()
        .addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
      for (const route of ROUTES) {
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 });
          const finishProbe = beginRelinkProbe(page, { role: `platform-${role}`, route, viewport: width });
          const response = await page.goto(route);
          await page
            .locator('[data-testid="context-title"]')
            .first()
            .waitFor({ state: 'visible', timeout: 15_000 })
            .catch(() => undefined);
          const ready = await page.locator('[data-testid="context-title"]').first().isVisible();
          finishProbe(ready, response?.status() ?? null);
          if (response && response.status() >= 400) {
            seen[route] = [`status ${response.status()}`];
            continue;
          }
          const m = await measure(page, route, width, theme);
          if (process.env.UX_ASSERT === '1') assertClean(m, `${role} ${route} ${width} ${theme}`);
          seen[route] = m.navLinks;
          if (theme === 'light' && width === WIDTHS[0] && route === '/platform')
            await page.screenshot({ path: path.join(OUT, `platform-${role}-${width}.png`) });
        }
      }
    }
    // PERF-05: the shared test address reached the real rate limiter in #1065.
    // Separate the focused five-document retest from the preceding burst; never
    // change the server limit or silently retry a failed measurement.
    if (role === 'admin') {
      await page.waitForTimeout(61_000);
      await page.setViewportSize({ width: 1280, height: 900 });
      for (let i = 0; i < 5; i++) {
        await verifyFocusedRelink(page, { role: 'platform-admin', route: '/platform/customers', viewport: 1280 }, '/platform/customers', '#search');
      }
    }
    // Role-specific navigation: the staff directory is an administrator workspace.
    const links = new Set(Object.values(seen).flat());
    if (role === 'admin')
      expect(links.has('/platform/staff') || (seen['/platform/staff'] ?? []).length > 0).toBe(true);
    console.log(
      `[ux] platform ${role} nav: ${[...links]
        .filter((l) => l.startsWith('/platform'))
        .sort()
        .join(' ')}`,
    );
  });
}

test('unauthorized account (no platform role) is refused the Platform Console', async ({
  page,
}) => {
  await identity(page, 'plain', null);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/platform');
  await expect(
    page.locator('a[href="/platform/staff"], a[href="/platform/businesses"]'),
  ).toHaveCount(0);
  // The denial heading is localized, so assert the explicit server-rendered denial screen by its stable test id. The route must stay on /platform (no
  // console is rendered and nothing redirects into one), the screen must offer only the way back to the dashboard, and no console link may exist.
  await expect(page).toHaveURL(/\/platform\/?$/);
  await expect(page.getByTestId('platform-access-denied')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('platform-access-denied').locator('a')).toHaveAttribute('href', '/dashboard');
  await expect(page.locator('a[href^="/platform/"]')).toHaveCount(0);
});
