import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { settleApiBudget } from './api-budget';
import { expect, test, type Page } from '@playwright/test';
import authEn from '../messages/en/auth.json';
import dashboardEn from '../messages/en/dashboard.json';
import dashboardAr from '../messages/ar/dashboard.json';

/**
 * SURVEYS-FINAL-01 acceptance in a REAL browser against the real Web server, API worker and a disposable PostgreSQL (the W4 local stack).
 * The business owner drives the whole builder in the browser. The customer's answers go through the real customer API with a signed
 * synthetic customer token (the customer form itself is covered by its own unit tests). Synthetic data only.
 */
const origin = 'http://localhost:3000';
const API = 'http://127.0.0.1:8787/api/v1';
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', process.env.PGPORT ?? '5432', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], {
  encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' },
}).trim();
const sv = dashboardEn.surveys;

function token(id: string) {
  const key = /^CUSTOMER_JWT_SECRET=(.+)$/m.exec(readFileSync('../api/.dev.vars', 'utf8'))?.[1]?.trim();
  if (key !== 'replace-with-a-third-strong-random-value') throw new Error('Expected the local example signing key');
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const payload = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: id, type: 'customer_access', iat, exp: iat + 900 })}`;
  return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`;
}
const customerApi = (id: string, path: string, init: { method?: string; body?: unknown } = {}) =>
  fetch(`${API}/surveys/me${path}`, { method: init.method ?? 'GET', headers: { Authorization: `Bearer ${token(id)}`, 'Content-Type': 'application/json' }, ...(init.body ? { body: JSON.stringify(init.body) } : {}) });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const phoneOf = (id: string) => `+1555${parseInt(id.slice(0, 5), 16).toString().padStart(7, '0')}`;

test.use({ hasTouch: true });
test.beforeEach(settleApiBudget); // see api-budget.ts: the shared 300/min API floor must not be spent by the previous test

