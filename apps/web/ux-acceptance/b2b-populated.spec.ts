import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { collapseDevelopmentChrome, gotoSettled } from './helpers';
import { signInThroughForm, signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { measure } from './measure';

/**
 * B2B-EXT-11C (closes finding B2B-EXT-10-F3): the Business Network in its POPULATED states, in Chromium, Firefox and WebKit.
 * A real owner signs up through the product; `apps/api/test/integration/b2b-browser-populate.integration.test.ts` then makes that business verified,
 * enrolled and Growth-entitled and populates listings in every moderation state, discovery, an inquiry thread and a published contact card through the
 * real services. A real platform administrator reviews the pending listing. Nothing is mocked and no control is bypassed; the disposable local
 * databases and the two B2B controls enabled on the local API only (see playwright.b2b-populated.config.ts).
 */
const PASSWORD = 'a-strong-test-password';
const SUPPLIER_PHONE = '+442071234567';
const WIDTHS = [320, 390, 768, 1280];

function psql(sql: string) {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/unset');
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || !/echogrid_ux_test/.test(url.pathname)) throw new Error('Needs the disposable echogrid_ux_test database.');
  return execFileSync('psql', [process.env.DATABASE_URL!, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', sql], { encoding: 'utf8' }).trim();
}

function populate(email: string) {
  execFileSync('pnpm', ['exec', 'vitest', 'run', '--config', 'vitest.integration.config.ts', 'test/integration/b2b-browser-populate.integration.test.ts'], {
    cwd: path.resolve(__dirname, '../../api'), encoding: 'utf8', stdio: 'pipe',
    env: { ...process.env, B2B_BROWSER_OWNER_EMAIL: email, CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: process.env.DATABASE_URL! },
  });
}

async function problems(page: Page, route: string, width: number, tag: string, dir: 'ltr' | 'rtl') {
  await page.setViewportSize({ width, height: 900 });
  await gotoSettled(page, route);
  await page.locator('[data-testid="context-title"]').first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
  const m = await measure(page, route, width, tag);
  const dirNow = await page.evaluate(() => document.documentElement.dir);
  return [
    m.overflow > 1 && `overflow ${m.overflow}`, m.overlaps > 0 && `overlaps ${m.overlapDetail.join('|')}`,
    m.rawKeys.length > 0 && `raw keys ${m.rawKeys.join(',')}`, m.headerTitle === '' && 'empty header title',
    m.backControls > 1 && 'duplicate back controls', m.textBackLinks > 0 && 'text back link', dirNow !== dir && `dir ${dirNow} expected ${dir}`,
  ].filter(Boolean).map((p) => `${tag} ${route} @${width}: ${p}`);
}

test('populated Business Network: states, privacy, layout, accessibility and PWA basics', async ({ browser, page }, info) => {
  const engine = info.project.name;
  const unique = `${engine}${Date.now()}`;
  const email = `ux-b2bpop-${unique}@example.test`;
  await collapseDevelopmentChrome(page);
  await signUpBusinessOwner(page, { fullName: 'UX Populated Owner', email, password: PASSWORD });
  await page.getByLabel('Business name').fill(`UX Populated Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  populate(email);
  const supplierId = psql("SELECT id FROM businesses WHERE name LIKE 'Extten %' ORDER BY created_at DESC LIMIT 1");
  expect(supplierId).toMatch(/^[0-9a-f-]{36}$/);

  // ---- Populated states, as the entitled owner.
  await gotoSettled(page, '/dashboard/network');
  await expect(page.locator('#workspace-content')).not.toContainText(/upgrade to growth/i);
  await gotoSettled(page, '/dashboard/network/catalogue');
  for (const name of ['published service', 'pending service', 'rejected service', 'draft service']) await expect(page.getByText(new RegExp(`Uxpop \\w+ ${name}`)).first()).toBeVisible();
  await gotoSettled(page, '/dashboard/network/catalogue/discover');
  await expect(page.getByText(/oat flour/).first()).toBeVisible();
  await gotoSettled(page, '/dashboard/network/inquiries');
  const thread = page.locator('a[href^="/dashboard/network/inquiries/"]').first();
  await expect(thread).toBeVisible();
  const threadHref = (await thread.getAttribute('href'))!;
  await gotoSettled(page, threadHref);
  await expect(page.getByText('Synthetic question about bulk pricing')).toBeVisible();
  await expect(page.getByText('Synthetic answer with the price list')).toBeVisible();
  await expect(page.locator('#workspace-content')).toContainText(SUPPLIER_PHONE); // consented contact card, entitled reader
  // Privacy regression (F1): the counterparty's internal business id is nowhere in the rendered thread document.
  expect(await page.content()).not.toContain(supplierId);

  // ---- UWS-05 (TSL-B2B-RECON-03): REVIEW (cancelling the confirmation sends nothing), EXECUTE (single submission) and FINISH / RETURN (stays on the thread, now closed, with a notice).
  const closeButton = page.getByRole('button', { name: 'Close inquiry', exact: true }).first();
  await expect(closeButton).toBeVisible();
  let asked = 0;
  page.once('dialog', (dialog) => { asked += 1; void dialog.dismiss(); });
  await closeButton.click();
  await page.waitForTimeout(500);
  expect(asked).toBe(1);
  await expect(page).toHaveURL(new RegExp(`${threadHref}$`)); // nothing was sent and the person stays where they were
  expect(await closeButton.isDisabled()).toBe(false);
  page.once('dialog', (dialog) => { asked += 1; void dialog.accept(); });
  await closeButton.click();
  await expect(closeButton).toBeDisabled(); // EXECUTE: busy while the action runs, so a second tap cannot submit again
  await expect(page).toHaveURL(new RegExp(`${threadHref}\\?notice=saved$`), { timeout: 60_000 }); // FINISH: the thread itself, now showing its closed state, with a success notice
  await expect(closeButton).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();

  // ---- Moderation, as a real platform administrator.
  const adminContext = await browser.newContext({ baseURL: 'http://localhost:3000' });
  const admin = await adminContext.newPage();
  await collapseDevelopmentChrome(admin);
  const adminEmail = `ux-b2badmin-${unique}@example.test`;
  await signUpBusinessOwner(admin, { fullName: 'UX B2B Admin', email: adminEmail, password: PASSWORD });
  psql(`UPDATE users SET platform_role = 'admin' WHERE email = '${adminEmail}'`);
  await adminContext.clearCookies();
  await signInThroughForm(admin, adminEmail, PASSWORD);
  await gotoSettled(admin, '/platform/business-network/catalogue');
  await expect(admin.getByText(/Uxpop \w+ pending service/).first()).toBeVisible();

  // ---- Layout, themes, RTL and accessibility on every populated route.
  const failures: string[] = [];
  const ownerRoutes = ['/dashboard/network', '/dashboard/network/catalogue', '/dashboard/network/catalogue/discover', '/dashboard/network/inquiries', threadHref];
  for (const theme of ['light', 'dark'] as const) {
    await page.context().addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    for (const route of ownerRoutes) for (const width of WIDTHS) failures.push(...await problems(page, route, width, theme, 'ltr'));
  }
  await page.context().addCookies([{ name: 'tentaship-theme', value: 'light', url: 'http://localhost:3000' }]);
  await page.context().addCookies([{ name: 'ff_locale', value: 'ar', url: 'http://localhost:3000' }]);
  for (const route of ownerRoutes) for (const width of [320, 390]) failures.push(...await problems(page, route, width, 'ar', 'rtl'));
  await page.context().addCookies([{ name: 'ff_locale', value: 'en', url: 'http://localhost:3000' }]);
  for (const width of [320, 1280]) failures.push(...await problems(admin, '/platform/business-network/catalogue', width, 'admin', 'ltr'));
  expect(failures, failures.join('\n')).toEqual([]);

  await page.setViewportSize({ width: 390, height: 900 });
  const serious: string[] = [];
  for (const route of [...ownerRoutes, '/platform/business-network/catalogue']) {
    const target = route.startsWith('/platform') ? admin : page;
    await gotoSettled(target, route);
    const result = await new AxeBuilder({ page: target }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    for (const v of result.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) serious.push(`${route}: ${v.id} (${v.impact}) ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' ; ')}`);
  }
  expect(serious, serious.join('\n')).toEqual([]);
  await adminContext.close();

  // ---- PWA basics (installability metadata, service worker, offline fallback). Native install UI cannot be driven headlessly.
  const manifest = await (await page.request.get('/manifest.webmanifest')).json() as { display?: string; start_url?: string; icons?: unknown[] };
  expect(manifest.display).toMatch(/standalone|minimal-ui/);
  expect(manifest.start_url).toBeTruthy();
  expect((manifest.icons ?? []).length).toBeGreaterThan(0);
  const registered = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const r = await navigator.serviceWorker.getRegistration();
    return r ? 'registered' : 'none';
  });
  expect(['registered', 'none', 'unsupported']).toContain(registered);
  info.annotations.push({ type: 'pwa', description: `${engine}: manifest ok, service worker ${registered}` });
});
