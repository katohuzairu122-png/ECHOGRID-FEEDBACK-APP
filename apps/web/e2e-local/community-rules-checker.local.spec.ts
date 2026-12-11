import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';

/**
 * COMMUNITY-SCREEN-01C browser acceptance of the live Community Rules Checker in My Posts against a DISPOSABLE local stack (same stack and config as the CP2
 * image journey: playwright.cp2-local.config.ts), with the API started with COMMUNITY_SCREENING_ENABLED:true. NOT part of hosted CI. Synthetic data only.
 * It proves the checklist is driven by the real server, shows actionable corrections, and that submitting still goes to manual review (nothing publishes).
 */
const PASSWORD = 'a-strong-test-password';
const SHOTS = process.env.CP2_SHOTS ?? '/tmp/scr01c-shots';
const API_DIR = resolve(process.cwd(), '../api');
const seed = (...args: string[]) => JSON.parse(execFileSync('npx', ['tsx', 'scripts/acceptance/cp2-image-seed.ts', ...args], { cwd: API_DIR, encoding: 'utf8', env: process.env }).trim().split('\n').pop()!) as Record<string, unknown>;
const run = `${Date.now()}`.slice(-8);
const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
let ownerCookies: Awaited<ReturnType<BrowserContext['cookies']>> = [];

const row = (page: Page, id: string) => page.locator(`[data-testid=rules-check][data-check=${id}]`);
const settled = async (page: Page) => { await expect(page.getByTestId('rules-checker')).toBeVisible({ timeout: 30_000 }); await expect(page.getByTestId('rules-checker')).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 }); };

test.describe.configure({ mode: 'serial' });

test('0 setup: owner with a published profile', async ({ browser }) => {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  const email = `scr01c-owner-${run}@example.test`;
  await signUpBusinessOwner(page, { fullName: 'SCR Owner', email, password: PASSWORD });
  await page.getByLabel('Business name').fill(`SCR Cafe ${run}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  await page.waitForURL('**/dashboard/community');
  ownerCookies = await ctx.cookies();
  expect(seed('publish-profile', email).ok).toBe(true);
  await ctx.close();
});

test('1 live checklist: server-driven, actionable, never a publish', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } }); await ctx.addCookies(ownerCookies);
  const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
  await page.getByRole('button', { name: 'New post' }).click();

  // a clean text post: every applicable check passes, verdict says "ready for review" (never published)
  await page.getByLabel('Post text').fill(`A calm note about our counter ${tag}.`);
  await settled(page);
  await expect(page.getByTestId('rules-checker')).toHaveAttribute('data-verdict', 'eligible');
  await expect(page.getByTestId('rules-check')).toHaveCount(9);
  await expect(page.getByTestId('rules-checker-verdict')).toHaveText('No problems found. Ready to submit for review.');
  await expect(page.getByTestId('rules-checker')).toContainText('An administrator still reviews every post before it is public');
  await page.screenshot({ path: `${SHOTS}/01-clean-desktop.png` });

  // a phone number: needs correction with an actionable instruction, then fixed
  await page.getByLabel('Post text').fill(`Call us on 0771234567 ${tag}`);
  await settled(page);
  await expect(row(page, 'contact_info')).toHaveAttribute('data-status', 'needs_correction');
  await expect(row(page, 'contact_info')).toContainText('Remove email addresses and phone numbers.');
  await expect(page.getByTestId('rules-checker')).toHaveAttribute('data-verdict', 'correction_required');
  await page.screenshot({ path: `${SHOTS}/02-contact-correction-desktop.png` });
  await page.getByLabel('Post text').fill(`Come and see our counter ${tag}`);
  await settled(page);
  await expect(row(page, 'contact_info')).toHaveAttribute('data-status', 'passed');

  // a link to someone else's site, then the profile's own site
  await page.getByLabel(/Link/).fill('https://elsewhere.example/page');
  await settled(page);
  await expect(row(page, 'link')).toHaveAttribute('data-status', 'needs_correction');
  await expect(row(page, 'link')).toContainText('own business website');
  await page.getByLabel(/Link/).fill('https://acceptance.example/menu');
  await settled(page);
  await expect(row(page, 'link')).toHaveAttribute('data-status', 'passed');
  await expect(page.getByTestId('rules-checker')).toHaveAttribute('data-verdict', 'eligible');

  // submitting still goes to manual review: nothing is published by the checklist
  await page.getByTestId('post-save-submit').click();
  const card = page.locator('[data-testid=community-post]', { hasText: `Come and see our counter ${tag}` });
  await expect(card).toHaveAttribute('data-stage', 'awaiting_review', { timeout: 30_000 });
  await expect(card).toContainText("Waiting for the platform's review");
  expect(errors).toEqual([]);
  await ctx.close();
});

test('2 mobile layout renders the checklist without overflow', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx.addCookies(ownerCookies);
  const page = await ctx.newPage();
  await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
  await page.getByRole('button', { name: 'New post' }).click();
  await page.getByLabel('Post text').fill(`Mobile note ${tag} 0771234567`);
  await settled(page);
  await expect(page.getByTestId('rules-check')).toHaveCount(9);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/03-mobile.png`, fullPage: true });
  await ctx.close();
});

