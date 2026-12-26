import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { settleApiBudget } from './api-budget';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import loyaltyEn from '../messages/en/loyalty.json';
import loyaltyAr from '../messages/ar/loyalty.json';
import communityEn from '../messages/en/businessCommunity.json';
import communityAr from '../messages/ar/businessCommunity.json';

/**
 * COMMUNITY-FINAL-01: the customer Community journey in a REAL browser against the real Web server, the real API worker and a disposable PostgreSQL
 * (the W4 local stack). Synthetic customers only. Server-side rules are covered by the API suites; this proves the whole path a customer takes.
 */
const origin = 'http://localhost:3000';
const API = 'http://127.0.0.1:8787/api/v1';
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
const handle = () => randomUUID().replace(/-/g, '').slice(0, 22);

test.use({ hasTouch: true });
test.beforeEach(settleApiBudget); // see api-budget.ts: the shared 300/min API floor must not be spent by the previous test

/** A fresh signed-in customer (Ann, with a discoverable profile) and a discoverable member (Ben) who has one published post. Each phase uses its own pair, so every phase has its own per-customer request budget. */
async function seed(page: Page, context: BrowserContext, locale: 'en' | 'ar', options: { annProfile?: boolean } = {}) {
  await page.setViewportSize({ width: 390, height: 844 });
  const run = randomUUID().slice(0, 6);
  const [a, b, modId] = [randomUUID(), randomUUID(), randomUUID()];
  const phone = (id: string) => `+1555${parseInt(id.slice(0, 5), 16).toString().padStart(7, '0')}`;
  const nameB = `Ben${run}`;
  const postHandle = handle();
  sql(`
    INSERT INTO customers (id, phone, phone_verified_at, preferred_locale) VALUES ('${a}', '${phone(a)}', now(), '${locale}'), ('${b}', '${phone(b)}', now(), '${locale}');
    INSERT INTO community_customer_profiles (customer_id, display_name, discoverable) VALUES ('${b}', '${nameB}', true);
    ${options.annProfile === false ? '' : `INSERT INTO community_customer_profiles (customer_id, display_name, discoverable) VALUES ('${a}', 'Ann${run}', true);`}
    INSERT INTO users (id, password_hash, full_name, status, email) VALUES ('${modId}', 'x', 'Moderator ${run}', 'active', 'mod-${run}@example.test');
    INSERT INTO community_customer_posts (handle, author_customer_id, kind, state) VALUES ('${postHandle}', '${b}', 'status', 'pending');
    INSERT INTO community_customer_post_revisions (post_id, revision_no, body, content_locale, status, decided_by, decided_at)
      SELECT id, 1, 'Synthetic post from ${nameB}', 'en', 'approved', '${modId}', now() FROM community_customer_posts WHERE handle = '${postHandle}';
    UPDATE community_customer_posts cp SET state = 'published', live_revision_id = r.id, published_at = now()
      FROM community_customer_post_revisions r WHERE cp.handle = '${postHandle}' AND r.post_id = cp.id;
  `);
  await signIn(context, a, locale);
  // Every request in this local stack comes from one address, so the API's shared per-address floor (300/min, abuse protection) is spent by earlier phases.
  // Wait until the API answers this customer again, then pause briefly, so a phase never starts inside an exhausted window.
  for (let i = 0; i < 24; i += 1) {
    const probe = await fetch(`${API}/community/me`, { headers: { Authorization: `Bearer ${token(a)}` } });
    if (probe.status !== 429) break;
    await page.waitForTimeout(5000);
  }
  await page.waitForTimeout(9000);
  return { run, a, b, nameB };
}
const unfollowName = (social: typeof loyaltyEn.customer.community.social, name: string) => social.people.unfollowLabel.replace('{name}', name);
const followName = (social: typeof loyaltyEn.customer.community.social, name: string) => social.people.followLabel.replace('{name}', name);

