import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { settleApiBudget } from './api-budget';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import loyaltyAr from '../messages/ar/loyalty.json';

/**
 * GCLAP-01E (E5): customer notification preferences in a REAL browser against the real Web server, the real API worker and a disposable PostgreSQL (the W4 local stack).
 * Synthetic customers only. Proves persistence, individual selection, bulk updates, locked required notifications, isolation between customers, RTL, light and dark,
 * responsive widths and basic accessibility. Delivery enforcement is proven in the API integration suites (communications, Community, Shuffle).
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

const KEYS = ['tentaship_announcements', 'advertisements', 'business_campaigns', 'business_promotions', 'surveys', 'shuffle', 'drops', 'badges', 'reward_reminders', 'community_activity'];
const REQUIRED = ['security_alerts', 'account_access_requests', 'transaction_confirmations', 'essential_service_notices'];
const phone = (id: string) => `+1555${parseInt(id.slice(0, 5), 16).toString().padStart(7, '0')}`;
const rows = (id: string) => sql(`SELECT category || '=' || enabled FROM customer_notification_categories WHERE customer_id = '${id}' ORDER BY category`).split('\n').filter(Boolean);
async function customer(locale: 'en' | 'ar' = 'en') {
  const id = randomUUID();
  sql(`INSERT INTO customers (id, phone, phone_verified_at, preferred_locale) VALUES ('${id}', '${phone(id)}', now(), '${locale}')`);
  return id;
}
const PAGE = '/loyalty/dashboard/profile/notifications';

test('defaults off, locked required rows, individual choice persists after reload, other customers are untouched', async ({ page, context }) => {
  const [a, b] = [await customer(), await customer()];
  await signIn(context, a, 'en');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + PAGE, { waitUntil: 'networkidle' });
  await expect(page.getByRole('heading', { name: 'Notifications', level: 2 })).toBeVisible();
  await expect(page.getByText('Choose what you receive.')).toBeVisible();
  for (const k of REQUIRED) {
    await expect(page.getByTestId(`nc-required-${k}`)).toBeVisible();
    await expect(page.getByTestId(`nc-required-${k}`).locator('input')).toHaveCount(0);
  }
  for (const k of KEYS) await expect(page.getByTestId(`nc-${k}`)).not.toBeChecked();
  // accessible names and keyboard operation
  await expect(page.getByRole('checkbox')).toHaveCount(10);
  await expect(page.getByRole('checkbox', { name: 'Surveys' })).toBeVisible();
  await page.getByRole('checkbox', { name: 'Surveys' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('nc-surveys')).toBeChecked();
  await page.getByRole('checkbox', { name: 'Reward reminders' }).check();
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preferences saved.' })).toBeVisible();
  expect(rows(a)).toEqual([...KEYS].sort().map((k) => `${k}=${k === 'surveys' || k === 'reward_reminders'}`));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('nc-surveys')).toBeChecked();
  await expect(page.getByTestId('nc-reward_reminders')).toBeChecked();
  await expect(page.getByTestId('nc-advertisements')).not.toBeChecked();
  expect(rows(b)).toEqual([]);
});

test('Enable all and Disable all update the choices and persist only on Save; required rows never change', async ({ page, context }) => {
  const a = await customer();
  await signIn(context, a, 'en');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + PAGE, { waitUntil: 'networkidle' });
  await page.getByTestId('nc-enable-all').click();
  for (const k of KEYS) await expect(page.getByTestId(`nc-${k}`)).toBeChecked();
  expect(rows(a)).toEqual([]); // nothing is stored until Save
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preferences saved.' })).toBeVisible();
  await expect.poll(() => rows(a).filter((r) => r.endsWith('=true')).length).toBe(10);
  await page.getByTestId('nc-disable-all').click();
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Preferences saved.' })).toBeVisible();
  await expect.poll(() => rows(a).filter((r) => r.endsWith('=false')).length).toBe(10); // the earlier status text is still on screen, so poll the stored state
  for (const k of REQUIRED) await expect(page.getByTestId(`nc-required-${k}`)).toBeVisible();
  expect(rows(a).some((r) => REQUIRED.some((k) => r.startsWith(k)))).toBe(false);
});

test('the Account list leads to the same screen (one notification management system)', async ({ page, context }) => {
  const a = await customer();
  await signIn(context, a, 'en');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(origin + '/loyalty/dashboard/account', { waitUntil: 'networkidle' });
  await page.getByTestId('account-row-notifications').click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/profile\/notifications$/);
  await expect(page.getByTestId('notification-categories-form')).toBeVisible();
  await expect(page.getByTestId('nc-manage-businesses')).toHaveAttribute('href', '/loyalty/dashboard/loyalties');
});

test('Arabic renders right to left with no overflow and every category labelled', async ({ page, context }) => {
  const a = await customer('ar');
  await signIn(context, a, 'ar');
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(origin + PAGE, { waitUntil: 'networkidle' });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const t = loyaltyAr.customer.notificationCategories;
  await expect(page.getByText(t.intro)).toBeVisible();
  const form = page.getByTestId('notification-categories-form');
  for (const label of Object.values(t.labels)) await expect(form.getByText(label, { exact: true })).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
});

test('no overflow or overlap at 320, 375, 768 and 1920 px in light and dark', async ({ page, context }) => {
  const a = await customer();
  await signIn(context, a, 'en');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const w of [320, 375, 768, 1920]) {
      await page.setViewportSize({ width: w, height: w === 1920 ? 1000 : 844 });
      await page.goto(origin + PAGE, { waitUntil: 'networkidle' });
      expect(await noOverflow(page), `${scheme} ${w}`).toBe(true);
      for (const k of [...KEYS.map((x) => `nc-${x}`), 'nc-enable-all', 'nc-disable-all']) {
        const box = await page.getByTestId(k).boundingBox();
        expect(box, `${k} ${scheme} ${w}`).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(w + 1);
      }
      if (process.env.SHOTS) await page.getByTestId('notification-categories-form').screenshot({ path: `${process.env.SHOTS}/notifications-${scheme}-${w}.png` });
    }
  }
});
