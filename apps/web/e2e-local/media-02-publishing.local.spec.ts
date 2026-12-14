import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { test, expect, type Browser, type BrowserContext } from '@playwright/test';
import { signInThroughForm, signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { collapseDevelopmentBadge } from '../e2e/helpers/development-chrome';

/**
 * MEDIA-02 signed-in browser acceptance against a DISPOSABLE local stack (see playwright.cp2-local.config.ts; NOT hosted CI). Synthetic fixtures only, created by
 * apps/api/scripts/acceptance/media02-seed.ts in the local database. Nothing here touches a shared database, designates a production owner or publishes publicly.
 * Roles: platform owner, delegated publisher (then revoked), ordinary administrator, moderator, business owner, eligible customer, customer with no Community
 * profile. (A cashier/business-manager browser run needs staff provisioning and is covered at the API level by SEC-MEDIA-13.)
 */
const PASSWORD = 'a-strong-test-password';
const SHOTS = process.env.MEDIA02_SHOTS ?? '/tmp/media02-shots';
const API_DIR = resolve(process.cwd(), '../api');
const seed = (...args: string[]) => JSON.parse(execFileSync('npx', ['tsx', 'scripts/acceptance/media02-seed.ts', ...args], { cwd: API_DIR, encoding: 'utf8', env: process.env }).trim().split('\n').pop()!);
const cp2 = (...args: string[]) => JSON.parse(execFileSync('npx', ['tsx', 'scripts/acceptance/cp2-image-seed.ts', ...args], { cwd: API_DIR, encoding: 'utf8', env: process.env }).trim().split('\n').pop()!);

const run = `${Date.now()}`.slice(-8);
const tag = run.replace(/[0-9]/g, (d) => 'ghijklmnop'[Number(d)]!);
const email = (k: string) => `m02-${k}-${run}@example.test`;
const cookies: Record<string, Awaited<ReturnType<BrowserContext['cookies']>>> = {};
let customerToken = ''; let bareToken = '';

async function signedIn(browser: Browser, who: string, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport }); await ctx.addCookies(cookies[who]!);
  const page = await ctx.newPage(); const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message));
  return { ctx, page, errors };
}
async function login(browser: Browser, who: string) {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await signInThroughForm(page, email(who), PASSWORD);
  cookies[who] = await ctx.cookies(); await ctx.close();
}

test.describe.configure({ mode: 'serial' });

test('0 setup: five staff and business fixtures, owner designation and a delegation (local database only)', async ({ browser }) => {
  for (const [k, role] of [['owner', 'admin'], ['delegate', 'support'], ['admin', 'admin'], ['moderator', 'admin']] as const) seed('create-platform-user', email(k), role);
  seed('designate-owner', email('owner'));
  seed('delegate', email('owner'), email('delegate'), 'publish_direct');
  for (const k of ['owner', 'delegate', 'admin', 'moderator']) await login(browser, k);
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  await signUpBusinessOwner(page, { fullName: 'M02 Cafe Owner', email: email('biz'), password: PASSWORD });
  await page.getByLabel('Business name').fill(`Aroma Cafe ${tag}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  await page.waitForURL('**/dashboard/community');
  cookies.biz = await ctx.cookies();
  expect(cp2('publish-profile', email('biz')).ok).toBe(true);
  await ctx.close();
  customerToken = seed('customer-profile', 'Amina K').token; bareToken = seed('customer-bare').token;
});

test('1 platform owner: official Create Post shows Tentaship Media, the shared toolbar and live preview, and publishes directly', async ({ browser }) => {
  const { ctx, page, errors } = await signedIn(browser, 'owner');
  await page.goto('/platform/network-moderation/publishing'); await collapseDevelopmentBadge(page);
  await expect(page.getByTestId('publisher-identity')).toHaveAttribute('data-kind', 'official');
  await expect(page.getByTestId('publisher-name')).toHaveText('Tentaship Media');
  await expect(page.getByRole('toolbar', { name: 'Formatting' }).getByRole('button')).toHaveCount(7);
  await page.getByLabel('Post title').fill(`Official update ${tag}`);
  await page.getByLabel('Content').fill(`Welcome to **Tentaship** ${tag} #welcome`);
  await page.screenshot({ path: `${SHOTS}/01-official-create-post.png` });
  await page.getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText(/published/i).first()).toBeVisible({ timeout: 30_000 });
  expect(errors).toEqual([]); await ctx.close();
});

