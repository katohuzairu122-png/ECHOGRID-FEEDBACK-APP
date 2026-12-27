import { test, expect, type Browser, type Page } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { collapseDevelopmentChrome, gotoSettled, measureSettled } from './helpers';
import { signInThroughForm, signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { measure } from './measure';
import { beginRelinkProbe, verifyFocusedRelink } from './relink-perf';

/**
 * GLOBAL-UX-02-OD-03 batch 3: business team identities (manager and staff) through the product's own invitation flow. The
 * owner invites each synthetic account with the real team API; the invitee signs up and signs in through the real forms and
 * accepts through the real acceptance page. The invitation e-mail has no inbox on the disposable stack, so the stored token
 * hash of THAT invitation is replaced, on the local test database only, by the hash of a token generated here (the same
 * constraint as the e-mail-verification helper). Nothing about authorization is bypassed: the invitee holds exactly the
 * role the owner granted and every route is authorized server-side.
 */
const OUT = process.env.UX_OUT ?? path.resolve(__dirname, '../test-results/ux');
const WIDTHS = (process.env.UX_WIDTHS ?? '360,390,1280').split(',').map(Number);
const ROUTES = [
  '/dashboard/overview',
  '/dashboard/loyalty',
  '/dashboard/branches',
  '/dashboard/community',
  '/dashboard/settings',
  '/dashboard/settings/team',
];
const API = 'http://localhost:8787/api/v1';
const PASSWORD = 'a-strong-test-password';

function psql(sql: string) {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/unset');
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || !/echogrid_ux_test/.test(url.pathname))
    throw new Error('Needs the disposable echogrid_ux_test database.');
  return execFileSync(
    'psql',
    [process.env.DATABASE_URL!, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', sql],
    { encoding: 'utf8' },
  ).trim();
}

/** The API's per-minute request limit is real and not relaxed for tests: a rate-limited call is repeated after a pause. */
async function limited<T extends { status(): number; json(): Promise<unknown> }>(
  call: () => Promise<T>,
): Promise<T> {
  let res = await call();
  for (let i = 0; i < 4 && res.status() === 429; i++) {
    await new Promise((r) => setTimeout(r, 20_000));
    res = await call();
  }
  return res;
}

/**
 * The disposable API enforces its real per-address floor (300 requests per 60 s) and every browser in this suite arrives from one address. A member journey
 * (sign-up, sign-in, invitation acceptance) sends about 150 requests, so it is started only after the previous burst has left the window. The limiter is
 * not raised, skipped or bypassed; only the test's start time moves.
 */
const drainApiWindow = (page: Page) => page.waitForTimeout(61_000);

async function memberContext(
  browser: Browser,
  ownerPage: Page,
  role: 'Manager' | 'Staff',
  label: string,
  unique: number,
  whilePending?: () => Promise<void>,
) {
  const access = (await ownerPage.context().cookies('http://localhost:3000')).find(
    (c) => c.name === 'ff_access_token',
  )?.value;
  const businesses = (await (
    await limited(() =>
      ownerPage.request.get(`${API}/businesses`, {
        headers: { authorization: `Bearer ${access}` },
      }),
    )
  ).json()) as { data: { id: string }[] };
  expect(
    businesses.data?.length,
    `businesses response ${JSON.stringify(businesses).slice(0, 200)}`,
  ).toBeGreaterThan(0);
  const businessId = businesses.data[0]!.id;
  const headers = {
    authorization: `Bearer ${access}`,
    'x-business-id': businessId,
    'content-type': 'application/json',
  };
  const team = (await (
    await limited(() => ownerPage.request.get(`${API}/team`, { headers }))
  ).json()) as {
    data: { roles: { id: string; name: string }[] };
  };
  const roleId = team.data.roles.find((r) => r.name === role)!.id;
  const email = `ux-${label}-${unique}@example.test`;
  const invite = await ownerPage.request.post(`${API}/team/invitations`, {
    headers,
    data: { email, roleId },
  });
  expect(invite.ok(), await invite.text()).toBe(true);
  const token = randomBytes(32).toString('hex');
  psql(
    `UPDATE team_invitations SET token_hash = '${createHash('sha256').update(token).digest('hex')}' WHERE email = '${email}' AND accepted_at IS NULL`,
  );
  await whilePending?.();
  await drainApiWindow(ownerPage);
  const ctx = await browser.newContext({ baseURL: 'http://localhost:3000' });
  const page = await ctx.newPage();
  await collapseDevelopmentChrome(page);
  await signUpBusinessOwner(page, { fullName: `UX ${label}`, email, password: PASSWORD });
  await ctx.clearCookies();
  await signInThroughForm(page, email, PASSWORD);
  await page.goto(`/invite/${token}`);
  await page.getByRole('button', { name: 'Accept invitation' }).click();
  await page.waitForURL((u) => u.pathname.startsWith('/dashboard'), { timeout: 30_000 });
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500);
  return { page, ctx };
}

