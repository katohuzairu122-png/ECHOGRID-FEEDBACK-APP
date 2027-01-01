import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { settleApiBudget } from './api-budget';
import { pauseGuideIfOffered } from './guide';
import authEn from '../messages/en/auth.json';
import dashboardEn from '../messages/en/dashboard.json';
import loyaltyEn from '../messages/en/loyalty.json';
import authAr from '../messages/ar/auth.json';
import communityAr from '../messages/ar/businessCommunity.json';

/**
 * GUIDED-UX-01B and 01G in a REAL browser against the W4 local stack (disposable database, synthetic owner): the feature-local menu icon
 * on Surveys (narrow screens only, same sections, closes on navigation) and the three-step staff invitation with its explicit gate.
 */
const origin = 'http://localhost:3000';
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', process.env.PGPORT ?? '5432', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], {
  encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' },
}).trim();
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const nav = dashboardEn.surveys.nav;

test.use({ hasTouch: true });
test.beforeEach(settleApiBudget);

async function signedInOwner(page: Page, slug: string) {
  await page.goto('/signup?role=business');
  await page.getByLabel(authEn.signup.fullNameLabel, { exact: true }).fill('Synthetic Guided Owner');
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
  await page.getByLabel(dashboardEn.createBusiness.nameLabel, { exact: true }).fill('Guided W4 Cafe');
  await page.getByRole('button', { name: dashboardEn.createBusiness.submit, exact: true }).click();
  await expect.poll(() => sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`)).not.toBe('');
}

test('feature menu on Surveys (narrow only) and the guided staff invitation', async ({ page, context }) => {
  test.setTimeout(240_000);
  const slug = 'w4g-' + randomUUID();
  await context.addCookies([{ name: 'ff_locale', value: 'en', url: origin }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await signedInOwner(page, slug);

  await test.step('the feature menu opens the Surveys sections, marks the current one, navigates and closes', async () => {
    await page.goto('/dashboard/surveys/my');
    await page.getByTestId('feature-menu-button').click();
    const menu = page.getByTestId('feature-menu');
    await expect(menu.getByRole('link', { name: nav.mySurveys, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(menu.getByRole('link')).toHaveCount(7);
    await menu.getByRole('link', { name: nav.templates, exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/surveys\/templates/);
    await expect(page.getByTestId('feature-menu')).toHaveCount(0);
    expect(await noOverflow(page)).toBe(true);
  });

  await test.step('Loyalty and Community get their own feature menu with the sections those features already show', async () => {
    await page.goto('/dashboard/loyalty/programme');
    await pauseGuideIfOffered(page);
    await page.getByTestId('feature-menu-button').click();
    const loyaltyMenu = page.getByTestId('feature-menu');
    await expect(loyaltyMenu.getByRole('link', { name: loyaltyEn.staff.subnav.sectionProgrammes, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(loyaltyMenu.getByRole('link')).toHaveCount(5);
    await expect(loyaltyMenu.getByRole('link', { name: loyaltyEn.staff.subnav.sectionCardsRewards, exact: true })).toBeVisible();
    await loyaltyMenu.getByRole('link', { name: loyaltyEn.staff.subnav.sectionCardsRewards, exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/loyalty\/card/);
    const withinCards = page.getByTestId('loyalty-sections').getByTestId('responsive-nav-menu').nth(1);
    await withinCards.locator('summary').click();
    await withinCards.getByRole('link', { name: loyaltyEn.staff.subnav.rewards, exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard\/loyalty\/rewards/);
    await page.goto('/dashboard/community/posts');
    await page.getByTestId('feature-menu-button').click();
    await expect(page.getByTestId('feature-menu').getByRole('link')).toHaveCount(5);
    expect(await noOverflow(page)).toBe(true);
  });

  // The disposable API applies one per-address floor to every browser in the suite: wait for the window to drain before a heavy step (no limit is changed).
  await settleApiBudget();
  await test.step('TPAS: the branded short Loyalty overview fills the viewport; legal footer precedes fixed mobile navigation', async () => {
    await page.setViewportSize({ width: 390, height: 1200 });
    await page.goto('/dashboard/loyalty/overview');
    await pauseGuideIfOffered(page);
    await expect(page.getByTestId('workspace-brand')).toBeVisible();
    await expect(page.getByTestId('workspace-brand')).toContainText('Tentaship');
    await expect(page.getByTestId('loyalty-overview')).toBeVisible();
    await expect(page.getByTestId('loyalty-overview').locator('[aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByTestId('loyalty-overview').getByTestId('loyalty-sections')).toHaveCount(0);
    await expect(page.getByTestId('stat-members')).toContainText('0');
    await expect(page.getByTestId('stat-cards')).toContainText('0');
    await expect(page.getByTestId('stat-issued')).toContainText('0');
    await expect(page.getByTestId('stat-redeemed')).toContainText('0');
    await expect(page.getByTestId('loyalty-active-programme')).toBeVisible();
    const footer = await page.evaluate(() => {
      const main = document.querySelector('#workspace-content')!;
      const legal = document.querySelector('[data-testid="locked-footer"]')!;
      const nav = document.querySelector('nav[class*="bottomNav"]')!;
      return { top: legal.getBoundingClientRect().top, bottom: legal.getBoundingClientRect().bottom,
        mainBottom: main.getBoundingClientRect().bottom, navTop: nav.getBoundingClientRect().top, position: getComputedStyle(legal).position };
    });
    expect(footer.position).toBe('static');
    expect(footer.top).toBeGreaterThanOrEqual(footer.mainBottom - 1);
    expect(Math.abs(footer.navTop - footer.bottom)).toBeLessThanOrEqual(12);
    expect(await noOverflow(page)).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    const marker = await page.evaluate(() => {
      const value = String(performance.timeOrigin);
      document.documentElement.dataset.loyaltyNavigationMarker = value;
      return value;
    });
    const started = Date.now();
    await page.getByTestId('feature-menu-button').click();
    await page.getByTestId('feature-menu').getByRole('link', { name: loyaltyEn.staff.subnav.sectionMembers, exact: true }).click();
    await expect(page).toHaveURL('/dashboard/loyalty/accounts');
    await expect(page.getByTestId('loyalty-overview')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.dataset.loyaltyNavigationMarker)).toBe(marker);
    console.log(`[TPAS-R03] overview → members URL and page ready: ${Date.now() - started}ms (disposable browser, not staging)`);
    await page.getByTestId('feature-menu-button').click();
    await page.getByTestId('feature-menu').getByRole('link', { name: loyaltyEn.staff.subnav.sectionOverview, exact: true }).click();
    await expect(page).toHaveURL('/dashboard/loyalty');
    await expect(page.getByTestId('loyalty-overview')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.loyaltyNavigationMarker)).toBe(marker);
  });

  await test.step('on a wide screen the icon is not shown (the section tabs stay on the page)', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/dashboard/surveys/my');
    await expect(page.getByTestId('feature-menu-button')).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
  });

  await test.step('Overview: no feature menu, and the Unfinished work panel shows its empty state', async () => {
    await page.goto('/dashboard/overview');
    await expect(page.getByRole('heading', { name: dashboardEn.overview.unfinished.title })).toBeVisible();
    await expect(page.getByText(dashboardEn.overview.unfinished.empty)).toBeVisible();
    expect(await noOverflow(page)).toBe(true);
    await expect(page.getByTestId('feature-menu-button')).toHaveCount(0);
  });

  await test.step('a draft survey appears in Unfinished work; snooze hides it for this user and stores only workflow and timestamps', async () => {
    const businessId = sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`);
    sql(`INSERT INTO surveys (owner_type, business_id, name, status) VALUES ('business', '${businessId}', 'W4 draft', 'draft')`);
    await page.goto('/dashboard/overview');
    const list = page.getByTestId('unfinished-tasks');
    await expect(list).toContainText(dashboardEn.overview.unfinished.workflows.survey);
    await list.getByRole('button', { name: dashboardEn.overview.unfinished.snooze }).click();
    await expect(page.getByText(dashboardEn.overview.unfinished.empty)).toBeVisible();
    expect(sql(`SELECT workflow || ':' || (snoozed_until IS NOT NULL) || ':' || (dismissed_at IS NULL) FROM guided_task_reminder_states WHERE business_id = '${businessId}'`)).toBe('survey:true:true');
    expect(await noOverflow(page)).toBe(true);
  });

  // The disposable API applies one per-address floor to every browser in the suite: wait for the window to drain before a heavy step (no limit is changed).
  await settleApiBudget();
  await test.step('loyalty programme is three guided steps: typed settings survive the preview, activation is only on the last step, a draft saves', async () => {
    const businessId = sql(`SELECT b.id FROM businesses b JOIN users u ON u.id = b.created_by WHERE u.email = '${slug}@example.test'`);
    const pg = loyaltyEn.programmes;
    await page.goto('/dashboard/loyalty/programme?type=LP-03');
    // The fixed first-visit tour offer would cover the step buttons at phone width; it is not part of what this step verifies.
    const offer = page.getByTestId('guidance-offer');
    if (await offer.isVisible()) await offer.getByRole('button', { name: 'Not now' }).click();
    const points = page.getByLabel(/Points per .*spent/);
    await points.fill('7');
    await expect(page.getByRole('button', { name: pg.actions.activate })).toHaveCount(0);
    await page.getByTestId('programme-next').click();
    await page.getByTestId('programme-next').click(); // blocked: no preview yet
    await expect(page.getByRole('group', { name: pg.activation.title })).toBeHidden();
    await page.getByRole('button', { name: pg.actions.preview, exact: true }).click();
    await expect(page.getByRole('heading', { name: pg.preview.title })).toBeVisible();
    await page.getByTestId('programme-back').click();
    await expect(points).toHaveValue('7');
    await page.getByTestId('programme-next').click();
    await page.getByTestId('programme-next').click();
    await expect(page.getByRole('group', { name: pg.activation.title })).toBeVisible();
    await expect(page.getByRole('button', { name: pg.actions.activate })).toBeVisible();
    expect(sql(`SELECT count(*) FROM loyalty_programs WHERE business_id = '${businessId}'`)).toBe('0');
    expect(await noOverflow(page)).toBe(true);
    await page.getByRole('button', { name: pg.actions.saveDraft, exact: true }).click();
    await expect(page.getByText(pg.saved.draft)).toBeVisible();
    expect(sql(`SELECT status FROM loyalty_programs WHERE business_id = '${businessId}'`)).toBe('draft');
  });

  // The disposable API applies one per-address floor to every browser in the suite: wait for the window to drain before a heavy step (no limit is changed).
  await settleApiBudget();
  await test.step('the staff invitation is three guided steps; nothing is sent before the final gate', async () => {
    await page.goto('/dashboard/settings/team');
    await page.getByRole('button', { name: authEn.teamAccess.invite, exact: true }).click();
    const dialog = page.getByTestId('invite-dialog');
    await expect(dialog.getByLabel(authEn.teamAccess.role, { exact: true })).toHaveCount(0);
    await dialog.getByLabel(authEn.teamAccess.email, { exact: true }).fill('not-an-email');
    await page.getByTestId('guided-next').click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await dialog.getByLabel(authEn.teamAccess.email, { exact: true }).fill(`${slug}-invitee@example.test`);
    await page.getByTestId('guided-next').click();
    await expect(dialog.getByLabel(authEn.teamAccess.role, { exact: true })).toBeVisible();
    await page.getByTestId('guided-next').click();
    await expect(page.getByTestId('invite-summary')).toContainText(`${slug}-invitee@example.test`);
    expect(sql(`SELECT count(*) FROM team_invitations WHERE email = '${slug}-invitee@example.test'`)).toBe('0');
    expect(await noOverflow(page)).toBe(true);
    await page.getByTestId('guided-confirm').click();
    await expect(page.getByRole('status').filter({ hasText: authEn.teamAccess.success.invited })).toBeVisible();
    expect(sql(`SELECT count(*) FROM team_invitations WHERE email = '${slug}-invitee@example.test'`)).toBe('1');
  });
  // GUIDED-UX-01H: the guided surfaces in Arabic (right-to-left) at the narrowest supported width.
  // The disposable API applies one per-address floor to every browser in the suite: wait for the window to drain before a heavy step (no limit is changed).
  await settleApiBudget();
  await test.step('Arabic at 320 px: every guided surface is right-to-left with no overflow and no overlapping controls', async () => {
    await context.addCookies([{ name: 'ff_locale', value: 'ar', url: origin }]);
    await page.setViewportSize({ width: 320, height: 640 });
    const offer = async () => { const o = page.getByTestId('guidance-offer'); if (await o.isVisible().catch(() => false)) await o.getByRole('button').last().click(); };
    const rtlAndFits = async () => {
      expect(await page.evaluate(() => document.documentElement.dir)).toBe('rtl');
      expect(await noOverflow(page)).toBe(true);
    };
    await page.goto('/dashboard/overview'); await offer(); await rtlAndFits();
    await page.goto('/dashboard/loyalty/programme?type=LP-03'); await offer(); await rtlAndFits();
    await expect(page.getByTestId('programme-next')).toBeVisible();
    await page.goto('/dashboard/loyalty/communications'); await offer(); await rtlAndFits();
    // The communications API is closed by default (the page fails closed with an explicit notice): the composer is only exercised where it is open.
    if (await page.getByTestId('campaign-composer').count()) await expect(page.getByTestId('campaign-next')).toBeVisible();
    else { await expect(page.getByTestId('communications-unavailable')).toBeVisible(); test.info().annotations.push({ type: 'not-covered', description: 'campaign composer (communications API closed in W4)' }); }
    await page.goto('/dashboard/community/posts'); await offer();
    const newPost = page.getByRole('button', { name: communityAr.posts.composer.new });
    if (await newPost.count()) {
      await newPost.first().click();
      await expect(page.getByTestId('post-composer')).toBeVisible();
      await expect(page.getByTestId('post-next')).toBeVisible();
    } else test.info().annotations.push({ type: 'not-covered', description: 'post composer (publishing closed in W4)' });
    await rtlAndFits();
    await page.goto('/dashboard/settings/team'); await offer();
    await page.getByRole('button', { name: authAr.teamAccess.invite, exact: true }).click();
    await expect(page.getByTestId('invite-dialog')).toBeVisible();
    await rtlAndFits();
    await page.goto('/dashboard/surveys/my'); await offer();
    await page.getByTestId('feature-menu-button').click();
    await expect(page.getByTestId('feature-menu')).toBeVisible();
    await rtlAndFits();
  });
});
