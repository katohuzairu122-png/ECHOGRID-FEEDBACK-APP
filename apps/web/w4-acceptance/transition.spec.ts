import { createHmac, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { settleApiBudget } from './api-budget';
import authEn from '../messages/en/auth.json';
import dashboardEn from '../messages/en/dashboard.json';
import loyaltyEn from '../messages/en/loyalty.json';
import loyaltyAr from '../messages/ar/loyalty.json';

/**
 * D12-TRANSITION-FINAL-R02 in a REAL browser against the W4 local stack (disposable database, synthetic owner), reached over HTTPS: sign-in and session cookies, the
 * Owner programme replacement (review, acknowledgement, authenticator set-up, password + code, final confirmation, audit history), error handling, no horizontal overflow
 * on phones and desktop, English and Arabic RTL. The authenticator code is computed here from the secret the interface shows (RFC 6238), like a real app would.
 */
const origin = process.env.W4_ORIGIN ?? 'https://localhost:3443';
const API = process.env.W4_API ?? 'http://127.0.0.1:8788/api/v1';
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', process.env.PGPORT ?? '5432', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], {
  encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' },
}).trim();
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const PASSWORD = 'a-strong-test-password';
const tr = loyaltyEn.programmes.transition;
const shot = async (page: Page, name: string) => { if (process.env.W4_SHOTS) await page.screenshot({ path: `${process.env.W4_SHOTS}/${name}.png` }); };

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secretB32: string, stepOffset = 0): string {
  let bits = 0; let value = 0; const bytes: number[] = [];
  for (const ch of secretB32) { value = (value << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; } }
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + stepOffset));
  const mac = createHmac('sha1', Buffer.from(bytes)).update(counter).digest();
  const o = mac[mac.length - 1]! & 15;
  return (((mac[o]! & 0x7f) << 24 | mac[o + 1]! << 16 | mac[o + 2]! << 8 | mac[o + 3]!) % 1_000_000).toString().padStart(6, '0');
}

test.beforeEach(settleApiBudget);