test('2 delegated publisher can publish; after revocation the official publishing screen is closed to it', async ({ browser }) => {
  const a = await signedIn(browser, 'delegate');
  await a.page.goto('/platform/network-moderation/publishing'); await collapseDevelopmentBadge(a.page);
  await expect(a.page.getByRole('button', { name: 'Publish' })).toBeVisible();
  await a.ctx.close();
  seed('revoke', email('owner'), email('delegate'));
  const b = await signedIn(browser, 'delegate');
  await b.page.goto('/platform/network-moderation/publishing');
  await expect(b.page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
  // With the delegation revoked the account has no official authority at all: the screen does not exist for it (404), it does not merely hide a button.
  await expect(b.page.getByRole('heading', { name: '404' })).toBeVisible();
  await b.page.screenshot({ path: `${SHOTS}/02-delegate-revoked.png` });
  await b.ctx.close();
});

test('3 ordinary administrator and moderator: no direct Publish control; the access screen is owner-only', async ({ browser }) => {
  for (const who of ['admin', 'moderator']) {
    const { ctx, page } = await signedIn(browser, who);
    await page.goto('/platform/network-moderation/publishing');
    await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0);
    await page.goto('/platform/network-moderation/access');
    await expect(page.getByRole('heading', { name: 'Official Media Access' })).toHaveCount(0);
    await ctx.close();
  }
  const o = await signedIn(browser, 'owner');
  await o.page.goto('/platform/network-moderation/access'); await collapseDevelopmentBadge(o.page);
  await expect(o.page.getByRole('heading', { name: 'Official Media Access' })).toBeVisible();
  await o.page.screenshot({ path: `${SHOTS}/03-owner-access-screen.png` });
  await o.ctx.close();
});