test('business creates, publishes, distributes, reviews and closes a survey; customers answer through the real API', async ({ page, context }) => {
  test.setTimeout(240_000);
  const slug = 'w4s-' + randomUUID();
  await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });

  await test.step('owner signs up, verifies (recorded directly: no inbox on the stack), signs in and creates the business', async () => {
    await page.goto('/signup?role=business');
    await page.getByLabel(authEn.signup.fullNameLabel, { exact: true }).fill('Synthetic Surveys Owner');
    await page.getByLabel(authEn.signup.emailLabel, { exact: true }).fill(`${slug}@example.test`);
    await page.getByTestId('signup-next').click();
    await page.getByLabel(authEn.signup.passwordLabel, { exact: true }).fill('a-strong-test-password');
    await page.locator('#acceptTerms').check();
    await page.getByRole('button', { name: authEn.signup.submit, exact: true }).click();
    await expect.poll(() => sql(`SELECT status FROM users WHERE email = '${slug}@example.test'`)).toBe('invited');
    sql(`UPDATE users SET status = 'active', email_verified_at = now() WHERE email = '${slug}@example.test'`);
    await page.goto('/login?role=business');
    await page.getByLabel(authEn.login.emailLabel, { exact: true }).fill(`${slug}@example.test`);
    await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill('a-strong-test-password');
    await page.getByRole('button', { name: authEn.login.submit, exact: true }).click();
    await page.getByLabel(dashboardEn.createBusiness.nameLabel, { exact: true }).fill('Surveys W4 Cafe');
    await page.getByRole('button', { name: dashboardEn.createBusiness.submit, exact: true }).click();
    await expect.poll(() => sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`)).not.toBe('');
  });
  const businessId = sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`);

  await test.step('Overview shows an honest empty state, not zeros', async () => {
    await page.goto('/dashboard/surveys');
    await expect(page.getByText(sv.overview.emptyTitle)).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
  });

  await test.step('guided builder: template, edit, audience, distribution, mobile preview, publish', async () => {
    await page.goto('/dashboard/surveys/templates');
    await page.getByRole('link', { name: sv.templates.use }).first().click();
    await expect(page.getByTestId('survey-wizard')).toBeVisible();
    await expect(page.getByTestId('wz-name')).toHaveValue(sv.templates.satisfaction.name);
    // Edit: rename and add one question of our own.
    await page.getByTestId('wz-name').fill('W4 Satisfaction');
    await page.getByTestId('wz-next').click(); // questions
    await page.getByTestId('wz-add-question').click();
    const last = page.locator('[data-testid^="wz-question-"]').last();
    await last.locator('input').first().fill('Favourite item?');
    await last.locator('select').first().selectOption('single_choice');
    await last.locator('textarea').fill('Coffee\nTea');
    await page.getByTestId('wz-next').click(); // audience
    await page.getByTestId('wz-audience').selectOption('business_member');
    await page.getByTestId('wz-next').click(); // distribution
    await page.getByLabel(sv.builder.maxResponses).fill('50');
    await page.getByTestId('wz-next').click(); // preview
    await page.getByRole('button', { name: sv.builder.mobile }).click();
    await expect(page.getByTestId('wz-preview')).toHaveAttribute('data-viewport', 'mobile');
    await expect(page.getByTestId('wz-preview').getByText('Favourite item?')).toBeVisible();
    await expect(page.getByTestId('wz-issues')).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
    await page.getByTestId('wz-next').click(); // publication
    await page.getByTestId('wz-publish').click();
    await expect(page).toHaveURL(/\/dashboard\/surveys\/my/);
  });
  const campaignId = sql(`SELECT id FROM survey_campaigns WHERE business_id = '${businessId}' AND status = 'active'`);
  expect(campaignId).toMatch(/^[0-9a-f-]{36}$/);
  expect(sql(`SELECT v.status FROM survey_versions v JOIN survey_campaigns c ON c.survey_version_id = v.id WHERE c.id = '${campaignId}'`)).toBe('published');

  await test.step('builder validation blocks an empty draft', async () => {
    await page.goto('/dashboard/surveys/new');
    await page.getByTestId('wz-next').click();
    await expect(page.getByTestId('wz-step-issues')).toBeVisible();
  });

  await test.step('Distribution: survey link and QR, no messaging channel', async () => {
    await page.goto('/dashboard/surveys/distribution');
    await expect(page.getByTestId(`qr-${campaignId}`)).toBeVisible();
    await expect(page.getByText(`/loyalty/dashboard/surveys/${campaignId}`).first()).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
  });

  // Reward rule (platform-administered; inserted directly as the platform would) and two customers: one member, one not.
  const [member, outsider] = [randomUUID(), randomUUID()];
  sql(`
    INSERT INTO customers (id, phone, phone_verified_at) VALUES ('${member}', '${phoneOf(member)}', now()), ('${outsider}', '${phoneOf(outsider)}', now());
    INSERT INTO business_customer_memberships (customer_id, business_id, status) VALUES ('${member}', '${businessId}', 'active');
    INSERT INTO community_point_rules (source_type, version, status, points, activated_at) VALUES ('survey_completion', ${900 + Math.floor(Math.random() * 90000)}, 'active', 7, now());
  `);

  await test.step('eligible customer answers; duplicate and ineligible attempts are refused', async () => {
    const detail = await (await customerApi(member, `/campaigns/${campaignId}`)).json() as { data: { version: { questions: Array<{ id: string; type: string; options: string[] | null }> } } };
    const answers = detail.data.version.questions.map((q) => ({ questionId: q.id, value: q.type === 'rating' ? 4 : q.type === 'boolean' ? true : q.type === 'single_choice' ? (q.options?.[0] ?? '') : 'Synthetic note' }));
    const start = await customerApi(member, `/campaigns/${campaignId}/start`, { method: 'POST', body: { idempotencyKey: `w4-start-${member}`, consentAccepted: true, consentVersion: 'v1' } });
    expect([200, 201]).toContain(start.status);
    const submit = await customerApi(member, `/campaigns/${campaignId}/submit`, { method: 'POST', body: { idempotencyKey: `w4-start-${member}`, answers } });
    expect(submit.status, await submit.clone().text()).toBe(200);
    // Same person again: the once-per-campaign policy refuses a fresh participation.
    const again = await customerApi(member, `/campaigns/${campaignId}/start`, { method: 'POST', body: { idempotencyKey: `w4-second-${member}`, consentAccepted: true, consentVersion: 'v1' } });
    expect(again.status).toBeGreaterThanOrEqual(400);
    // Not a member of the business: refused with the eligibility error, nothing recorded.
    const denied = await customerApi(outsider, `/campaigns/${campaignId}/start`, { method: 'POST', body: { idempotencyKey: `w4-out-${outsider}`, consentAccepted: true, consentVersion: 'v1' } });
    expect(denied.status).toBe(403);
    expect(sql(`SELECT count(*) FROM survey_participations WHERE campaign_id = '${campaignId}' AND participant_customer_id = '${outsider}'`)).toBe('0');
    expect(sql(`SELECT count(*) FROM survey_participations WHERE campaign_id = '${campaignId}' AND status = 'completed'`)).toBe('1');
  });

  await test.step('no platform-issued Community Point: the completion is recorded, nothing is awarded or queued (issuance closed, HFR-11-R03)', async () => {
    // The platform-issued Community Point model is withdrawn: with COMMUNITY_POINT_ISSUANCE_ENABLED absent, a valid completion creates no award decision and no
    // ledger row, while the answers themselves stay recorded (asserted by the steps above and below).
    const decisions = sql(`SELECT count(*) FROM community_point_award_decisions WHERE customer_id = '${member}' AND source_type = 'survey_completion'`);
    expect(decisions).toBe('0');
    const ledger = sql(`SELECT count(*) FROM community_point_transactions WHERE customer_id = '${member}'`);
    expect(ledger).toBe('0');
  });

  await test.step('Responses: anonymous, no customer identity', async () => {
    await page.goto(`/dashboard/surveys/responses?campaign=${campaignId}`);
    await expect(page.getByTestId('responses-list')).toBeVisible();
    const text = await page.getByTestId('responses-list').innerText();
    expect(text).not.toContain(phoneOf(member));
    expect(text).toContain('Synthetic note');
    expect(await noOverflow(page)).toBe(true);
  });

  await test.step('Analytics: real numbers from the one completion', async () => {
    await page.goto(`/dashboard/surveys/analytics?campaign=${campaignId}`);
    await expect(page.getByTestId('analytics-completed')).toContainText('1');
    await expect(page.getByTestId('analytics-satisfaction')).toContainText('75%');
    expect(await noOverflow(page)).toBe(true);
  });

  await test.step('Overview now reflects the response', async () => {
    await page.goto('/dashboard/surveys');
    await expect(page.getByTestId('stat-responses')).toContainText('1');
  });

  await test.step('unauthorized: a signed-out visitor cannot read the insights routes', async () => {
    const res = await fetch(`${API}/surveys/overview`, { headers: { 'X-Business-Id': businessId } });
    expect([401, 403]).toContain(res.status);
  });

  await test.step('close the campaign: it leaves the open state and customers are refused', async () => {
    await page.goto('/dashboard/surveys/my');
    page.once('dialog', (d) => void d.accept());
    await page.getByTestId('campaigns-list').getByRole('button', { name: new RegExp(`^${sv.lifecycle.close}`) }).click();
    await expect.poll(() => sql(`SELECT status FROM survey_campaigns WHERE id = '${campaignId}'`)).toBe('closed');
    const late = await customerApi(outsider, `/campaigns/${campaignId}/start`, { method: 'POST', body: { idempotencyKey: `w4-late-${outsider}`, consentAccepted: true, consentVersion: 'v1' } });
    expect(late.status).toBeGreaterThanOrEqual(400);
  });

  await test.step('desktop viewport and Arabic RTL render the sections', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dashboard/surveys/analytics');
    expect(await noOverflow(page)).toBe(true);
    // The business console follows the business's own language setting.
    sql(`UPDATE businesses SET default_locale = 'ar' WHERE id = '${businessId}'`);
    await context.addCookies([{ name: 'ff_locale', value: 'ar', url: origin }]);
    await page.goto('/dashboard/surveys');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { level: 1, name: dashboardAr.surveys.title })).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
  });
});
