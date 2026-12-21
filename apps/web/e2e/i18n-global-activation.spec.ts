import { pauseActivationGuide } from './helpers/guidance';
import { test, expect, type Page } from '@playwright/test';
import { INTENDED_UI_LOCALES, SUPPORTED_LOCALES, BATCH_2_DRAFT_LOCALES, textDirection } from '@echo-grid-feedback/shared-types';

const preview = process.env.TENTASHIP_I18N_LOCAL_PREVIEW === 'true';
const api = 'http://127.0.0.1:8792';
const proof = process.env.CUSTOMER_AUTH_R5_MAILBOX_TOKEN ?? '';
const password = process.env.E2E_CUSTOMER_PASSWORD ?? '';

async function register(page: Page) {
  const email = 'i18n-' + crypto.randomUUID() + '@example.test';
  await page.goto('/loyalty/signup');
  await page.getByLabel('Name', { exact: true }).fill('Synthetic Locale Customer');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Choose a password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible({ timeout: 30_000 });
  const mailbox = await page.request.get(api + '/__test/mailbox?recipient=' + encodeURIComponent(email), { headers: { Authorization: 'Bearer ' + proof } });
  expect(mailbox.status()).toBe(200);
  const payload = await mailbox.json() as { messages: { html: string }[] };
  const link = payload.messages.at(-1)?.html.match(/href="([^"]+)"/)?.[1];
  if (!link || new URL(link).origin !== 'http://localhost:3000') throw Error('Synthetic verification URL missing');
  await page.goto(link);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/, { timeout: 30_000 });
  await pauseActivationGuide(page);
}

async function requestPreference(page: Page, method: 'GET' | 'PUT' = 'GET', locale?: string) {
  const cookies = await page.context().cookies();
  const token = cookies.find(c => c.name === '__Host-ff_customer_access')?.value;
  if (!token) throw Error('Synthetic signed-in customer session missing');
  return page.request.fetch(api + '/api/v1/customer-language', {
    method, headers: { Authorization: 'Bearer ' + token }, ...(method === 'PUT' ? { data: { locale } } : {}),
  });
}
async function storedLocale(page: Page) {
  const response = await requestPreference(page);
  expect(response.status()).toBe(200);
  const payload = await response.json() as { data: { locale: string | null } };
  return payload.data.locale;
}
async function selectLocale(page: Page, locale: string) {
  const select = page.locator('select:visible').filter({ has: page.locator('option[value="en"]') }).first();
  await expect(select).toBeVisible();
  await expect(select).toBeEnabled();
  await select.selectOption(locale);
  await expect(page.locator('html')).toHaveAttribute('lang', locale, { timeout: 30_000 });
  await expect(page.locator('html')).toHaveAttribute('dir', textDirection(locale));
  await expect(select).toHaveValue(locale);
  await expect(select).toBeEnabled();
}

test('signed-in locale selection uses real browser actions and the existing preference API', async ({ page, context }) => {
  expect(process.env.CI).toBe('true');
  expect(proof.length >= 32 && password.length >= 12).toBe(true);
  await register(page);
  const banner = page.getByText('Local language preview. Drafts are not approved for release.', { exact: true });
  if (preview) await expect(banner).toBeVisible(); else await expect(banner).toHaveCount(0);
  const baseline = await storedLocale(page);
  const offered = preview ? INTENDED_UI_LOCALES : SUPPORTED_LOCALES;
  const select = page.locator('select:visible').filter({ has: page.locator('option[value="en"]') }).first();
  await expect(select).toBeVisible();
  expect(await select.locator('option').evaluateAll(options => options.map(o => (o as HTMLOptionElement).value))).toEqual([...offered]);
  for (const locale of offered) {
    console.info('I18N browser mode=' + (preview ? 'isolated-preview' : 'release-gated') + ' locale=' + locale);
    await selectLocale(page, locale);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    expect(await storedLocale(page)).toBe(preview ? baseline : locale);
  }
  if (!preview) {
    const before = await storedLocale(page);
    for (const locale of BATCH_2_DRAFT_LOCALES.filter(code => !SUPPORTED_LOCALES.includes(code))) {
      const denied = await requestPreference(page, 'PUT', locale);
      expect(denied.status()).toBe(400);
    }
    expect(await storedLocale(page)).toBe(before);
    await context.clearCookies({ name: 'ff_locale' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', before!);
  } else {
    // Preview preferences are browser-local and do not alter the customer record.
    await selectLocale(page, 'ur');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'ur');
    expect(await storedLocale(page)).toBe(baseline);
  }
});