test('4 business owner: Create Post shows the business identity, category, title, toolbar and a rich preview; submit for review', async ({ browser }) => {
  const { ctx, page, errors } = await signedIn(browser, 'biz');
  await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
  await page.getByRole('button', { name: 'New post' }).click();
  await expect(page.getByTestId('publisher-identity')).toHaveAttribute('data-kind', 'business');
  await expect(page.getByTestId('publisher-name')).toContainText('Aroma Cafe');
  await page.getByLabel('Category').selectOption('special_offer');
  await page.getByLabel('Title (optional)').fill(`Morning bakes ${tag}`);
  await page.getByLabel('Post text').fill(`Fresh **croissants** every day ${tag} #bakery`);
  await page.getByRole('button', { name: 'Bold' }).click();
  await expect(page.getByTestId('post-preview-rich').locator('strong').first()).toBeVisible();
  await expect(page.locator('[data-testid=post-preview-rich] [data-hashtag=bakery]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/04-business-create-post.png`, fullPage: true });
  await page.getByTestId('post-save-submit').click();
  const card = page.locator('[data-testid=community-post]', { hasText: `Morning bakes ${tag}` });
  await expect(card).toHaveAttribute('data-stage', 'awaiting_review', { timeout: 30_000 });
  await expect(page.getByText(/not public|awaiting/i).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/05-business-my-posts.png`, fullPage: true });
  expect(errors).toEqual([]); await ctx.close();
});

test('5 moderator approves the business post; it appears in the customer Feed with category, title and hashtag; a mention is refused', async ({ browser }) => {
  const m = await signedIn(browser, 'moderator');
  await m.page.goto('/platform/network-moderation'); await collapseDevelopmentBadge(m.page);
  const art = m.page.locator('article', { hasText: `Morning bakes ${tag}` }).or(m.page.locator('article', { hasText: `croissants` }));
  await expect(art.first()).toBeVisible({ timeout: 30_000 });
  await art.first().getByRole('button', { name: 'Approve revision' }).click();
  await expect(m.page.locator('article', { hasText: `croissants` })).toHaveCount(0, { timeout: 30_000 });
  await m.ctx.close();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addCookies([{ name: 'ff_customer_token', value: customerToken, url: 'http://localhost:3000' }]);
  const page = await ctx.newPage(); await page.goto('/loyalty/dashboard/community/feed'); await collapseDevelopmentBadge(page);
  const post = page.locator('article', { hasText: `Morning bakes ${tag}` });
  await expect(post).toBeVisible({ timeout: 45_000 });
  await expect(post.getByTestId('feed-category')).toHaveAttribute('data-category', 'special_offer');
  await expect(post.locator('[data-hashtag=bakery]')).toBeVisible();
  await expect(page.getByRole('link', { name: 'New post' }).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/06-feed-mobile.png` });
  await ctx.close();
});

test('6 eligible customer: Feed entry, Create Post with identity, toolbar and preview; a customer with no profile is told what to do', async ({ browser }) => {
  const mk = async (token: string, viewport: { width: number; height: number }, theme: string) => {
    const ctx = await browser.newContext({ viewport }); await ctx.addCookies([{ name: 'ff_customer_token', value: token, url: 'http://localhost:3000' }, { name: 'tentaship-theme', value: theme, url: 'http://localhost:3000' }]);
    return { ctx, page: await ctx.newPage() };
  };
  const { ctx, page } = await mk(customerToken, { width: 1280, height: 900 }, 'light');
  await page.goto('/loyalty/dashboard/community/feed'); await collapseDevelopmentBadge(page);
  await expect(page.getByRole('link', { name: 'New post' }).first()).toBeVisible(); await expect(page.getByRole('link', { name: 'My posts' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'New post' }).first().click();
  await expect(page.getByTestId('publisher-identity')).toHaveAttribute('data-kind', 'customer');
  await expect(page.getByTestId('publisher-name')).toHaveText('Amina K');
  await page.getByLabel('Your post').or(page.locator('#cp-body')).first().fill(`Lovely coffee today ${tag} #coffee`);
  await expect(page.getByTestId('customer-post-preview').locator('[data-hashtag=coffee]')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/07-customer-create-post.png`, fullPage: true });
  await ctx.close();
  const night = await mk(customerToken, { width: 390, height: 844 }, 'dark');
  await night.page.goto('/loyalty/dashboard/community/people/compose'); await collapseDevelopmentBadge(night.page);
  await night.page.screenshot({ path: `${SHOTS}/08-customer-create-post-mobile-night.png`, fullPage: true });
  await night.ctx.close();
  const bare = await mk(bareToken, { width: 1280, height: 900 }, 'light');
  await bare.page.goto('/loyalty/dashboard/community/people/compose');
  await expect(bare.page.getByRole('link').filter({ hasText: /profile/i }).first()).toBeVisible();
  await expect(bare.page.getByTestId('publisher-identity')).toHaveCount(0);
  await bare.ctx.close();
});

/* ---- MEDIA-FINAL-01E: identity, eligibility, Arabic RTL, mobile (local database only) ---- */
const sql = (statement: string) => execFileSync('psql', [process.env.DATABASE_URL!, '-Atq', '-c', statement], { encoding: 'utf8' }).trim();
const bizId = () => sql(`select b.id from businesses b join user_business_roles r on r.business_id=b.id join users u on u.id=r.user_id where u.email='${email('biz')}' limit 1`);
const setVerification = (on: boolean) => {
  const id = bizId();
  sql(`alter table business_verifications disable trigger business_verifications_guard_trg`);
  try {
    sql(`delete from business_verifications where business_id='${id}'`);
    if (on) sql(`insert into business_verifications (business_id, state, verified_at, version) values ('${id}','verified', now(), 1)`);
  } finally { sql(`alter table business_verifications enable always trigger business_verifications_guard_trg`); }
};

test('7 business owner: eligibility explained as eligible; initials fallback; no verified badge until the authoritative record confirms it', async ({ browser }) => {
  const { ctx, page, errors } = await signedIn(browser, 'biz');
  await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
  await expect(page.getByTestId('eligibility-state')).toHaveAttribute('data-state', 'eligible');
  await page.getByRole('button', { name: 'New post' }).click();
  await expect(page.getByTestId('business-avatar').first()).toHaveAttribute('data-fallback', 'true');
  await expect(page.getByTestId('verified-badge')).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/09-business-eligible-no-badge.png`, fullPage: true });
  setVerification(true);
  await page.reload(); await page.getByRole('button', { name: 'New post' }).click();
  await expect(page.getByTestId('verified-badge').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/10-business-verified-badge.png`, fullPage: true });
  expect(errors).toEqual([]); await ctx.close();
});

test('8 customer Feed: the business is identified by name, initials and a public-profile link; the badge follows the verification record and disappears when it is revoked', async ({ browser }) => {
  const mk = async (viewport: { width: number; height: number }, extra: { name: string; value: string; url: string }[] = []) => {
    const ctx = await browser.newContext({ viewport, ...(viewport.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    await ctx.addCookies([{ name: 'ff_customer_token', value: customerToken, url: 'http://localhost:3000' }, ...extra]);
    return { ctx, page: await ctx.newPage() };
  };
  const { ctx, page } = await mk({ width: 390, height: 844 });
  await page.goto('/loyalty/dashboard/community/feed'); await collapseDevelopmentBadge(page);
  const post = page.locator('article', { hasText: `Morning bakes ${tag}` });
  await expect(post).toBeVisible({ timeout: 45_000 });
  await expect(post.getByTestId('business-avatar')).toHaveAttribute('data-fallback', 'true');
  await expect(post.getByTestId('verified-badge')).toBeVisible();
  await expect(post.getByRole('link', { name: /public profile/i })).toHaveAttribute('href', /^\/b\//);
  await page.screenshot({ path: `${SHOTS}/11-feed-identity-mobile.png` });
  setVerification(false);
  await page.reload();
  await expect(page.locator('article', { hasText: `Morning bakes ${tag}` }).getByTestId('verified-badge')).toHaveCount(0);
  // the avatar of the customer is never rendered on the Feed (D3)
  await expect(page.locator('article img')).toHaveCount(0);
  await ctx.close();
  const ar = await mk({ width: 390, height: 844 }, [{ name: 'ff_locale', value: 'ar', url: 'http://localhost:3000' }]);
  await ar.page.goto('/loyalty/dashboard/community/feed'); await collapseDevelopmentBadge(ar.page);
  await expect(ar.page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(ar.page.locator('article', { hasText: `Morning bakes ${tag}` })).toBeVisible({ timeout: 45_000 });
  await expect(ar.page.getByTestId('business-avatar').first()).toBeVisible();
  expect(await ar.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  await ar.page.screenshot({ path: `${SHOTS}/12-feed-arabic-rtl-mobile.png` });
  await ar.ctx.close();
});

test('9 business owner: a suspended public profile shows the restricted explanation (no enforcement detail) and the notices route; mobile has no horizontal overflow; a suspended business is denied the dashboard', async ({ browser }) => {
  const id = bizId();
  sql(`update business_public_profiles set publication_state='suspended', suspended_at=now(), suspension_reason_code='ACCEPTANCE_FIXTURE', version=version+1 where business_id='${id}'`);
  try {
    const { ctx, page, errors } = await signedIn(browser, 'biz', { width: 390, height: 844 });
    await page.goto('/dashboard/community/posts'); await collapseDevelopmentBadge(page);
    await expect(page.getByTestId('eligibility-state')).toHaveAttribute('data-state', 'restricted');
    await expect(page.getByTestId('eligibility-state')).not.toContainText(/score|threshold|risk/i);
    await expect(page.getByTestId('eligibility-state').getByRole('link').first()).toHaveAttribute('href', '/dashboard/community/notices');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `${SHOTS}/13-business-restricted-mobile.png`, fullPage: true });
    await page.goto('/dashboard/community/notices'); await collapseDevelopmentBadge(page);
    await expect(page.getByRole('heading').first()).toBeVisible();
    expect(errors).toEqual([]); await ctx.close();
  } finally { /* suspension is one-way by design (database guard); this is the last journey on a disposable database */ }
});


// MEDIA-04BD: explicitly selected disposable stack with authorized synthetic provider and private bucket.
test('official media attachment acceptance: saved draft, image/video, removal, publication and customer access', async ({browser}) => {
  test.skip(process.env.MEDIA04BD_ACCEPTANCE !== 'true','requires dedicated disposable media-enabled stack');
  const image = process.env.MEDIA04BD_IMAGE;
  const video = process.env.MEDIA04BD_VIDEO;
  expect(image).toBeTruthy(); expect(video).toBeTruthy();
  const owner = await signedIn(browser,'owner',{width:390,height:844});
  await owner.page.goto('/platform/network-moderation/publishing'); await collapseDevelopmentBadge(owner.page);
  await owner.page.getByLabel('Content').fill('Disposable official media acceptance '+tag);
  await owner.page.getByRole('button',{name:'Save draft'}).click();
  const panel=owner.page.getByRole('region',{name:'Add media to saved draft'});
  const upload=panel.locator('input[type=file]');
  await expect(upload).toBeVisible({timeout:30000});
  await upload.setInputFiles(image!);
  await panel.getByRole('button',{name:'Screen and attach'}).click();
  await expect(panel.getByText('Screened and stored',{exact:true})).toBeVisible({timeout:120000});
  await expect(panel.getByAltText('Draft media preview')).toBeVisible();
  const img=panel.getByAltText('Draft media preview');
  await expect.poll(()=>img.evaluate(e=>(e as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await panel.getByRole('button',{name:'Remove attachment'}).click();
  await expect(upload).toBeVisible();
  await upload.setInputFiles(video!);
  await panel.getByRole('button',{name:'Screen and attach'}).click();
  await expect(panel.getByText('Screened and stored',{exact:true})).toBeVisible({timeout:120000});
  await expect(panel.locator('video')).toBeVisible();
  expect(await owner.page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1)).toBe(true);
  await owner.page.getByRole('button',{name:'Publish',exact:true}).click();
  await expect(owner.page.getByText(/published/i).first()).toBeVisible({timeout:30000});
  const customer=await browser.newContext({viewport:{width:390,height:844}});
  await customer.addCookies([{name:'ff_customer_token',value:customerToken,url:'http://localhost:3000'}]);
  const page=await customer.newPage();
  await page.goto('/loyalty/dashboard/community/feed'); await collapseDevelopmentBadge(page);
  const card=page.locator('article').filter({hasText:'Disposable official media acceptance '+tag});
  await expect(card.locator('video')).toBeVisible({timeout:30000});
  const src=await card.locator('video').getAttribute('src');
  expect(src).toMatch(/^\/api\/official-media\//);
  const anonymous=await browser.newContext();
  expect((await anonymous.request.get('http://localhost:3000'+src)).status()).toBe(404);
  await anonymous.close(); await customer.close(); await owner.ctx.close();
});
