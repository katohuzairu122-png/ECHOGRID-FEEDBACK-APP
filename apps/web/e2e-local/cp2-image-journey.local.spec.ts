import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { signInThroughForm, signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';

/**
 * CP2-04 browser acceptance of the Community post image journey against a DISPOSABLE local stack (see playwright.cp2-local.config.ts). Synthetic data only.
 * Business (draft, upload, replace, remove, submit) -> platform moderator (text + image, approve) -> customer Feed (desktop, mobile, Night and Day) ->
 * suspension / withdrawal / expiry / restoration -> a text-only post. Customer sessions are minted by the local seed helper (the SMS/e-mail sign-in is not
 * what is under test); the verified-phone gate is satisfied in the local database only.
 */
const PASSWORD = 'a-strong-test-password';
const SHOTS = process.env.CP2_SHOTS ?? '/tmp/cp2-shots';
const API_DIR = resolve(process.cwd(), '../api');
const seed = (...args: string[]) => JSON.parse(execFileSync('npx', ['tsx', 'scripts/acceptance/cp2-image-seed.ts', ...args], { cwd: API_DIR, encoding: 'utf8', env: process.env }).trim().split('\n').pop()!);

const run = `${Date.now()}`.slice(-8);
// Post text may not contain digit runs (the content rules treat them as phone numbers), so posts carry a letter-only tag.
const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
const textWith = `Picture post ${tag}`;
const textPlain = `Plain post ${tag}`;
let ownerCookies: Awaited<ReturnType<BrowserContext['cookies']>> = [];
let adminCookies: Awaited<ReturnType<BrowserContext['cookies']>> = [];
let customerToken = '';
let png1: Buffer; let png2: Buffer;
let withImageHandle = '';

async function fixtures(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 420 } });
  const page = await ctx.newPage();
  const shot = async (color: string, label: string) => {
    await page.setContent(`<body style="margin:0;background:${color};color:#fff;font:700 48px sans-serif;display:grid;place-items:center;height:100vh">${label}</body>`);
    return page.screenshot({ type: 'png' });
  };
  png1 = await shot('#0b6e8a', 'IMAGE ONE');
  png2 = await shot('#8a3b0b', 'IMAGE TWO');
  await ctx.close();
}

const decoded = (page: Page, sel: string) => page.locator(sel).first().evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0);

test.describe.configure({ mode: 'serial' });

test('0 setup: owner, published profile, platform admin, verified customer', async ({ browser }) => {
  await fixtures(browser);
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  const email = `cp2-owner-${run}@example.test`;
  await signUpBusinessOwner(page, { fullName: 'CP2 Owner', email, password: PASSWORD });
  await page.getByLabel('Business name').fill(`CP2 Cafe ${run}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  await page.waitForURL('**/dashboard/community');
  ownerCookies = await ctx.cookies();
  expect(seed('publish-profile', email).ok).toBe(true);
  await ctx.close();

  const actx = await browser.newContext(); const apage = await actx.newPage();
  const adminEmail = `cp2-admin-${run}@example.test`;
  await signUpBusinessOwner(apage, { fullName: 'CP2 Moderator', email: adminEmail, password: PASSWORD });
  expect(seed('make-admin', adminEmail).ok).toBe(true);
  await actx.clearCookies();
  await signInThroughForm(apage, adminEmail, PASSWORD);
  adminCookies = await actx.cookies();
  await actx.close();
  customerToken = seed('customer').token;
});

test('1-4 business: draft, upload, replace, remove, re-add, submit (desktop), then a text-only post', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addCookies(ownerCookies);
  const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
  await page.getByRole('button', { name: 'New post' }).click();
  await page.getByLabel('Post text').fill(textWith);
  // upload, replace, remove, upload again
  const input = page.locator('#post-image');
  await input.setInputFiles({ name: 'one.png', mimeType: 'image/png', buffer: png1 });
  await expect(page.getByTestId('post-image-preview')).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => decoded(page, '[data-testid=post-image-preview]')).toBe(true);
  const first = await page.getByTestId('post-image-preview').getAttribute('src');
  await input.setInputFiles({ name: 'two.png', mimeType: 'image/png', buffer: png2 });
  await expect.poll(async () => page.getByTestId('post-image-preview').getAttribute('src')).not.toBe(first);
  await expect.poll(() => decoded(page, '[data-testid=post-image-preview]')).toBe(true);
  await page.screenshot({ path: `${SHOTS}/01-business-composer-desktop.png` });
  await page.getByRole('button', { name: 'Remove picture' }).click();
  await expect(page.getByTestId('post-image-preview')).toHaveCount(0);
  await input.setInputFiles({ name: 'two.png', mimeType: 'image/png', buffer: png2 });
  await expect(page.getByTestId('post-image-preview')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('post-save-submit').click();
  const card = page.locator('[data-testid=community-post]', { hasText: textWith });
  await expect(card).toHaveAttribute('data-stage', 'awaiting_review', { timeout: 30_000 });
  await expect(card.locator('img')).toBeVisible();
  // a text-only post
  await page.getByRole('button', { name: 'New post' }).click();
  await page.getByLabel('Post text').fill(textPlain);
  await page.getByTestId('post-save-submit').click();
  await expect(page.locator('[data-testid=community-post]', { hasText: textPlain })).toHaveAttribute('data-stage', 'awaiting_review', { timeout: 30_000 });
  expect(errors).toEqual([]);
  await ctx.close();
});

test('5-6 moderator: sees text AND image, approves both', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }); await ctx.addCookies(adminCookies);
  const page = await ctx.newPage();
  await page.goto('/platform/network-moderation'); await collapseDevelopmentBadge(page);
  const withImg = page.locator('article', { hasText: textWith });
  await expect(withImg).toBeVisible({ timeout: 30_000 });
  await withImg.scrollIntoViewIfNeeded(); // images are lazy: a card far down the queue loads when it is reached
  await expect(withImg.getByTestId('review-image')).toBeVisible();
  await expect.poll(() => withImg.locator('img').evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)).toBe(true);
  const plain = page.locator('article', { hasText: textPlain });
  await expect(plain.getByTestId('review-image')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/02-moderator-queue-desktop.png` });
  await withImg.getByRole('button', { name: 'Approve revision' }).click();
  await expect(page.locator('article', { hasText: textWith })).toHaveCount(0, { timeout: 30_000 });
  await page.reload();
  await page.locator('article', { hasText: textPlain }).getByRole('button', { name: 'Approve revision' }).click();
  // Wait for the approval to land before closing the context: closing early cancelled the request and left the text-only post 'submitted'.
  await expect(page.locator('article', { hasText: textPlain })).toHaveCount(0, { timeout: 30_000 });
  await ctx.close();
});

