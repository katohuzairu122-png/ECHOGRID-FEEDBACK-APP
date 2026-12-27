import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

/**
 * COMMUNITY-SCREEN-WEB-04: the full Community moderation journey in real browsers against a LIVE local API and a DISPOSABLE PostgreSQL database.
 * Opt-in: it never runs in the default suite. Seed first with apps/api/scripts/community-moderation-live-seed.ts, then:
 *   E2E_COMMUNITY_LIVE=1 E2E_COMMUNITY_SEED=<seed.json> DATABASE_URL=<disposable e2e* database on localhost> playwright test e2e/acceptance/community-moderation-live.spec.ts
 * Direct publication stays OFF: the post goes live only through the human review (a business post needs one platform approval). Synthetic data only.
 */
const enabled = process.env.E2E_COMMUNITY_LIVE === '1';
test.skip(!enabled, 'Live Community moderation acceptance is opt-in (E2E_COMMUNITY_LIVE=1 with a seeded disposable stack).');

const API = process.env.E2E_API_URL ?? 'http://localhost:8787/api/v1';
const WEB = process.env.E2E_BASE_URL ?? 'http://localhost:3000';
const seed = enabled ? JSON.parse(readFileSync(process.env.E2E_COMMUNITY_SEED!, 'utf8')) : ({} as never);

function sql(text: string): string {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://unset/unset');
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || !url.pathname.startsWith('/e2e')) throw new Error('Needs the disposable local database.');
  return execFileSync('psql', [process.env.DATABASE_URL!, '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-c', text], { encoding: 'utf8' }).trim();
}

async function signIn(browser: Browser, email: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: WEB });
  const page = await context.newPage();
  for (let attempt = 1; ; attempt += 1) {
    await page.goto('/login?role=business');
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Password', { exact: true }).fill(seed.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    try { await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 8000 }); break; } catch (e) { if (attempt >= 5) throw e; await page.waitForTimeout(15000); }
  }
  return { context, page };
}
async function customerPage(browser: Browser, token: string) {
  const context = await browser.newContext({ baseURL: WEB });
  await context.addCookies([{ name: 'ff_customer_token', value: token, url: WEB }]);
  return { context, page: await context.newPage() };
}
const collapseBadge = async (page: Page) => { await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }).catch(() => {}); };

const BODY = `Fresh pastries every morning at our counter ${seed.run ?? ''}.`;
let handle = '';

test.describe.configure({ mode: 'serial' });

test('1. the business owner writes a post and submits it for review (direct publication stays off)', async ({ browser }) => {
  const { context, page } = await signIn(browser, seed.bizA.owner.email);
  await page.goto('/dashboard/community/posts');
  await collapseBadge(page);
  await page.getByRole('button', { name: 'New post' }).first().click();
  await page.getByLabel('Post text').fill(BODY);
  await page.getByTestId('post-next').click(); // GUIDED-UX-01F: write, preview, then submit
  await page.getByTestId('post-next').click();
  await page.getByRole('button', { name: 'Save and submit for review' }).click();
  await expect(page.getByText('Awaiting review').first()).toBeVisible({ timeout: 15000 });
  handle = sql(`select p.handle from network_posts p where p.business_id='${seed.bizA.businessId}' order by created_at desc limit 1`);
  expect(handle).toMatch(/^[A-Za-z0-9_-]{22}$/);
  expect(sql(`select r.status from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle='${handle}'`)).toBe('submitted');
  // Direct publication is off: no automatic "publish" decision may exist for this revision.
  expect(sql(`select count(*) from community_publication_decisions d join network_post_revisions r on r.id=d.revision_id join network_posts p on p.id=r.post_id where p.handle='${handle}' and d.outcome='publish'`)).toBe('0');
  await context.close();
});

test('2. a platform administrator approves it (a business post needs one approval); a repeat approval is refused', async ({ browser, request }) => {
  const { context, page } = await signIn(browser, seed.admins.approver1.email);
  await page.goto('/platform/network-moderation');
  await collapseBadge(page);
  const card = page.locator('article', { hasText: handle });
  await expect(card.getByText(/0 of 1 approvals/)).toBeVisible({ timeout: 15000 });
  await card.getByRole('button', { name: 'Approve revision' }).click();
  await expect.poll(() => sql(`select state from network_posts where handle='${handle}'`), { timeout: 15000 }).toBe('published');
  await context.close();
  const revisionId = sql(`select r.id from network_post_revisions r join network_posts p on p.id=r.post_id where p.handle='${handle}'`);
  expect(sql(`select count(*) from network_revision_approvals where revision_id='${revisionId}'`)).toBe('1');

  // Approving again (same or another administrator) is refused and changes nothing.
  for (const who of [seed.admins.approver1, seed.admins.approver2]) {
    const login = await request.post(`${API}/auth/login`, { data: { email: who.email, password: seed.password } });
    const token = (await login.json()).data.accessToken as string;
    const again = await request.post(`${API}/platform/network-moderation/revisions/${revisionId}/approve`, { headers: { Authorization: `Bearer ${token}` } });
    expect(again.status()).toBeGreaterThanOrEqual(400);
  }
  expect(sql(`select count(*) from network_revision_approvals where revision_id='${revisionId}'`)).toBe('1');
  // The business owner is not a platform administrator and cannot reach the moderation queue.
  const ownerLogin = await request.post(`${API}/auth/login`, { data: { email: seed.bizA.owner.email, password: seed.password } });
  const ownerToken = (await ownerLogin.json()).data.accessToken as string;
  const denied = await request.get(`${API}/platform/network-moderation/queue`, { headers: { Authorization: `Bearer ${ownerToken}` } });
  expect([401, 403]).toContain(denied.status());
});

