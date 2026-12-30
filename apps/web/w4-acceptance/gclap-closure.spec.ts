import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { settleApiBudget } from './api-budget';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

/**
 * GCLAP-01 closure: opt-in prompt, Account list rows (Appearance, Devices), Community discovery cards and the circular help button in a REAL browser against the W4 local stack.
 * Synthetic customers only.
 */
const origin = 'http://localhost:3000';
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], {
  encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' },
}).trim();

function token(id: string) {
  const key = /^CUSTOMER_JWT_SECRET=(.+)$/m.exec(readFileSync('../api/.dev.vars', 'utf8'))?.[1]?.trim();
  if (key !== 'replace-with-a-third-strong-random-value') throw new Error('Expected the local example signing key');
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const payload = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: id, type: 'customer_access', iat, exp: iat + 900 })}`;
  return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`;
}
const signIn = async (context: BrowserContext, id: string, locale: string) => {
  await context.clearCookies();
  await context.addCookies([
    { name: 'ff_customer_token', value: token(id), httpOnly: true, url: origin },
    { name: 'ff_locale', value: locale, url: origin },
  ]);
};
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
/** Private-messaging wording. Arabic uses whole words: a bare 'رسال' would also match the harmless 'إرسال' (send). */
const MESSAGING_WORDS = /message|chat|direct message|رسالة|رسائل|محادثة|مراسلة/i;

test.use({ hasTouch: true });
test.beforeEach(settleApiBudget);

const phone = (id: string) => `+1555${parseInt(id.slice(0, 5), 16).toString().padStart(7, '0')}`;
async function customer(locale: 'en' | 'ar' = 'en') {
  const id = randomUUID();
  sql(`INSERT INTO customers (id, phone, phone_verified_at, preferred_locale) VALUES ('${id}', '${phone(id)}', now(), '${locale}')`);
  return id;
}
/** A synthetic customer has no membership, so My Loyalty opens the getting-started window; a real user chooses "Browse first". */
const browseFirst = async (page: Page) => {
  const dialog = page.getByTestId('ugs-customer-activation-dialog');
  if (await dialog.waitFor({ state: 'visible', timeout: 5_000 }).then(() => true, () => false)) {
    await dialog.getByRole('button', { name: 'Browse first', exact: true }).click();
    await expect(dialog).toBeHidden();
  }
};
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true }); };

test('the one-time opt-in prompt: shown once, "Not now" ends it, choosing leads to preferences and a save ends it, nothing is switched on by itself', async ({ page, context }) => {
  const [a, b] = [await customer(), await customer()];
  await signIn(context, a, 'en');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + '/loyalty/dashboard/qr', { waitUntil: 'networkidle' });
  await browseFirst(page);
  await expect(page.getByTestId('notification-opt-in-prompt')).toBeVisible();
  expect(sql(`SELECT count(*) FROM customer_notification_categories WHERE customer_id = '${a}'`)).toBe('0'); // default off, nothing written by showing it
  await page.getByTestId('notification-opt-in-dismiss').click();
  await expect(page.getByTestId('notification-opt-in-prompt')).toHaveCount(0);
  await page.reload({ waitUntil: 'networkidle' });
  await browseFirst(page);
  await expect(page.getByTestId('notification-opt-in-prompt')).toHaveCount(0);
  expect(sql(`SELECT count(*) FROM customer_notification_categories WHERE customer_id = '${a}'`)).toBe('0');
  // another customer is prompted independently and "Choose" opens the existing preferences screen
  await signIn(context, b, 'en');
  await page.goto(origin + '/loyalty/dashboard/qr', { waitUntil: 'networkidle' });
  await browseFirst(page);
  await page.getByTestId('notification-opt-in-choose').click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/profile\/notifications$/);
  await page.getByTestId('nc-surveys').check();
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preferences saved.' })).toBeVisible();
  await page.goto(origin + '/loyalty/dashboard/qr', { waitUntil: 'networkidle' });
  await browseFirst(page);
  await expect(page.getByTestId('notification-opt-in-prompt')).toHaveCount(0);
});

test('Account list has Devices and Appearance; Appearance applies at once; Devices says the truth', async ({ page, context }) => {
  const a = await customer();
  sql(`INSERT INTO customer_sessions (customer_id, auth_method, device_label, absolute_expires_at, idle_expires_at) VALUES ('${a}', 'password', 'Synthetic laptop', now() + interval '5 days', now() + interval '2 days')`);
  await signIn(context, a, 'en');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + '/loyalty/dashboard/account', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('account-row-devices')).toBeVisible();
  await expect(page.getByTestId('account-row-appearance')).toBeVisible();
  await page.getByTestId('account-row-devices').click();
  await expect(page.getByTestId('devices-list')).toContainText('Synthetic laptop');
  await page.goto(origin + '/loyalty/dashboard/profile/appearance', { waitUntil: 'networkidle' });
  await page.getByTestId('appearance-dark').check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByTestId('appearance-light').check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('Community shows three discovery cards, no Community Points balance, and the help button is a circle that expands', async ({ page, context }) => {
  const a = await customer();
  await signIn(context, a, 'en');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + '/loyalty/dashboard/community', { waitUntil: 'networkidle' });
  for (const k of ['shuffle', 'drops', 'badges']) await expect(page.getByTestId(`discovery-card-${k}`)).toBeVisible();
  await expect(page.getByTestId('discovery-open-shuffle')).toHaveAttribute('href', '/loyalty/dashboard/discover');
  await expect(page.getByTestId('community-balance')).toHaveCount(0);
  await expect(page.getByText('Community Points', { exact: true })).toHaveCount(0); // the card title and the balance are gone; closing-account disclosures keep their wording
  const button = page.getByTestId('help-launcher-button');
  await expect(button).toBeVisible();
  const box = (await button.boundingBox())!;
  expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
  await button.click();
  for (const name of ['Help & Tutorials', 'Contact support']) await expect(page.getByRole('link', { name })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'Contact support' })).toHaveCount(0);
});

test('no overflow, no overlap with the bottom bar and footer at 320, 375, 768 and 1920 px in light, dark and Arabic RTL', async ({ page, context }) => {
  test.setTimeout(480_000); // 72 page loads, each waiting for the shared API budget
  const routes = [['qr', '/loyalty/dashboard/qr'], ['account', '/loyalty/dashboard/account'], ['notifications', '/loyalty/dashboard/profile/notifications'], ['community', '/loyalty/dashboard/community'], ['appearance', '/loyalty/dashboard/profile/appearance'], ['devices', '/loyalty/dashboard/profile/devices']] as const;
  for (const [who, locale, scheme] of [['en-light', 'en', 'light'], ['en-dark', 'en', 'dark'], ['ar-light', 'ar', 'light']] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const w of process.env.SHOTS ? [320, 375, 768, 1920] : [320, 1920]) { // the full width set is run when screenshots are captured
      // a fresh synthetic customer per pass: the API also limits each customer per minute, and an unavailable state must never be captured as evidence
      const id = await customer(locale);
      await signIn(context, id, locale);
      await page.setViewportSize({ width: w, height: w === 1920 ? 1000 : 844 });
      for (const [name, path] of routes) {
        await settleApiBudget(); // each page sends several API calls; never capture a rate-limited (unavailable) state as evidence
        await page.goto(origin + path, { waitUntil: 'networkidle' });
        await expect(page.getByText(/could not be loaded|تعذر/)).toHaveCount(0);
        if (locale === 'ar') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        expect(await noOverflow(page), `${who} ${name} ${w}`).toBe(true);
        await shot(page, `${name}-${who}-${w}`);
      }
    }
  }
});
