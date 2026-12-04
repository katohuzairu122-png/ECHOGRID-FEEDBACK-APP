import { test, expect, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * OD-37 (LP-01, Buy X get reward): real-Chromium acceptance of the five starter looks as CUSTOMER cards, the four card states, and the business designer preview, at desktop and
 * mobile sizes, LTR and Arabic RTL, in all four languages. Synthetic data only. Passing here does NOT mean the library is accepted: visual acceptance is the Owner's.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
type L = 'en' | 'ar' | 'es' | 'fr';
const SHOTS = process.env.TENTASHIP_SHOTS_DIR;
test.beforeAll(() => { if (SHOTS) mkdirSync(SHOTS, { recursive: true }); });
async function open(page: Page, name: string, locale: L) { await page.goto(pathToFileURL(path.join(FIXTURE_DIR, `${name}-${locale}.html`)).href); await page.evaluate(() => document.fonts.ready); }
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const direction = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).direction);

for (const locale of ['en', 'ar', 'es', 'fr'] as const) {
  test.describe(`LP-01 ${locale}`, () => {
    test(`five distinct customer templates, no editing controls, no overflow (${locale})`, async ({ page }, info) => {
      await open(page, 'lp01-templates', locale);
      expect(await direction(page)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      expect(await noOverflow(page)).toBe(true);
      const faces = page.getByTestId('loyalty-card-face');
      await expect(faces).toHaveCount(5);
      const layouts = await faces.evaluateAll((els) => els.map((e) => e.getAttribute('data-layout')));
      expect(new Set(layouts).size).toBe(5);
      const fonts = await faces.evaluateAll((els) => els.map((e) => `${getComputedStyle(e).fontFamily}`));
      expect(new Set(fonts).size).toBeGreaterThanOrEqual(4);
      // the ordinary customer interface never carries business customization controls
      await expect(page.locator('button, input, select, textarea, [contenteditable]')).toHaveCount(0);
      for (const face of await faces.all()) await expect(face.getByTestId('card-stamps').locator('li')).toHaveCount(5);
      await expect(page.getByText(/Tentaship/).first()).toBeVisible();
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `lp01-templates-${locale}-${info.project.name}.png`), fullPage: true });
    });

    test(`new, in-progress, reward-ready and redeemed states (${locale})`, async ({ page }, info) => {
      await open(page, 'lp01-states', locale);
      expect(await noOverflow(page)).toBe(true);
      const states = await page.getByTestId('loyalty-card-face').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));
      expect(states).toEqual(['new', 'in_progress', 'reward_ready', 'redeemed']);
      const filled = await page.getByTestId('loyalty-card-face').evaluateAll((els) => els.map((e) => e.querySelectorAll('li[data-filled="true"]').length));
      expect(filled).toEqual([0, 3, 5, 0]);
      await expect(page.locator('button, input, select, textarea')).toHaveCount(0);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `lp01-states-${locale}-${info.project.name}.png`), fullPage: true });
    });

    test(`business designer: layout and typography controls with a live preview (${locale})`, async ({ page }, info) => {
      await open(page, 'lp01-designer', locale);
      expect(await direction(page)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      expect(await noOverflow(page)).toBe(true);
      await expect(page.locator('select[name="layout"] option')).toHaveCount(5);
      await expect(page.locator('select[name="typography"] option')).toHaveCount(4);
      await expect(page.getByTestId('loyalty-card-face')).toHaveAttribute('data-layout', 'split');
      await expect(page.locator('li button')).toHaveCount(5); // five editable starter templates
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `lp01-designer-${locale}-${info.project.name}.png`), fullPage: true });
    });
  });
}

