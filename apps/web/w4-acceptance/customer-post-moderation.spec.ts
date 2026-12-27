import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { settleApiBudget } from './api-budget';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import authEn from '../messages/en/auth.json';

/**
 * HFR-11-R05: staff moderation of customer Community posts in a REAL browser against the real Web server, the real API worker and a disposable
 * PostgreSQL (the W4 local stack). Synthetic accounts only. Proves: unauthorized access is rejected, a platform administrator reviews pending posts
 * (approve, reject with a recorded reason), moderates published content, investigates reports (dismiss, remove), reaches appeals and the audit
 * history, and that the list is paginated and filtered. Server-side rules are covered by the API suites; direct publication stays off.
 */
const origin = 'http://localhost:3000';
const API = 'http://127.0.0.1:8787/api/v1';
const password = 'a-strong-test-password';
const THEME_COOKIE = 'tentaship-theme';
const screen = '/platform/network-moderation/customer-posts';
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], {
  encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' },
}).trim();
const handle = () => randomUUID().replace(/-/g, '').slice(0, 22);
const phone = (id: string) => `+1555${parseInt(id.slice(0, 5), 16).toString().padStart(7, '0')}`;

test.describe.configure({ mode: 'serial' });
test.setTimeout(240_000);
test.beforeEach(settleApiBudget);

