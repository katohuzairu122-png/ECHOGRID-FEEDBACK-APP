import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { shot } from './shot-manifest';

/**
 * OD-37 consolidated card-library acceptance (real Chromium, SYNTHETIC static component fixtures). The eight interfaces are the eight authoritative programme
 * types LP-01..LP-08 (LP-08 is the unavailable one and is shown as such). Each is checked in English and Arabic (RTL), Day and Night, at desktop and mobile
 * sizes, and every combination is recorded in the evidence manifest. This is component-level evidence, NOT a deployed-environment screenshot, and it is not
 * the Owner's visual acceptance.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const INTERFACES = [
  { id: 'lp01', type: 'LP-01', name: 'stamp-card-buy-x-get-reward', template: 'banner (with business logo, background, custom stamps)', customer: true },
  { id: 'lp02', type: 'LP-02', name: 'points-spend', template: 'bold', customer: true },
  { id: 'lp03', type: 'LP-03', name: 'points-rewards', template: 'fresh', customer: true },
  { id: 'lp04', type: 'LP-04', name: 'milestones', template: 'bold', customer: true },
  { id: 'lp05', type: 'LP-05', name: 'streak', template: 'classic', customer: true },
  { id: 'lp06', type: 'LP-06', name: 'off-peak', template: 'fresh', customer: true },
  { id: 'lp07', type: 'LP-07', name: 'missions', template: 'bold', customer: true },
  { id: 'lp08', type: 'LP-08', name: 'unavailable-registry', template: 'n/a', customer: false },
] as const;
const open = async (page: Page, id: string, locale: string, theme: string) => { await page.goto(pathToFileURL(path.join(FIXTURE_DIR, `accept-${id}-${locale}-${theme}.html`)).href); await page.evaluate(() => document.fonts.ready); };
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

for (const locale of ['en', 'ar'] as const) {
  for (const theme of ['light', 'dark'] as const) {
    for (const it of INTERFACES) {
      test(`${it.type} ${it.name} · ${locale} · ${theme === 'light' ? 'Day' : 'Night'}`, async ({ page }, info) => {
        await open(page, it.id, locale, theme);
        expect(await page.evaluate(() => document.documentElement.dir)).toBe(locale === 'ar' ? 'rtl' : 'ltr');
        expect(await page.locator('[data-ws-theme]').first().getAttribute('data-ws-theme')).toBe(theme);
        expect(await noOverflow(page)).toBe(true);
        if (it.customer) {
          const faces = page.getByTestId('loyalty-card-face');
          expect(await faces.count()).toBeGreaterThanOrEqual(2);
          // customers can read their card but never edit rules, balances, eligibility or progress: the only control is Show QR
          await expect(page.locator('input, select, textarea, [contenteditable], button:not([data-testid="card-show-qr"])')).toHaveCount(0);
          expect(await page.getByTestId('card-show-qr').count()).toBeGreaterThanOrEqual(1);
          for (const face of await faces.all()) {
            await expect(face).toHaveAttribute('role', 'progressbar');
            const fits = await face.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
            expect(fits).toBe(true);
          }
        } else {
          const lp08 = page.getByTestId('programme-card-LP-08');
          await expect(lp08).toBeVisible();
          expect(await lp08.locator('a').count()).toBe(0); // not selectable
          await expect(lp08.getByRole('note')).toBeVisible(); // with its reason
        }
        await shot(page, info, { interfaceName: it.name, fixture: `accept-${it.id}-${locale}-${theme}.html`, programmeType: it.type, template: it.template, language: locale, theme: theme === 'light' ? 'day' : 'night', dataSource: 'synthetic static component fixture' });
      });
    }

    test(`logo consistency across the five templates · ${locale} · ${theme === 'light' ? 'Day' : 'Night'}`, async ({ page }, info) => {
      await open(page, 'logos', locale, theme);
      expect(await noOverflow(page)).toBe(true);
      const faces = page.getByTestId('loyalty-card-face');
      await expect(faces).toHaveCount(5);
      // an accent-coloured logo, a very long programme name, five templates: the logo always has its own plate and nothing spills out of the card
      await expect(page.getByTestId('card-logo')).toHaveCount(5);
      for (const face of await faces.all()) {
        expect(await face.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        const plate = await face.getByTestId('card-logo').evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(plate).not.toBe('rgba(0, 0, 0, 0)');
      }
      const banner = page.locator('[data-layout="banner"]');
      const plate = await banner.getByTestId('card-logo').evaluate((el) => getComputedStyle(el).backgroundColor);
      const header = await banner.getByTestId('card-name').evaluate((el) => getComputedStyle(el.parentElement!.parentElement!).backgroundColor);
      expect(plate).not.toBe(header); // the logo never sits on the same colour as the banner
      await shot(page, info, { interfaceName: 'logo-consistency', fixture: `accept-logos-${locale}-${theme}.html`, programmeType: 'LP-01', template: 'all five', language: locale, theme: theme === 'light' ? 'day' : 'night', dataSource: 'synthetic static component fixture' });
    });
  }
}