// OD-37 block 2: LP-02 Fixed points per purchase and LP-03 Spend and earn share ONE points card (appearance only differs from the rules, which are not on the card).
for (const locale of ['en', 'ar', 'es', 'fr'] as const) {
  test.describe(`LP-02/LP-03 points card ${locale}`, () => {
    test(`five distinct points templates, no editing controls (${locale})`, async ({ page }, info) => {
      await open(page, 'points-templates', locale);
      expect(await direction(page)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
      expect(await noOverflow(page)).toBe(true);
      const faces = page.getByTestId('loyalty-card-face');
      await expect(faces).toHaveCount(5);
      expect(new Set(await faces.evaluateAll((els) => els.map((e) => e.getAttribute('data-layout')))).size).toBe(5);
      await expect(page.getByTestId('card-figure')).toHaveCount(5);
      await expect(page.getByTestId('card-bar')).toHaveCount(5);
      await expect(page.locator('button, input, select, textarea, [contenteditable]')).toHaveCount(0);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `points-templates-${locale}-${info.project.name}.png`), fullPage: true });
    });
    test(`new, earning, reward-ready and redeemed states (${locale})`, async ({ page }, info) => {
      await open(page, 'points-states', locale);
      expect(await noOverflow(page)).toBe(true);
      expect(await page.getByTestId('loyalty-card-face').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')))).toEqual(['new', 'in_progress', 'reward_ready', 'redeemed']);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `points-states-${locale}-${info.project.name}.png`), fullPage: true });
    });
  });
}

// OD-37 block 3: LP-04 Milestone rewards and LP-05 Streak rewards on the same shared card face. No editing controls on the customer card.
for (const locale of ['en', 'ar', 'es', 'fr'] as const) {
  for (const [kind, label] of [['milestone', 'LP-04'], ['streak', 'LP-05']] as const) {
    test.describe(`${label} ${kind} card ${locale}`, () => {
      test(`five distinct templates (${locale})`, async ({ page }, info) => {
        await open(page, `${kind}-templates`, locale);
        expect(await direction(page)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
        expect(await noOverflow(page)).toBe(true);
        const faces = page.getByTestId('loyalty-card-face');
        await expect(faces).toHaveCount(5);
        expect(new Set(await faces.evaluateAll((els) => els.map((e) => e.getAttribute('data-layout')))).size).toBe(5);
        await expect(page.locator('button, input, select, textarea, [contenteditable]')).toHaveCount(0);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${kind}-templates-${locale}-${info.project.name}.png`), fullPage: true });
      });
      test(`new, in-progress, reward-ready and redeemed states (${locale})`, async ({ page }, info) => {
        await open(page, `${kind}-states`, locale);
        expect(await noOverflow(page)).toBe(true);
        expect(await page.getByTestId('loyalty-card-face').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')))).toEqual(['new', 'in_progress', 'reward_ready', 'redeemed']);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${kind}-states-${locale}-${info.project.name}.png`), fullPage: true });
      });
    });
  }
}

// OD-37 block 4: LP-06 Off-peak rewards and LP-07 Missions and challenges on the shared card face. Off-peak has no per-customer progress, so it has two states only.
for (const locale of ['en', 'ar', 'es', 'fr'] as const) {
  for (const [kind, label, states] of [['offpeak', 'LP-06', ['in_progress', 'reward_ready']], ['missions', 'LP-07', ['new', 'in_progress', 'reward_ready', 'redeemed']]] as const) {
    test.describe(`${label} ${kind} card ${locale}`, () => {
      test(`five distinct templates (${locale})`, async ({ page }, info) => {
        await open(page, `${kind}-templates`, locale);
        expect(await direction(page)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
        expect(await noOverflow(page)).toBe(true);
        const faces = page.getByTestId('loyalty-card-face');
        await expect(faces).toHaveCount(5);
        expect(new Set(await faces.evaluateAll((els) => els.map((e) => e.getAttribute('data-layout')))).size).toBe(5);
        await expect(page.locator('button, input, select, textarea, [contenteditable]')).toHaveCount(0);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${kind}-templates-${locale}-${info.project.name}.png`), fullPage: true });
      });
      test(`states (${locale})`, async ({ page }, info) => {
        await open(page, `${kind}-states`, locale);
        expect(await noOverflow(page)).toBe(true);
        expect(await page.getByTestId('loyalty-card-face').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')))).toEqual(states);
        if (kind === 'offpeak') await expect(page.getByTestId('card-bar')).toHaveCount(0);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${kind}-states-${locale}-${info.project.name}.png`), fullPage: true });
      });
    });
  }
}
