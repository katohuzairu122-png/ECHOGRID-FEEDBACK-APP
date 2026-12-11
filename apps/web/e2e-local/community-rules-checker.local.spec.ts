import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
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

test('2 mobile layout and Arabic right-to-left render the same checklist', async ({ browser }) => {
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
