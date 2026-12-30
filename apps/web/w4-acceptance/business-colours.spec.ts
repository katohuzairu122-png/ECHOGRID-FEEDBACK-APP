import { execFileSync } from 'node:child_process';
import { pauseGuideIfOffered } from './guide';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { settleApiBudget } from './api-budget';
import authEn from '../messages/en/auth.json';
import dashboardEn from '../messages/en/dashboard.json';
import loyaltyEn from '../messages/en/loyalty.json';
import loyaltyAr from '../messages/ar/loyalty.json';

/** D12-MASTER-R02A/G in a REAL browser (W4 local stack, disposable DB, synthetic owner): business colours save, inheritance into the Starter identity step, mobile widths, Arabic RTL. */
const origin = process.env.W4_ORIGIN ?? 'http://localhost:3000';
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', process.env.PGPORT ?? '5432', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], { encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' } }).trim();
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
test.beforeEach(settleApiBudget);

async function signedInOwner(page: Page, slug: string) {
  await page.goto('/signup?role=business');
  await page.getByLabel(authEn.signup.fullNameLabel, { exact: true }).fill('Synthetic Colours Owner');
  await page.getByLabel(authEn.signup.emailLabel, { exact: true }).fill(`${slug}@example.test`);
  const next = page.getByTestId('signup-next');
  if (await next.count()) await next.click();
  await page.getByLabel(authEn.signup.passwordLabel, { exact: true }).fill('a-strong-test-password');
  await page.locator('#acceptTerms').check();
  await page.getByRole('button', { name: authEn.signup.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT status FROM users WHERE email = '${slug}@example.test'`)).toBe('invited');
  sql(`UPDATE users SET status = 'active', email_verified_at = now() WHERE email = '${slug}@example.test'`);
  await page.goto('/login?role=business');
  await page.getByLabel(authEn.login.emailLabel, { exact: true }).fill(`${slug}@example.test`);
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill('a-strong-test-password');
  await page.getByRole('button', { name: authEn.login.submit, exact: true }).click();
  await page.getByLabel(dashboardEn.createBusiness.nameLabel, { exact: true }).fill('Colours W4 Cafe');
  await page.getByRole('button', { name: dashboardEn.createBusiness.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`)).not.toBe('');
}
const setColour = (page: Page, id: string, value: string) => page.locator(`#${id}`).evaluate((el, v) => { const i = el as HTMLInputElement; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!; set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }, value);

for (const locale of ['en', 'ar'] as const) {
  test(`${locale}: business colours save, are readable-checked, and the programme identity inherits them (mobile 320/390 and 768)`, async ({ page, context }) => {
    test.setTimeout(240_000);
    const slug = `w4c-${locale}-` + randomUUID();
    const copy = locale === 'ar' ? loyaltyAr.starter.identity : loyaltyEn.starter.identity;
    await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await signedInOwner(page, slug);
    await context.addCookies([{ name: 'ff_locale', value: locale, url: origin }]);
    const businessId = sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`);
    sql(`UPDATE businesses SET default_locale = '${locale}' WHERE id = '${businessId}'`);

    for (const width of [320, 390, 768]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/dashboard/settings');
      await expect(page.getByTestId('business-colours')).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
      if (locale === 'ar') expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
    }
    const othersBefore = sql(`SELECT coalesce(string_agg(business_id::text || primary_color, ',' ORDER BY business_id), '') FROM business_appearance WHERE business_id <> '${businessId}' AND primary_color IS NOT NULL`);
    // WebKit re-renders the section once after hydration; retry until the element is stable and attached.
    await expect(async () => { await page.getByTestId('business-colours').scrollIntoViewIfNeeded({ timeout: 3_000 }); }).toPass({ timeout: 20_000 });
    await setColour(page, 'brand-primaryColor', '#1f3a5f');
    await setColour(page, 'brand-secondaryColor', '#1f3a60');
    await expect(page.getByTestId('business-colours-contrast')).toBeVisible();
    await expect(page.getByTestId('business-colours').getByRole('button').last()).toBeDisabled();
    await setColour(page, 'brand-secondaryColor', '#ffffff');
    await setColour(page, 'brand-accentColor', '#f5c542');
    await expect(page.getByTestId('business-colours-contrast')).toBeHidden();
    await page.getByTestId('business-colours').getByRole('button').last().click();
    await expect(page.getByTestId('business-colours-saved')).toBeVisible();
    await expect.poll(() => sql(`SELECT primary_color || secondary_color || accent_color FROM business_appearance WHERE business_id = '${businessId}'`)).toBe('#1f3a5f#ffffff#f5c542');
    await page.reload();
    await expect(page.locator('#brand-primaryColor')).toHaveValue('#1f3a5f');

    // Inheritance: the Starter identity step starts from the business colours.
    await page.goto('/dashboard/loyalty/starter');
    await pauseGuideIfOffered(page);
    await page.getByTestId('family-continue').click();
    await page.getByTestId('family-customize-now').click();
    await page.getByTestId('starter-next').click();
    await page.getByLabel((locale === 'ar' ? loyaltyAr : loyaltyEn).starter.rewardName).fill('Free coffee');
    await page.getByTestId('starter-next').click();
    await expect(page.getByTestId('starter-identity')).toBeVisible();
    await page.getByTestId('starter-use-business-colours').scrollIntoViewIfNeeded().catch(() => undefined);
    await expect(page.locator('#custom-backgroundColor')).toHaveValue('#1f3a5f');
    await expect(page.locator('#custom-textColor')).toHaveValue('#ffffff');
    expect(copy.brand.use.length).toBeGreaterThan(0);
    expect(await noOverflow(page)).toBe(true);
    // Other tenants' stored colours are unchanged by this business's save.
    expect(sql(`SELECT coalesce(string_agg(business_id::text || primary_color, ',' ORDER BY business_id), '') FROM business_appearance WHERE business_id <> '${businessId}' AND primary_color IS NOT NULL`)).toBe(othersBefore);
  });
}