/** Contrast ratio of an element's text colour against the first opaque background found walking up its ancestors. */
const contrast = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => {
  const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const lum = ([r, g, b]: number[]) => { const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!); };
  const fg = parse(getComputedStyle(el).color); let bg: number[] = [255, 255, 255]; let n: Element | null = el;
  while (n) { const c = parse(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.95) { bg = c; break; } n = n.parentElement; }
  const a = lum(fg) + 0.05, b = lum(bg) + 0.05; return Math.max(a, b) / Math.min(a, b);
});

const arPosts = JSON.parse(readFileSync(resolve(process.cwd(), 'messages/ar/businessCommunity.json'), 'utf8')).posts as { composer: { new: string } };
// Staff pages take their language from the business's configured default (disposable local database only), not from a cookie.
const setBusinessLocale = (locale: string) => execFileSync('psql', [process.env.DATABASE_URL!, '-qAtc', `update businesses set default_locale='${locale}' where name='SCR Cafe ${run}'`], { encoding: 'utf8' });
const arMessages = (arPosts as unknown as { screening: unknown }).screening as { verdict: Record<string, string>; statuses: Record<string, string>; footnote: string; title: string };

for (const theme of ['dark', 'light'] as const) {
  test(`3 Arabic right-to-left, ${theme === 'dark' ? 'Night (dark)' : 'Day (light)'} theme: real server, readable, no overflow`, async ({ browser }) => {
    setBusinessLocale('ar');
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } }); await ctx.addCookies(ownerCookies);
    await ctx.addCookies([{ name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('button', { name: arPosts.composer.new }).click();
    await page.locator('textarea').first().fill(`مرحبا بكم في مقهانا ${tag}`);
    await settled(page);
    // Arabic wording is not covered by the lexicon: the server escalates it to review, and the page says so in Arabic
    await expect(page.getByTestId('rules-checker')).toHaveAttribute('data-verdict', 'review_required');
    await expect(page.getByTestId('rules-checker-verdict')).toHaveText(arMessages.verdict.review_required!);
    await expect(page.getByTestId('rules-check')).toHaveCount(9);
    await expect(page.getByTestId('rules-checker')).toContainText(arMessages.footnote);
    // a phone number is an objective correction in any language
    await page.locator('textarea').first().fill(`اتصل بنا 0771234567 ${tag}`);
    await settled(page);
    await expect(row(page, 'contact_info')).toHaveAttribute('data-status', 'needs_correction');
    await expect(page.getByTestId('rules-checker')).toHaveAttribute('data-verdict', 'correction_required');
    // layout: checklist sits inside the viewport, direction is right-to-left, nothing overflows horizontally
    const box = await page.getByTestId('rules-checker').boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= 1280).toBe(true);
    expect(await page.getByTestId('rules-checker').evaluate((el) => getComputedStyle(el).direction)).toBe('rtl');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // readability in this theme (WCAG AA 4.5:1 for normal text)
    for (const sel of ['[data-testid=rules-checker-verdict]', '[data-testid=rules-check][data-status=needs_correction]', '[data-testid=rules-check][data-status=passed]']) {
      expect(await contrast(page, sel), `${theme} contrast of ${sel}`).toBeGreaterThanOrEqual(4.5);
    }
    await page.screenshot({ path: `${SHOTS}/04-arabic-rtl-${theme}.png`, fullPage: true });
    // the same view on a phone
    await page.setViewportSize({ width: 390, height: 844 });
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `${SHOTS}/05-arabic-rtl-${theme}-mobile.png`, fullPage: true });
    expect(errors).toEqual([]);
    await ctx.close();
    setBusinessLocale('en');
  });
}