test('3. a verified customer reports the post; an unverified customer and an anonymous caller are refused', async ({ browser, request }) => {
  const anon = await request.post(`${API}/network/reports/${handle}`, { data: { reason: 'scam' } });
  expect(anon.status()).toBe(401);
  const unverified = await request.post(`${API}/network/reports/${handle}`, { data: { reason: 'scam' }, headers: { Authorization: `Bearer ${seed.customers.unverified.token}` } });
  expect([401, 403]).toContain(unverified.status());
  expect(sql(`select count(*) from business_post_reports where reporter_customer_id='${seed.customers.unverified.id}'`)).toBe('0');

  const { context, page } = await customerPage(browser, seed.customers.reporter.token);
  await page.goto('/loyalty/dashboard/community/feed');
  await collapseBadge(page);
  await expect(page.getByText(BODY)).toBeVisible({ timeout: 15000 });
  await page.getByTestId('report-open').first().click();
  await page.getByLabel(/scam/i).check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByTestId('report-sent')).toBeVisible({ timeout: 15000 });
  expect(sql(`select count(*) from business_post_reports r join network_posts p on p.id=r.post_id where p.handle='${handle}' and r.reporter_customer_id='${seed.customers.reporter.id}' and r.status='open'`)).toBe('1');
  await context.close();
});

test('4. the moderator reviews the report and confirms the removal; a support-role user cannot', async ({ browser }) => {
  const support = await signIn(browser, seed.admins.support.email);
  await support.page.goto('/platform/network-moderation/reports');
  await expect(support.page.getByRole('button', { name: 'Confirm violation and remove' })).toHaveCount(0);
  await support.context.close();

  const { context, page } = await signIn(browser, seed.admins.moderator.email);
  await page.goto('/platform/network-moderation/reports');
  await collapseBadge(page);
  const row = page.getByTestId('report-group').filter({ hasText: `WB4 Cafe A ${seed.run}` });
  await expect(row).toBeVisible({ timeout: 15000 });
  // A form action resets the form when it finishes, so the confirmation is ticked only after the re-screen result has come back.
  await row.getByRole('button', { name: 'Re-screen with current policy' }).click();
  await expect(row.getByTestId('rescreen-result')).toBeVisible({ timeout: 15000 });
  await row.getByRole('checkbox', { name: /Confirm the action below/ }).check();
  await row.getByRole('button', { name: 'Confirm violation and remove' }).click();
  await expect(async () => {
    expect(sql(`select state from network_posts where handle='${handle}'`)).not.toBe('published');
  }).toPass({ timeout: 15000 });
  expect(sql(`select count(*) from community_enforcement_actions where business_id='${seed.bizA.businessId}'`)).not.toBe('0');
  expect(sql(`select count(*) from community_moderation_notices where business_id='${seed.bizA.businessId}' and kind='post_removal'`)).toBe('1');
  await context.close();
});