for (const locale of ['en', 'ar'] as const) {
  const m = (locale === 'ar' ? loyaltyAr : loyaltyEn).customer.community;
  const social = m.social;
  // COMMUNITY-AUTO-01/02: the composer's submit label and the post-submit status come from the shared, reviewed publication-status catalogue.
  const states = (locale === 'ar' ? communityAr : communityEn).posts.states;
  test.describe(`${locale}: customer Community journey`, () => {
    test('opens Community (Points & Membership first), saves a profile, discovers and follows a member', async ({ page, context }) => {
      const { run, a, b, nameB } = await seed(page, context, locale, { annProfile: false });
      await page.goto('/loyalty/dashboard/community');
      const sections = page.getByRole('navigation', { name: m.sections.label });
      await expect(sections.getByRole('link', { name: m.sections.points })).toHaveAttribute('aria-current', 'page');
      await expect(sections.getByRole('link', { name: m.sections.feed })).toBeVisible();
      await expect(sections.getByRole('link', { name: m.sections.people })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      expect(await noOverflow(page)).toBe(true);

      await page.goto('/loyalty/dashboard/community/people');
      await page.getByLabel(social.profile.name).fill(`Ann${run}`);
      await page.getByLabel(social.profile.discoverable).check();
      await page.getByRole('button', { name: social.profile.save }).click();
      await expect(page.getByRole('status').filter({ hasText: social.profile.saved })).toBeVisible();
      await page.getByLabel(social.people.searchLabel).fill(nameB);
      await page.getByRole('button', { name: social.people.search, exact: true }).click();
      const follow = page.getByRole('button', { name: followName(social, nameB) }).first(); // Ben is in the results and in the suggestions
      await expect(follow).toBeVisible();
      await follow.click();
      await expect(page.getByRole('button', { name: unfollowName(social, nameB) }).first()).toHaveAttribute('aria-pressed', 'true');
      expect(sql(`SELECT count(*) FROM community_customer_follows WHERE follower_id='${a}' AND followee_id='${b}'`)).toBe('1');
      expect(await noOverflow(page)).toBe(true);
    });

    test('Following and blocked: unfollow from one place, then follow again', async ({ page, context }) => {
      const { a, b, nameB } = await seed(page, context, locale);
      sql(`INSERT INTO community_customer_follows (follower_id, followee_id) VALUES ('${a}', '${b}')`);
      await page.goto('/loyalty/dashboard/community/people');
      await page.getByRole('link', { name: social.people.connections }).click();
      await expect(page.getByRole('heading', { level: 1, name: social.connections.title })).toBeVisible();
      await expect(page.getByText(nameB)).toBeVisible();
      await page.getByRole('button', { name: `${social.connections.unfollow}: ${nameB}` }).click();
      await expect(page.getByText(social.connections.noFollowing)).toBeVisible();
      expect(sql(`SELECT count(*) FROM community_customer_follows WHERE follower_id='${a}'`)).toBe('0');
      await page.goto(`/loyalty/dashboard/community/people?q=${encodeURIComponent(nameB)}`);
      await page.getByRole('button', { name: followName(social, nameB) }).first().click();
      await expect(page.getByRole('button', { name: unfollowName(social, nameB) }).first()).toBeVisible();
    });

    test('composes a post: it waits for review, shows under My posts, and can be withdrawn', async ({ page, context }) => {
      const { run, a } = await seed(page, context, locale);
      await page.goto('/loyalty/dashboard/community/people/compose');
      await page.getByLabel(social.compose.body).fill(`Synthetic review-me ${run}`);
      await page.getByRole('button', { name: states.ready, exact: true }).click();
      // The W4 stack keeps customer direct publication closed, so the authoritative server answer is the held state.
      await expect(page.getByRole('status').filter({ hasText: states.targetedBody })).toBeVisible();
      await page.getByTestId('customer-post-created').getByRole('link', { name: social.compose.mine }).click();
      await expect(page.getByTestId('my-post-state')).toHaveText(social.mine.states.pending);
      await page.getByRole('button', { name: social.mine.withdraw }).click();
      await expect(page.getByText(social.mine.empty)).toBeVisible();
      expect(sql(`SELECT state FROM community_customer_posts WHERE author_customer_id='${a}'`)).toBe('withdrawn');
    });

    for (const [flag, label, expected] of [['w4-post-screening', 'a correction answer (422)', states.correction], ['w4-post-outage', 'a screening outage (503)', social.errors.unavailable]] as const) {
      test(`composes a post: ${label} keeps the draft and says what to do, and creates nothing`, async ({ page, context }) => {
        const { run, a } = await seed(page, context, locale);
        const flagPath = `test-results/${flag}`;
        mkdirSync('test-results', { recursive: true });
        writeFileSync(flagPath, '1');
        try {
          await page.goto('/loyalty/dashboard/community/people/compose');
          const text = `Synthetic fault ${run}`;
          await page.getByLabel(social.compose.body).fill(text);
          await page.getByRole('button', { name: states.ready, exact: true }).click();
          await expect(page.getByText(expected, { exact: false }).first()).toBeVisible();
          await expect(page.getByLabel(social.compose.body)).toHaveValue(text); // the draft is kept
          await expect(page.getByTestId('customer-post-created')).toHaveCount(0);
        } finally { rmSync(flagPath, { force: true }); }
        expect(sql(`SELECT count(*) FROM community_customer_posts WHERE author_customer_id='${a}'`)).toBe('0');
      });
    }

    test('Feed: like and share a member post and undo the share', async ({ page, context }) => {
      const { nameB } = await seed(page, context, locale);
      await page.goto('/loyalty/dashboard/community/feed');
      const card = page.locator('article', { hasText: `Synthetic post from ${nameB}` }).first(); // after a share the feed also shows Ann's reshare card
      await expect(card).toBeVisible();
      await card.getByRole('button', { name: new RegExp(`^${social.post.like} · 0`) }).click();
      await expect(card.getByRole('button', { name: new RegExp(`^${social.post.unlike} · 1`) })).toHaveAttribute('aria-pressed', 'true');
      await card.getByRole('button', { name: new RegExp(`^${social.post.share} · 0`) }).click();
      await expect(card.getByRole('button', { name: new RegExp(`^${social.post.unshare} · 1`) })).toBeVisible();
      await card.getByRole('button', { name: new RegExp(`^${social.post.unshare}`) }).click();
      await expect(card.getByRole('button', { name: new RegExp(`^${social.post.share} · 0`) })).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
    });

    test('Comments: open from the feed, add a comment, delete it', async ({ page, context }) => {
      const { run, nameB } = await seed(page, context, locale);
      await page.goto('/loyalty/dashboard/community/feed');
      await page.locator('article', { hasText: `Synthetic post from ${nameB}` }).first().getByRole('link', { name: social.post.viewComments }).click();
      await expect(page.getByRole('heading', { level: 1, name: social.comments.title })).toBeVisible();
      await expect(page.getByText(social.comments.empty)).toBeVisible();
      await page.getByPlaceholder(social.post.commentPlaceholder).fill(`Synthetic comment ${run}`);
      await page.getByRole('button', { name: social.post.commentSend }).click();
      await expect(page.getByTestId('comment').filter({ hasText: `Synthetic comment ${run}` })).toBeVisible();
      await page.getByRole('button', { name: social.comments.delete }).click();
      await expect(page.getByText(social.comments.empty)).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
    });

    test('reports a post (recorded once), blocks the author (post disappears) and unblocks from Following and blocked', async ({ page, context }) => {
      const { a, nameB } = await seed(page, context, locale);
      await page.goto('/loyalty/dashboard/community/feed');
      const post = page.locator('article', { hasText: `Synthetic post from ${nameB}` });
      await post.getByText(social.post.more, { exact: true }).click();
      await post.getByRole('combobox', { name: social.post.reportReason }).selectOption('spam_or_duplicate');
      await post.getByRole('button', { name: social.post.report, exact: true }).click();
      await expect(post.getByRole('status').filter({ hasText: social.post.reported })).toBeVisible();
      expect(sql(`SELECT count(*) FROM community_content_reports WHERE reporter_customer_id='${a}'`)).toBe('1');

      await post.getByRole('button', { name: social.post.blockLabel.replace('{name}', nameB) }).click();
      await page.goto('/loyalty/dashboard/community/feed');
      await expect(page.locator('article', { hasText: `Synthetic post from ${nameB}` })).toHaveCount(0);
      await page.goto('/loyalty/dashboard/community/people/connections');
      await page.getByRole('button', { name: `${social.connections.unblock}: ${nameB}` }).click();
      await expect(page.getByText(social.connections.noBlocked)).toBeVisible();
    });

    test('privacy: a member who is not discoverable is never found; My posts lists only my own', async ({ page, context }) => {
      const { b, nameB } = await seed(page, context, locale);
      sql(`UPDATE community_customer_profiles SET discoverable = false WHERE customer_id = '${b}'`);
      await page.goto(`/loyalty/dashboard/community/people?q=${encodeURIComponent(nameB)}`);
      await expect(page.getByText(social.people.empty)).toBeVisible();
      await page.goto('/loyalty/dashboard/community/people/mine');
      await expect(page.getByText(`Synthetic post from ${nameB}`)).toHaveCount(0);
    });

    test('no private customer-to-customer messaging in any Community page', async ({ page, context }) => {
      await seed(page, context, locale);
      for (const path of ['', '/feed', '/people', '/people/compose', '/people/mine', '/people/connections', '/people/notifications', '/people/journeys']) {
        await page.goto(`/loyalty/dashboard/community${path}`);
        const content = page.locator('main');
        await expect(content.getByRole('link', { name: MESSAGING_WORDS })).toHaveCount(0);
        await expect(content.getByRole('button', { name: MESSAGING_WORDS })).toHaveCount(0);
      }
      expect(await noOverflow(page)).toBe(true);
    });

    test('no private-messaging endpoint exists on the API, and desktop keeps the same navigation', async ({ page, context }) => {
      const { a, b } = await seed(page, context, locale);
      for (const probe of ['/community/social/messages', `/community/social/profiles/${b}/message`, '/community/messages', '/community/social/conversations']) {
        const res = await fetch(`${API}${probe}`, { method: 'POST', headers: { Authorization: `Bearer ${token(a)}`, 'Content-Type': 'application/json' }, body: '{}' });
        expect([404, 405]).toContain(res.status);
      }
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto('/loyalty/dashboard/community/people');
      await expect(page.getByRole('navigation', { name: m.sections.label })).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
    });
  });
}
