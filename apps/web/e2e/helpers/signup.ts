import { execFileSync } from 'node:child_process';
import { expect, type Page } from '@playwright/test';
import { pauseActivationGuide } from './guidance';

/**
 * Business-owner sign-up through the real form. The API limits authentication requests per minute per source address, and the whole browser
 * suite signs people up from one address, so a rejected sign-up (the form stays on /signup) is retried after a pause instead of failing a
 * test for a reason that has nothing to do with what it verifies. A rejected request creates nothing, so repeating the same details is safe.
 */
export interface OwnerSignUp {
  fullName: string;
  email: string;
  password: string;
}

const ATTEMPTS = 6;
const SETTLE_MS = 6000;
const PAUSE_MS = 15000;

/**
 * Business sign-up ends in email verification (#669): the account is created inactive and the form stays on /signup showing the "check your
 * email" state. The disposable test stack has no inbox (its mail goes to the console, and the stored token is hashed), so the verification
 * outcome is recorded directly for this synthetic account, in the local test database only, and the owner then signs in through the real form.
 */
export function recordEmailVerified(email: string) {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/unset');
  if (!['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Recording email verification needs the disposable local test database (DATABASE_URL on localhost).');
  }
  const safe = email.replace(/'/g, "''");
  execFileSync('psql', [process.env.DATABASE_URL!, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c',
    `UPDATE users SET status = 'active', email_verified_at = now() WHERE email = '${safe}' AND status = 'invited'`]);
}

export async function signUpBusinessOwner(page: Page, owner: OwnerSignUp) {
  for (let attempt = 1; ; attempt += 1) {
    await page.goto('/signup?role=business');
    await page.getByLabel('Full name').fill(owner.fullName);
    await page.getByLabel('Email').fill(owner.email);
    await page.getByTestId('signup-next').click();
    await page.getByLabel('Password', { exact: true }).fill(owner.password);
    await page.getByLabel(/I agree to the Terms of Service/).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    try {
      // A rejected sign-up leaves the form with an error alert; an accepted one shows the verification notice and creates the inactive account.
      await expect.poll(() => userExists(owner.email), { timeout: SETTLE_MS }).toBe(true);
      break;
    } catch (error) {
      if (attempt >= ATTEMPTS) throw error;
      await page.waitForTimeout(PAUSE_MS);
    }
  }
  recordEmailVerified(owner.email);
  await signInThroughForm(page, owner.email, owner.password);
}

/** Signs in through the real form. Like sign-up it is rate limited per source address, so a rejected attempt (the page stays on /login) is repeated after a pause. */
export async function signInThroughForm(page: Page, email: string, password: string) {
  for (let attempt = 1; ; attempt += 1) {
    await page.goto('/login?role=business');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    try {
      await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: SETTLE_MS });
      return;
    } catch (error) {
      if (attempt >= ATTEMPTS) throw error;
      await page.waitForTimeout(PAUSE_MS);
    }
  }
}

function userExists(email: string): boolean {
  const safe = email.replace(/'/g, "''");
  return execFileSync('psql', [process.env.DATABASE_URL!, '-X', '-qAt', '-c', `SELECT 1 FROM users WHERE email = '${safe}'`], { encoding: 'utf8' }).trim() === '1';
}

/**
 * A newly created business gets the actual loyalty activation guide on the programme page (reached by tapping Loyalty).
 * Tests of other features pause it through its own Close action.
 */
export async function skipProgrammeSetup(page: Page) {
  // Registration now ends on the dashboard; the guide opens when the owner taps Loyalty, which lands on the programme.
  await expect(page).toHaveURL('/dashboard/overview');
  await page.goto('/dashboard/loyalty');
  await expect(page).toHaveURL(/\/dashboard\/loyalty\/programme/);
  await pauseActivationGuide(page);
  await page.goto('/dashboard/overview');
}