for (const [label, viewport, theme] of [
  ['desktop-night', { width: 1280, height: 900 }, 'dark'], ['desktop-day', { width: 1280, height: 900 }, 'light'],
  ['mobile-night', { width: 390, height: 844 }, 'dark'], ['mobile-day', { width: 390, height: 844 }, 'light'],
] as const) {
  test(`7 customer feed shows the image, text-only unchanged: ${label}`, async ({ browser }) => {
    const ctx = await browser.newContext({ viewport, ...(label.startsWith('mobile') ? { isMobile: true, hasTouch: true } : {}) });
    await ctx.addCookies([
      { name: 'ff_customer_token', value: seed('customer').token, url: 'http://localhost:3000' }, // one customer per test: the API limits requests per customer per minute
      { name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' },
    ]);
    const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/loyalty/dashboard/community/feed'); await collapseDevelopmentBadge(page);
    const card = page.locator('article', { hasText: textWith });
    await expect(card).toBeVisible({ timeout: 45_000 });
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByTestId('feed-post-image')).toBeVisible();
    await expect.poll(() => card.locator('img').evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0), { timeout: 30_000 }).toBe(true);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const plain = page.locator('article', { hasText: textPlain });
    await expect(plain).toBeVisible();
    await expect(plain.locator('img')).toHaveCount(0);
    // the image never overflows its card or the viewport
    const box = await card.locator('img').boundingBox(); const cardBox = await card.boundingBox();
    expect(box!.width).toBeLessThanOrEqual(cardBox!.width + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/03-feed-${label}.png`, fullPage: false });
    expect(errors).toEqual([]);
    withImageHandle = withImageHandle || (await card.locator('img').getAttribute('src'))!.split('/').pop()!;
    await ctx.close();
  });
}

test('8-9 revocation and restoration: suspended, withdrawn, expired close the image; restoring reopens it; an anonymous caller never gets it', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addCookies([{ name: 'ff_customer_token', value: seed('customer').token, url: 'http://localhost:3000' }]);
  const page = await ctx.newPage();
  const status = async () => (await ctx.request.get(`/api/network-post-image/${withImageHandle}`)).status();
  expect(withImageHandle).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(await status()).toBe(200);
  const anon = await browser.newContext();
  expect((await anon.request.get(`/api/network-post-image/${withImageHandle}`)).status()).toBe(404);
  await anon.close();
  // suspension and expiry are reversible (lifting / republishing); withdrawal is permanent by design (a database rule), so it is exercised last and not restored
  for (const state of ['suspended', 'expired'] as const) {
    seed('state', withImageHandle, state);
    expect(await status(), `image closed while ${state}`).toBe(404);
    await page.goto('/loyalty/dashboard/community/feed');
    await expect(page.locator('article', { hasText: textWith })).toHaveCount(0);
    await expect(page.locator('article', { hasText: textPlain })).toBeVisible(); // text-only post keeps working
    seed('state', withImageHandle, 'restore');
    expect(await status(), `image restored after ${state}`).toBe(200);
  }
  await page.goto('/loyalty/dashboard/community/feed');
  await expect(page.locator('article', { hasText: textWith }).getByTestId('feed-post-image')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/04-feed-restored.png` });
  seed('state', withImageHandle, 'withdrawn');
  expect(await status(), 'image closed once withdrawn').toBe(404);
  await page.goto('/loyalty/dashboard/community/feed');
  await expect(page.locator('article', { hasText: textWith })).toHaveCount(0);
  await expect(page.locator('article', { hasText: textPlain })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/05-feed-withdrawn.png` });
  await ctx.close();
});