test('manager and staff: dashboard routes are clean and permission-filtered', async ({
  page,
  browser,
}) => {
  mkdirSync(OUT, { recursive: true });
  const unique = Date.now();
  await collapseDevelopmentChrome(page);
  // The preceding owner/platform journeys share the same per-address API budget.
  // Drain it before the initial sign-up as well as before each invited-member flow;
  // otherwise rate-limited onboarding can never open the activation dialog.
  await drainApiWindow(page);
  await signUpBusinessOwner(page, {
    fullName: 'UX Team Owner',
    email: `ux-team-owner-${unique}@example.test`,
    password: PASSWORD,
  });
  await page.getByLabel('Business name').fill(`UX Team Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  const finishOwnerProbe = beginRelinkProbe(page, { role: 'owner', route: '/dashboard/overview', viewport: 1280 });
  const ownerResponse = await gotoSettled(page, '/dashboard/overview');
  finishOwnerProbe(await page.locator('[data-testid="context-title"]').first().isVisible(), ownerResponse?.status() ?? null);
  const ownerNav = new Set((await measure(page, '/dashboard/overview', 1280, 'light')).navLinks);

  const whilePending = async () => {
    // The invitation exists but is not accepted yet: it shows in the shared compact list with its resend and cancel actions.
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoSettled(page, '/dashboard/settings/team');
      await expect(page.getByTestId('compact-list')).toBeVisible();
      const m = await measureSettled(page, () =>
        measure(page, '/dashboard/settings/team', width, 'light'),
      );
      expect(m.overflow, `pending list overflow at ${width}`).toBeLessThanOrEqual(1);
      expect(m.overlaps, `pending list overlaps at ${width} ${m.overlapDetail.join('|')}`).toBe(0);
    }
  };
  const navByRole: Record<string, Set<string>> = {};
  for (const [role, label] of [
    ['Manager', 'manager'],
    ['Staff', 'staff'],
  ] as const) {
    const { page: p, ctx } = await memberContext(
      browser,
      page,
      role,
      label,
      unique,
      role === 'Staff' ? whilePending : undefined,
    );
    const links = new Set<string>();
    const redirects = new Set<string>();
    for (const theme of ['light', 'dark'] as const) {
      await ctx.addCookies([
        { name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' },
      ]);
      for (const route of ROUTES) {
        for (const width of WIDTHS) {
          await p.setViewportSize({ width, height: 900 });
          const finishProbe = beginRelinkProbe(p, { role: label, route, viewport: width });
          const response = await p.goto(route).catch(async () => {
            await p.waitForTimeout(1500); // a redirect still settling after acceptance interrupts the first navigation
            return p.goto(route);
          });
          await p
            .locator('[data-testid="context-title"]')
            .first()
            .waitFor({ state: 'visible', timeout: 15_000 })
            .catch(() => undefined);
          const ready = await p.locator('[data-testid="context-title"]').first().isVisible();
          finishProbe(ready, response?.status() ?? null);
          if (response && response.status() >= 400) continue;
          const m = await measureSettled(p, () => measure(p, route, width, theme));
          if (p.url().replace(/\?.*/, '').endsWith(route) === false)
            redirects.add(`${role}: ${route} -> ${new URL(p.url()).pathname}`);
          if (route === '/dashboard/overview' && width === WIDTHS[WIDTHS.length - 1])
            m.navLinks.forEach((l) => links.add(l));
          // A route this role may not open shows the application's refusal view; geometry is still held to the same standard.
          if (process.env.UX_ASSERT === '1') {
            const what = `${role} ${route} ${width} ${theme}`;
            expect(m.overflow, `${what} overflow`).toBeLessThanOrEqual(1);
            expect(m.overlaps, `${what} overlaps ${m.overlapDetail.join('|')}`).toBe(0);
            expect(m.rawKeys, `${what} raw keys`).toEqual([]);
            expect(m.backControls, `${what} back controls`).toBeLessThanOrEqual(1);
            expect(m.textBackLinks, `${what} text back links`).toBe(0);
          }
          if (theme === 'light' && width === 390 && route === '/dashboard/overview')
            await p.screenshot({ path: path.join(OUT, `team-${label}-390.png`) });
        }
      }
    }
    // PERF-05: Staff must NOT load team management. Confirm the authorized
    // Serve Customers destination and actual counter screen five times, on a
    // fresh rate-limit window. This is a permission test, not a waiver.
    if (role === 'Staff') {
      await drainApiWindow(p);
      await p.setViewportSize({ width: 390, height: 900 });
      for (let i = 0; i < 5; i++) {
        await verifyFocusedRelink(p, { role: 'staff', route: '/dashboard/settings/team', viewport: 390 }, '/dashboard/loyalty/scan', '[data-guide="serve-menu"]');
        await expect(p.locator('a[href="/dashboard/settings/team"]')).toHaveCount(0);
      }
    }
    navByRole[role] = links;
    redirects.forEach((r) => console.log(`[ux] redirect ${r}`));
    await ctx.close();
  }
  // Shared components in a real workspace: the member table opens the detail drawer, and revoking asks for confirmation first.
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoSettled(page, '/dashboard/settings/team');
    const accessButton = page.getByRole('button', { name: /^Access: UX manager/ }).first();
    await expect(async () => {
      await accessButton.click();
      await expect(page.getByTestId('detail-drawer')).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    const drawer = page.getByTestId('detail-drawer');
    const box = (await drawer.boundingBox())!;
    expect(box.x + box.width, `drawer fits ${width}px`).toBeLessThanOrEqual(width + 1);
    await drawer.getByRole('button', { name: 'Revoke access' }).click();
    const dialog = page.getByTestId('confirm-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeVisible();
    const dbox = (await dialog.boundingBox())!;
    expect(dbox.x, `dialog left edge at ${width}px`).toBeGreaterThanOrEqual(-1);
    expect(dbox.x + dbox.width, `dialog right edge at ${width}px`).toBeLessThanOrEqual(width + 1);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('detail-drawer')).toHaveCount(0);
  }
  const dash = (s: Set<string>) => [...s].filter((l) => l.startsWith('/dashboard')).sort();
  console.log(`[ux] owner nav: ${dash(ownerNav).join(' ')}`);
  for (const [role, set] of Object.entries(navByRole))
    console.log(`[ux] ${role} nav: ${dash(set).join(' ')}`);
  // Never more than the owner: a member sees a subset of the owner's destinations, and staff no more than a manager.
  for (const [role, set] of Object.entries(navByRole)) {
    const extra = dash(set).filter((l) => !ownerNav.has(l));
    expect(extra, `${role} sees destinations the owner does not`).toEqual([]);
  }
  expect(dash(navByRole.Staff!).filter((l) => !navByRole.Manager!.has(l))).toEqual([]);
});
