import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect } from '@playwright/test';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';

/**
 * COMMUNITY-SCREEN-01C: with COMMUNITY_SCREENING_ENABLED closed on the API (start the local API WITHOUT that variable) the checklist must be completely
 * absent and My Posts must behave exactly as before: submit still goes to manual review. Disposable local stack only; NOT part of hosted CI.
 */
const PASSWORD = 'a-strong-test-password';
const API_DIR = resolve(process.cwd(), '../api');
const seed = (...args: string[]) => JSON.parse(execFileSync('npx', ['tsx', 'scripts/acceptance/cp2-image-seed.ts', ...args], { cwd: API_DIR, encoding: 'utf8', env: process.env }).trim().split('\n').pop()!) as Record<string, unknown>;
const run = `${Date.now()}`.slice(-8);
const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);

test('control closed: checklist absent (no panel, no unavailable notice), manual review unchanged', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } }); const page = await ctx.newPage(); const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const email = `scr01c-closed-${run}@example.test`;
  await signUpBusinessOwner(page, { fullName: 'SCR Owner', email, password: PASSWORD });
  await page.getByLabel('Business name').fill(`SCR Closed ${run}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  await page.waitForURL('**/dashboard/community');
  expect(seed('publish-profile', email).ok).toBe(true);

  await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
  await page.getByRole('button', { name: 'New post' }).click();
  await page.getByLabel('Post text').fill(`Call us on 0771234567 ${tag}`);
  await page.waitForTimeout(2500); // well past the 600 ms debounce
  await expect(page.getByTestId('rules-checker')).toHaveCount(0);
  await expect(page.getByTestId('rules-check')).toHaveCount(0);
  await expect(page.getByText('Community rules check')).toHaveCount(0);
  await expect(page.getByText(/not available right now/i)).toHaveCount(0); // 404 must read as closed, not as a failure
  await expect(page.getByTestId('post-composer')).toBeVisible();

  // the existing behaviour is intact: submit goes to platform review (the existing server-side rule rejects the phone number only at its own checks)
  await page.getByLabel('Post text').fill(`Come and see our counter ${tag}`);
  await page.getByTestId('post-save-submit').click();
  const card = page.locator('[data-testid=community-post]', { hasText: `Come and see our counter ${tag}` });
  await expect(card).toHaveAttribute('data-stage', 'awaiting_review', { timeout: 30_000 });
  expect(errors).toEqual([]);
  await ctx.close();
});