test('5. the business receives the notice; another business cannot see or appeal it; the owner files one appeal', async ({ browser, request }) => {
  const { context, page } = await signIn(browser, seed.bizA.owner.email);
  await page.goto('/dashboard/community/notices');
  await collapseBadge(page);
  const notice = page.getByTestId('community-notice').filter({ has: page.locator('[data-kind="post_removal"]') }).or(page.locator('[data-testid="community-notice"][data-kind="post_removal"]')).first();
  await expect(notice).toBeVisible({ timeout: 15000 });
  await expect(notice).not.toContainText(BODY); // a notice never repeats the post text
  const noticeId = sql(`select id from community_moderation_notices where business_id='${seed.bizA.businessId}' and kind='post_removal'`);

  // Tenant isolation: business B's owner (a real login) gets a generic 404 and sees no notices of A.
  const login = await request.post(`${API}/auth/login`, { data: { email: seed.bizB.owner.email, password: seed.password } });
  const tokenB = (await login.json()).data.accessToken as string;
  const asB = { Authorization: `Bearer ${tokenB}`, 'x-business-id': seed.bizB.businessId };
  const listB = await request.get(`${API}/network/business-posts/notices`, { headers: asB });
  expect(listB.status()).toBe(200);
  expect(JSON.stringify(await listB.json())).not.toContain(noticeId);
  const appealB = await request.post(`${API}/network/business-posts/notices/${noticeId}/appeal`, { headers: asB, data: { statement: 'not mine' } });
  expect(appealB.status()).toBe(404);
  // Header spoofing: B's token with A's business id is refused.
  const spoof = await request.get(`${API}/network/business-posts/notices`, { headers: { Authorization: `Bearer ${tokenB}`, 'x-business-id': seed.bizA.businessId } });
  expect([401, 403, 404]).toContain(spoof.status());
  expect(sql(`select count(*) from community_appeals`)).toBe('0');

  // The form requires a statement (the browser blocks an empty submit); the server also refuses a blank one.
  const loginA = await request.post(`${API}/auth/login`, { data: { email: seed.bizA.owner.email, password: seed.password } });
  const tokenA = (await loginA.json()).data.accessToken as string;
  const blank = await request.post(`${API}/network/business-posts/notices/${noticeId}/appeal`, { headers: { Authorization: `Bearer ${tokenA}`, 'x-business-id': seed.bizA.businessId }, data: { statement: '   ' } });
  expect(blank.status()).toBeGreaterThanOrEqual(400);
  expect(sql(`select count(*) from community_appeals`)).toBe('0');
  await notice.getByRole('button', { name: 'Appeal this decision' }).click();
  await expect(notice.getByLabel('Why do you disagree?')).toHaveAttribute('required', '');
  await notice.getByLabel('Why do you disagree?').fill('This was an ordinary pastry announcement and was not a scam.');
  await notice.getByRole('button', { name: 'Send appeal' }).click();
  await expect(notice.getByText('Appeal received. It is waiting for review.')).toBeVisible({ timeout: 15000 });
  expect(sql(`select count(*) from community_appeals where business_id='${seed.bizA.businessId}' and notice_id='${noticeId}'`)).toBe('1');

  // A second appeal for the same decision is a conflict.
  const dup = await request.post(`${API}/network/business-posts/notices/${noticeId}/appeal`, { headers: { Authorization: `Bearer ${tokenA}`, 'x-business-id': seed.bizA.businessId }, data: { statement: 'again' } });
  expect(dup.status()).toBe(409);
  await context.close();
});

test('6. the original moderator cannot decide the appeal; an independent administrator overturns it', async ({ browser }) => {
  const same = await signIn(browser, seed.admins.moderator.email);
  await same.page.goto('/platform/network-moderation/appeals');
  const sameRow = same.page.getByTestId('appeal-row').first();
  await expect(sameRow).toBeVisible({ timeout: 15000 });
  await sameRow.getByLabel('Overturn').check();
  await sameRow.getByLabel(/Reason for the decision/).fill('Attempt by the original reviewer.');
  await sameRow.getByRole('checkbox', { name: /Confirm this decision/ }).check();
  await sameRow.getByRole('button', { name: 'Record decision' }).click();
  await expect(sameRow.getByRole('alert')).toBeVisible({ timeout: 15000 });
  expect(sql(`select count(*) from community_appeal_decisions`)).toBe('0');
  await same.context.close();

  const { context, page } = await signIn(browser, seed.admins.appealReviewer.email);
  await page.goto('/platform/network-moderation/appeals');
  await collapseBadge(page);
  const row = page.getByTestId('appeal-row').first();
  await row.getByLabel('Overturn').check();
  await row.getByLabel(/Reason for the decision/).fill('On review the announcement is ordinary and not a scam.');
  await row.getByRole('checkbox', { name: /Confirm this decision/ }).check();
  await row.getByRole('button', { name: 'Record decision' }).click();
  // A decided appeal leaves the open queue.
  await expect(page.getByTestId('appeal-row')).toHaveCount(0, { timeout: 15000 });
  await context.close();
});

test('7. persistence, audit and the business-side outcome', async ({ browser }) => {
  expect(sql(`select outcome from community_appeal_decisions`)).toBe('overturned');
  expect(sql(`select reviewer_id = '${seed.admins.appealReviewer.id}' from community_appeal_decisions`)).toBe('t');
  expect(sql(`select count(*) from community_enforcement_actions where business_id='${seed.bizA.businessId}' and voids_action_id is not null`)).not.toBe('0');
  expect(sql(`select state from network_posts where handle='${handle}'`)).toBe('published');
  expect(sql(`select count(*) from community_moderation_notices where business_id='${seed.bizA.businessId}' and kind='appeal_outcome'`)).toBe('1');
  // Audit: every state-changing step left a row, and the report confirmation (addressed by handle) is no longer lost (WEB-04 defect fix).
  for (const action of ['network.business_post_submitted', 'network.post_published', 'network.report_confirmed', 'network.business_appeal_filed', 'network.appeal_decided']) {
    expect(sql(`select count(*) from audit_log where action='${action}'`), action).toBe('1');
  }
  expect(sql(`select metadata->>'handle' from audit_log where action='network.report_confirmed'`)).toBe(handle);
  expect(sql(`select actor_user_id = '${seed.admins.appealReviewer.id}' from audit_log where action='network.appeal_decided'`)).toBe('t');
  const { context, page } = await signIn(browser, seed.bizA.owner.email);
  await page.goto('/dashboard/community/notices');
  await expect(page.getByText('Appeal decided: the decision was reversed.').first()).toBeVisible({ timeout: 15000 });
  await context.close();
});