async function signedInOwner(page: Page, slug: string) {
  await page.goto('/signup?role=business');
  await page.getByLabel(authEn.signup.fullNameLabel, { exact: true }).fill('Synthetic Transition Owner');
  await page.getByLabel(authEn.signup.emailLabel, { exact: true }).fill(`${slug}@example.test`);
  const next = page.getByTestId('signup-next');
  if (await next.count()) await next.click();
  await page.getByLabel(authEn.signup.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.locator('#acceptTerms').check();
  await page.getByRole('button', { name: authEn.signup.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT status FROM users WHERE email = '${slug}@example.test'`)).toBe('invited');
  sql(`UPDATE users SET status = 'active', email_verified_at = now() WHERE email = '${slug}@example.test'`);
  await page.goto('/login?role=business');
  await page.getByLabel(authEn.login.emailLabel, { exact: true }).fill(`${slug}@example.test`);
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: authEn.login.submit, exact: true }).click();
  await page.getByLabel(dashboardEn.createBusiness.nameLabel, { exact: true }).fill('Transition W4 Cafe');
  await page.getByRole('button', { name: dashboardEn.createBusiness.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`)).not.toBe('');
}

async function twoProgrammes(page: Page, slug: string): Promise<{ active: string; replacement: string; businessId: string }> {
  const businessId = sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`);
  const login = await page.request.post(`${API}/auth/login`, { data: { email: `${slug}@example.test`, password: PASSWORD } });
  expect(login.ok(), await login.text()).toBe(true);
  const token = ((await login.json()) as { data: { accessToken: string } }).data.accessToken;
  const headers = { Authorization: `Bearer ${token}`, 'X-Business-Id': businessId };
  const post = async (path: string, data: unknown) => {
    const r = await page.request.post(`${API}${path}`, { headers, data });
    expect(r.ok(), `${path}: ${await r.text()}`).toBe(true);
    return ((await r.json()) as { data: { id?: string } }).data;
  };
  const make = async (rate: string) => {
    const draft = await post('/loyalty/programmes', { type: 'LP-03', config: { pointsPerCurrencyUnit: rate, pointsPerCheckin: 0 } });
    await post(`/loyalty/programmes/${draft.id}/validate`, {});
    return draft.id as string;
  };
  const active = await make('1');
  await post(`/loyalty/programmes/${active}/activate`, { confirm: true });
  const replacement = await make('2');
  return { active, replacement, businessId };
}

test('transition: review, acknowledge, authenticator set-up, password + code, confirm, history; wrong code and mismatch handled; no overflow', async ({ page, context }) => {
  test.setTimeout(300_000);
  const slug = `w4t-${randomUUID()}`;
  await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signedInOwner(page, slug);
  const { active, replacement, businessId } = await twoProgrammes(page, slug);
  // Session cookies over HTTPS: the staff cookies are Secure + HttpOnly and survive a reload.
  const cookies = await context.cookies();
  expect(cookies.some((c) => c.secure && c.httpOnly)).toBe(true);

  await page.goto('/dashboard/loyalty/programme');
  const offer = page.getByTestId('guidance-offer');
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await noOverflow(page)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  // The plain activation is replaced by the replacement flow while the runtime is open.
  await expect(page.getByTestId('transition-open')).toBeVisible();
  await page.getByTestId('transition-open').click();
  await expect(page.getByTestId('transition-review')).toBeVisible();
  await expect(page.getByTestId('transition-review')).toContainText(tr.liability.slice(0, 30));
  expect(await noOverflow(page)).toBe(true);
  await shot(page, `en-mobile-1-review-${test.info().project.name}`);
  await page.getByRole('button', { name: loyaltyEn.guidance.next, exact: true }).click();
  await expect(page.getByRole('button', { name: loyaltyEn.guidance.next, exact: true })).toBeDisabled();
  await page.getByTestId('transition-ack').check();
  await page.getByRole('button', { name: loyaltyEn.guidance.next, exact: true }).click();

  // Authenticator set-up: password, key, code from the key.
  await expect(page.getByTestId('transition-setup')).toBeVisible();
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: tr.setupStart, exact: true }).click();
  const secret = (await page.getByTestId('transition-secret').innerText()).trim();
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  expect(sql(`SELECT secret_ciphertext LIKE '%${secret}%' FROM staff_totp_factors f JOIN users u ON u.id = f.user_id WHERE u.email = '${slug}@example.test'`)).toBe('f');
  expect(await noOverflow(page)).toBe(true);
  await page.getByLabel(tr.code, { exact: true }).fill(totp(secret));
  await page.getByRole('button', { name: tr.setupActivate, exact: true }).click();
  await expect(page.getByTestId('transition-verify-submit')).toBeVisible();

  // Wrong code first: explained, nothing advances. Then the right (next-window) code with the password.
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByTestId('transition-code').fill('000000');
  await page.getByTestId('transition-verify-submit').click();
  await expect(page.getByTestId('transition-error')).toHaveText(tr.errCode);
  await expect(page.getByTestId('transition-confirm')).toHaveCount(0);
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill(PASSWORD);
  await page.getByTestId('transition-code').fill(totp(secret, 1));
  await page.getByTestId('transition-verify-submit').click();
  await expect(page.getByTestId('transition-confirm')).toBeVisible();
  expect(await noOverflow(page)).toBe(true);
  await shot(page, `en-mobile-4-confirm-${test.info().project.name}`);
  await page.getByTestId('transition-execute').click();
  await expect(page.getByTestId('transition-done')).toBeVisible();
  expect(sql(`SELECT status FROM loyalty_programs WHERE id = '${replacement}'`)).toBe('active');
  expect(sql(`SELECT status FROM loyalty_programs WHERE id = '${active}'`)).toBe('inactive');
  expect(sql(`SELECT count(*) FROM staff_mfa_action_proofs WHERE business_id = '${businessId}' AND consumed_at IS NOT NULL`)).toBe('1');
  expect(sql(`SELECT count(*) FROM audit_log WHERE business_id = '${businessId}' AND action = 'loyalty.programme_transitioned'`)).toBe('1');
  await page.getByRole('button', { name: loyaltyEn.guidance.done, exact: true }).click();
  await page.reload();
  await expect(page.getByTestId('transition-history')).toBeVisible();
  await expect(page.getByTestId('transition-history').locator('li')).toHaveCount(1);
  for (const width of [320, 768, 1280]) { await page.setViewportSize({ width, height: 900 }); expect(await noOverflow(page)).toBe(true); }
});

test('transition (Arabic): RTL window, readable at 320/390/768, no overflow, translated copy', async ({ page, context }) => {
  test.setTimeout(300_000);
  const slug = `w4t-ar-${randomUUID()}`;
  await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signedInOwner(page, slug);
  const { businessId } = await twoProgrammes(page, slug);
  sql(`UPDATE businesses SET default_locale = 'ar' WHERE id = '${businessId}'`);
  await context.addCookies([{ name: 'ff_locale', value: 'ar', url: origin }]);
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/dashboard/loyalty/programme');
    const offer = page.getByTestId('guidance-offer');
    if (await offer.isVisible()) await offer.getByRole('button').first().click();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    expect(await noOverflow(page)).toBe(true);
    await page.getByTestId('transition-open').click();
    await expect(page.getByTestId('transition-review')).toContainText(loyaltyAr.programmes.transition.liability.slice(0, 20));
    expect(await noOverflow(page)).toBe(true);
    const box = await page.getByTestId('transition-window').boundingBox();
    expect(box && box.x >= 0 && box.x + box.width <= width + 1).toBe(true);
    await shot(page, `ar-rtl-${width}-${test.info().project.name}`);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('transition-window')).toHaveCount(0);
  }
});
