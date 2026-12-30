import { execFileSync } from 'node:child_process';
import { pauseGuideIfOffered } from './guide';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { STARTER_COST_ACCEPTANCE_WORDING } from '@echo-grid-feedback/shared-types';
import { settleApiBudget } from './api-budget';
import authEn from '../messages/en/auth.json';
import dashboardEn from '../messages/en/dashboard.json';
import loyaltyEn from '../messages/en/loyalty.json';

/** TENTASHIP-D12 in a REAL browser against the W4 local stack (disposable database, synthetic owner): Starter Loyalty draft, acceptance gate, activation. */
const origin = 'http://localhost:3000';
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', process.env.PGPORT ?? '5432', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], {
  encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' },
}).trim();
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const st = loyaltyEn.starter;

test.beforeEach(settleApiBudget);

async function signedInOwner(page: Page, slug: string) {
  await page.goto('/signup?role=business');
  await page.getByLabel(authEn.signup.fullNameLabel, { exact: true }).fill('Synthetic Starter Owner');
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
  await page.getByLabel(dashboardEn.createBusiness.nameLabel, { exact: true }).fill('Starter W4 Cafe');
  await page.getByRole('button', { name: dashboardEn.createBusiness.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`)).not.toBe('');
}

test('Starter Loyalty: inactive draft, verbatim cost statement, explicit acceptance, Owner activation', async ({ page, context }) => {
  test.setTimeout(240_000);
  const slug = 'w4s-' + randomUUID();
  await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signedInOwner(page, slug);
  const businessId = sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`);
  const rows = (table: string, where = '') => sql(`SELECT count(*) FROM ${table} WHERE business_id = '${businessId}' ${where}`);

  await page.goto('/dashboard/loyalty/programme');
  await pauseGuideIfOffered(page);
  const offer = page.getByTestId('guidance-offer');
  if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
  await expect(page.getByTestId('starter-entry')).toBeVisible();
  await page.getByTestId('starter-entry').getByRole('link', { name: st.entry.cta }).click();
  await expect(page).toHaveURL(/\/dashboard\/loyalty\/starter/);
  // D12-MASTER-R01: eight illustrated families, Starter preselected; gated families cannot be selected; customize is a separate window.
  await expect(page.getByRole('radio')).toHaveCount(8);
  await expect(page.getByTestId('family-points')).toBeChecked();
  await expect(page.getByTestId('family-cashback')).toBeDisabled();
  expect(await noOverflow(page)).toBe(true);
  await page.getByTestId('family-continue').click();
  await expect(page.getByTestId('family-customize')).toBeVisible();
  await page.getByTestId('family-customize-now').click();

  await test.step('approved defaults, editable; the reward step blocks an unnamed reward', async () => {
    await expect(page.getByLabel(/Points per .* spent/)).toHaveValue('1');
    await page.getByTestId('starter-next').click();
    await expect(page.getByLabel(st.rewardThreshold)).toHaveValue('100');
    await page.getByTestId('starter-next').click();
    await expect(page.getByLabel(st.rewardName)).toBeVisible();
    await expect(page.getByTestId('starter-estimate-note')).toBeHidden();
    await page.getByLabel(st.rewardName).fill('Free coffee');
    await page.getByLabel(/Your estimated cost per reward/).fill('2');
    await page.getByTestId('starter-next').click();
  });

  await test.step('identity: business-derived name, palette recolours the live card, logo upload is offered', async () => {
    await expect(page.getByLabel(st.identity.name)).toHaveValue('Starter W4 Cafe Rewards');
    const card = page.getByTestId('starter-identity-preview').getByTestId('branded-card');
    await expect(card).toContainText(st.identity.card.poweredBy);
    await page.getByTestId('starter-palette-navy').click();
    await expect(card).toHaveCSS('background-color', 'rgb(30, 58, 95)');
    await expect(page.getByTestId('starter-logo-input')).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
  });

  await test.step('an unfinished flow is saved as an INACTIVE draft; nothing is live', async () => {
    await page.getByTestId('starter-save-draft').click();
    await expect(page.getByText(loyaltyEn.programmes.saved.draft)).toBeVisible();
    expect(rows('loyalty_programs', "AND status = 'draft'")).toBe('1');
    expect(rows('loyalty_programs', "AND status = 'active'")).toBe('0');
    expect(rows('loyalty_rewards', "AND status = 'inactive' AND points_cost = 100")).toBe('1');
    expect(sql(`SELECT step || ':' || (identity->>'backgroundColor') FROM loyalty_starter_drafts WHERE business_id = '${businessId}' AND completed_at IS NULL`)).toBe('identity:#1e3a5f');
  });

  await test.step('leaving and returning resumes at the exact stage with the saved identity, without a duplicate draft', async () => {
    await page.goto('/dashboard/loyalty/starter');
    await pauseGuideIfOffered(page);
    await expect(page.getByLabel(st.identity.name)).toHaveValue('Starter W4 Cafe Rewards');
    await expect(page.getByTestId('starter-identity-preview').getByTestId('branded-card')).toHaveCSS('background-color', 'rgb(30, 58, 95)');
    expect(rows('loyalty_programs', "AND status = 'draft'")).toBe('1');
  });

  await test.step('costs are labelled as estimates, the approved wording is verbatim and activation needs the explicit acceptance', async () => {
    await page.getByTestId('starter-next').click();
    await expect(page.getByTestId('starter-estimate-note')).toContainText('not platform charges');
    await expect(page.getByText(st.obligationFunded)).toBeVisible();
    await page.getByTestId('starter-next').click();
    await page.getByTestId('starter-next').click();
    await expect(page.getByTestId('starter-statement')).toHaveText(STARTER_COST_ACCEPTANCE_WORDING);
    await expect(page.getByTestId('starter-activate')).toBeDisabled();
    expect(await noOverflow(page)).toBe(true);
    await page.getByTestId('starter-accept').check();
    await page.getByTestId('starter-activate').click();
    await expect(page.getByText(loyaltyEn.programmes.saved.activated)).toBeVisible();
  });

  await test.step('the Owner activation updated the SAME draft: one active programme, one active reward, audited with the acceptance version', async () => {
    expect(rows('loyalty_programs')).toBe('1');
    expect(rows('loyalty_programs', "AND status = 'active'")).toBe('1');
    expect(rows('loyalty_rewards', "AND status = 'active'")).toBe('1');
    expect(sql(`SELECT count(*) FROM audit_log WHERE business_id = '${businessId}' AND action = 'loyalty.starter_activated' AND metadata::text LIKE '%tentaship-starter-cost-acceptance-v1%'`)).toBe('1');
  });
});