async function register(page: Page, context: BrowserContext, label: string, platformRole: 'admin' | 'support' | null): Promise<string> {
  const email = `w4-mod-${label}-${randomUUID().slice(0, 8)}@example.test`;
  await context.clearCookies();
  await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
  await page.goto('/signup?role=business');
  await page.getByLabel(authEn.signup.fullNameLabel, { exact: true }).fill(`Synthetic ${label}`);
  await page.getByLabel(authEn.signup.emailLabel, { exact: true }).fill(email);
  await page.getByTestId('signup-next').click();
  await page.getByLabel(authEn.signup.passwordLabel, { exact: true }).fill(password);
  await page.locator('#acceptTerms').check();
  await page.getByRole('button', { name: authEn.signup.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT status FROM users WHERE email = '${email}'`)).toBe('invited');
  sql(`UPDATE users SET status = 'active', email_verified_at = now()${platformRole ? `, platform_role = '${platformRole}'` : ''} WHERE email = '${email}'`);
  return email;
}
async function signIn(page: Page, email: string) {
  await page.goto('/login?role=business');
  await page.getByLabel(authEn.login.emailLabel, { exact: true }).fill(email);
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill(password);
  await page.getByRole('button', { name: authEn.login.submit, exact: true }).click();
  await expect(page).not.toHaveURL(/\/login/);
}
function customer(): string {
  const id = randomUUID();
  sql(`INSERT INTO customers (id, phone, phone_verified_at, preferred_locale) VALUES ('${id}', '${phone(id)}', now(), 'en')`);
  return id;
}
function pendingPost(author: string, body: string, locale = 'fr'): { handle: string; revision: string } {
  const h = handle();
  sql(`INSERT INTO community_customer_posts (handle, author_customer_id, kind, state) VALUES ('${h}', '${author}', 'status', 'pending');
       INSERT INTO community_customer_post_revisions (post_id, revision_no, body, content_locale, status) SELECT id, 1, '${body}', '${locale}', 'pending' FROM community_customer_posts WHERE handle = '${h}';`);
  const revision = sql(`SELECT r.id FROM community_customer_post_revisions r JOIN community_customer_posts p ON p.id = r.post_id WHERE p.handle = '${h}'`);
  return { handle: h, revision };
}
function publishedPost(author: string, body: string, locale = 'fr'): string {
  const { handle: h } = pendingPost(author, body, locale);
  sql(`UPDATE community_customer_post_revisions r SET status = 'approved', decided_by = (SELECT id FROM users WHERE email = '${adminEmail}'), decided_at = now() FROM community_customer_posts p WHERE p.handle = '${h}' AND r.post_id = p.id;
       UPDATE community_customer_posts cp SET state = 'published', live_revision_id = r.id, published_at = now() FROM community_customer_post_revisions r WHERE cp.handle = '${h}' AND r.post_id = cp.id;`);
  return h;
}
const postState = (h: string) => sql(`SELECT state FROM community_customer_posts WHERE handle = '${h}'`);
const revisionState = (id: string) => sql(`SELECT status FROM community_customer_post_revisions WHERE id = '${id}'`);
const card = (page: Page, text: string) => page.getByTestId(/^(pending-post|published-post|report)$/).filter({ hasText: text });
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

let adminEmail = ''; let supportEmail = ''; let businessEmail = '';
const run = randomUUID().slice(0, 6);
const author = { id: '' };

test('unauthorized access is rejected: anonymous, a plain business user and a support-role user', async ({ page, context }) => {
  // Hygiene for a re-run on the same disposable database: leftover pending posts from an earlier run are withdrawn so the queue counts below are exact.
  sql(`UPDATE community_customer_posts SET state = 'withdrawn' WHERE state = 'pending'`);
  author.id = customer();
  await context.clearCookies();
  await page.goto(screen);
  await expect(page).toHaveURL(/\/login/);
  expect((await fetch(`${API}/platform/community-posts/queue`)).status).toBe(401);

  businessEmail = await register(page, context, 'biz', null);
  await signIn(page, businessEmail);
  await page.goto(screen);
  await expect(page.getByRole('heading', { name: 'Platform admin access required' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Customer posts' })).toHaveCount(0);
  await expect(page.getByTestId('pending-post')).toHaveCount(0);

  supportEmail = await register(page, context, 'support', 'support');
  await signIn(page, supportEmail);
  await page.goto(screen);
  await expect(page.getByRole('heading', { name: 'Customer posts' })).toHaveCount(0);
  await expect(page.getByTestId('pending-post')).toHaveCount(0);
  const queued = pendingPost(author.id, `Denied ${run}`);
  await page.goto(screen);
  await expect(page.getByRole('heading', { name: 'Customer posts' })).toHaveCount(0);
  expect(revisionState(queued.revision)).toBe('pending');
});

test('a platform administrator reviews pending posts: inspect, approve, and reject with a recorded reason', async ({ page, context }) => {
  adminEmail = await register(page, context, 'admin', 'admin');
  await signIn(page, adminEmail);
  const a = pendingPost(author.id, `Approve me ${run}`);
  const r = pendingPost(author.id, `Reject me ${run}`);
  await page.goto(`${screen}?tab=pending&locale=fr`);
  await expect(page.getByRole('heading', { name: 'Customer posts' })).toBeVisible();
  const approve = card(page, `Approve me ${run}`);
  await expect(approve).toBeVisible();
  await expect(approve).toContainText('Revision 1');
  await approve.getByRole('button', { name: 'Approve and publish' }).click();
  await expect(approve).toHaveCount(0); // the decided item leaves the list after the refresh
  expect(postState(a.handle)).toBe('published');
  expect(revisionState(a.revision)).toBe('approved');

  const reject = card(page, `Reject me ${run}`);
  await reject.getByRole('button', { name: 'Reject' }).click();
  await expect(reject.getByRole('alert')).toContainText('Choose an approved reason');
  expect(revisionState(r.revision)).toBe('pending');
  await reject.getByLabel('Reason').selectOption('spam_or_duplicate');
  await reject.getByRole('button', { name: 'Reject' }).click();
  await expect(reject).toHaveCount(0); // the decided item leaves the list after the refresh
  expect(revisionState(r.revision)).toBe('rejected');
  expect(sql(`SELECT count(*) FROM community_customer_post_revisions WHERE id = '${r.revision}' AND decided_by IS NOT NULL`)).toBe('1');
  expect(sql(`SELECT count(*) FROM audit_log WHERE entity_type = 'community_customer_post' AND action IN ('community_post.approved','community_post.rejected')`)).not.toBe('0');
});

test('published content is moderated and the lists are paginated and filtered', async ({ page, context }) => {
  await signIn(page, adminEmail);
  const live = publishedPost(author.id, `Live then removed ${run}`, 'es');
  await page.goto(`${screen}?tab=published&locale=es`);
  const row = card(page, `Live then removed ${run}`);
  await expect(row).toBeVisible();
  await row.getByRole('button', { name: 'Remove post' }).click();
  await expect(row.getByRole('alert')).toContainText('Confirm');
  expect(postState(live)).toBe('published');
  await row.getByLabel('Confirm this action').check();
  await row.getByRole('button', { name: 'Remove post' }).click();
  await expect(row).toHaveCount(0); // the decided item leaves the list after the refresh
  expect(postState(live)).toBe('removed');

  // Hygiene for a re-run on the same disposable database: earlier pending Arabic posts are withdrawn so the page counts below are exact.
  sql(`UPDATE community_customer_posts SET state = 'withdrawn' WHERE state = 'pending' AND id IN (SELECT post_id FROM community_customer_post_revisions WHERE content_locale = 'ar')`);
  for (let i = 0; i < 12; i += 1) pendingPost(customer(), `Paged ${run} ${String(i).padStart(2, '0')}`, 'ar');
  await page.goto(`${screen}?tab=pending&locale=ar`);
  await expect(page.getByTestId('pending-post')).toHaveCount(10);
  await page.getByRole('link', { name: 'Next page' }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.getByTestId('pending-post')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Next page' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Previous page' }).click();
  await expect(page.getByTestId('pending-post')).toHaveCount(10);
  await page.goto(`${screen}?tab=pending&locale=es`);
  await expect(page.getByTestId('pending-post').filter({ hasText: 'Paged' })).toHaveCount(0);
  void context;
});

test('reports are investigated: dismiss one, remove reported content for another; appeals and audit history are reachable', async ({ page }) => {
  await signIn(page, adminEmail);
  const reporter = customer();
  const h = publishedPost(author.id, `Reported thread ${run}`, 'fr');
  const postId = sql(`SELECT id FROM community_customer_posts WHERE handle = '${h}'`);
  const comments = [`dismiss-${run}`, `remove-${run}`].map((tag) => {
    const ch = handle();
    sql(`INSERT INTO community_customer_post_comments (handle, post_id, author_customer_id, body) VALUES ('${ch}', '${postId}', '${author.id}', 'Comment ${tag}');
         INSERT INTO community_content_reports (reporter_customer_id, comment_id, reason_code, note) SELECT '${reporter}', id, 'spam_or_duplicate', 'note ${tag}' FROM community_customer_post_comments WHERE handle = '${ch}';`);
    return { tag, handle: ch };
  });
  await page.goto(`${screen}?tab=reports&kind=comment`);
  const dismiss = card(page, `Comment dismiss-${run}`);
  await expect(dismiss).toBeVisible();
  await expect(dismiss).toContainText('Spam or duplicate');
  await expect(dismiss).toContainText(`note dismiss-${run}`);
  await expect(page.getByText('Reporters are never identified.')).toBeVisible();
  await dismiss.getByRole('button', { name: 'Dismiss report' }).click();
  await expect(dismiss).toHaveCount(0); // the decided item leaves the list after the refresh
  expect(sql(`SELECT status FROM community_content_reports WHERE note = 'note dismiss-${run}'`)).toBe('dismissed');

  const remove = card(page, `Comment remove-${run}`);
  await remove.getByRole('button', { name: 'Remove content' }).click();
  await expect(remove.getByRole('alert')).toContainText('Confirm');
  await remove.getByLabel('Confirm this action').check();
  await remove.getByRole('button', { name: 'Remove content' }).click();
  await expect(remove).toHaveCount(0); // the decided item leaves the list after the refresh
  expect(sql(`SELECT state FROM community_customer_post_comments WHERE handle = '${comments[1]!.handle}'`)).toBe('removed');
  expect(sql(`SELECT status FROM community_content_reports WHERE note = 'note remove-${run}'`)).toBe('actioned');

  const sections = page.getByRole('navigation', { name: 'Customer post moderation sections' });
  await sections.getByRole('link', { name: 'Appeals' }).click();
  await expect(page).toHaveURL(/network-moderation\/appeals/);
  await page.goBack();
  await sections.getByRole('link', { name: 'Audit history' }).click();
  await expect(page).toHaveURL(/audit-log\?entityType=community_customer_post/);
  await expect(page.getByText('community_post.approved').first()).toBeVisible();
});

test('the screen fits 320 to 1920 px in English and Arabic (RTL), light and dark, without overflow', async ({ page, context }) => {
  await signIn(page, adminEmail);
  pendingPost(author.id, `Long label ${run} ${'x'.repeat(240)}`, 'fr');
  for (const [locale, theme] of [['en', 'light'], ['ar', 'light'], ['en', 'dark'], ['ar', 'dark']] as const) {
    await context.addCookies([{ name: 'ff_locale', value: locale, url: origin }, { name: THEME_COOKIE, value: theme, url: origin }]);
    for (const width of [320, 375, 768, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${screen}?tab=pending&locale=fr`);
      await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar' ? 'rtl' : 'ltr');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByTestId('pending-post').first()).toBeVisible();
      expect(await noOverflow(page), `${locale} ${theme} ${width}`).toBe(true);
    }
  }
});
