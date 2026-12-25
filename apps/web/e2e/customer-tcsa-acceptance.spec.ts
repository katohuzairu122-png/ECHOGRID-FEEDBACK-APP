import { pauseCustomerGuide } from './helpers/guidance';
import { test, expect, type Page } from '@playwright/test';

/**
 * HFR-11 acceptance: the customer TCSA path end to end on the disposable customer-auth fixture. A synthetic customer registers
 * and confirms by mailbox link, a synthetic business with an approved plan and an ACTIVE member-audience campaign is seeded
 * through the guarded fixture endpoint, and the customer sees the offer, claims it through the real API and sees the ticket.
 * Nothing here touches a shared database, Digital Commerce or any real payment.
 */
test.skip(process.env.CUSTOMER_AUTH_R5_TEST_ONLY !== 'true', 'Disposable customer-auth fixture only');
test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

const api = 'http://127.0.0.1:8792';
const fixtureHeaders = { Authorization: `Bearer ${process.env.CUSTOMER_AUTH_R5_MAILBOX_TOKEN ?? ''}` };
const recipient = (process.env.E2E_CUSTOMER_EMAIL ?? '').replace('@', '-tcsa@');
const password = process.env.E2E_CUSTOMER_PASSWORD ?? '';

async function confirmationLink(page: Page): Promise<string> {
  const response = await page.request.get(`${api}/__test/mailbox?recipient=${encodeURIComponent(recipient)}`, { headers: fixtureHeaders });
  expect(response.status()).toBe(200);
  const messages = (await response.json()).messages as Array<{ html: string }>;
  const link = [...messages].reverse().find((m) => m.html.includes('/loyalty/signup/verify'))?.html.match(/href="([^"]+)"/)?.[1];
  expect(Boolean(link)).toBe(true);
  return link!.replaceAll('&amp;', '&');
}

test('customer sees a member offer, claims it, and holds the ticket (no overflow at 320 px)', async ({ page }) => {
  const reset = await page.request.post(`${api}/__test/reset-acceptance-budgets`, { headers: fixtureHeaders, data: {} });
  expect(reset.ok()).toBe(true);
  await page.goto('/loyalty/signup');
  await page.getByLabel('Name', { exact: true }).fill('Synthetic TCSA customer');
  await page.getByLabel('Email', { exact: true }).fill(recipient);
  await page.getByLabel('Choose a password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Send confirmation link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.goto(await confirmationLink(page));
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/loyalty\/dashboard\/loyalties(?:\?|$)/);
  await pauseCustomerGuide(page);

  const seeded = await page.request.post(`${api}/__test/seed-tcsa-offer`, { headers: fixtureHeaders, data: { recipient } });
  expect(seeded.status()).toBe(200);
  const { publicationId } = (await seeded.json()) as { publicationId: string };

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/loyalty/dashboard/offers');
  const offer = page.getByTestId(`offer-${publicationId}`);
  await expect(offer).toBeVisible();
  await offer.getByRole('button').click();
  await expect(page.getByTestId('tickets-empty')).toHaveCount(0);
  await expect(page.locator('[data-testid^="ticket-"]')).toHaveCount(1);
  await expect(offer.getByRole('button')).toHaveCount(0); // already claimed: no second claim control
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
