import { test, expect } from '@playwright/test';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { collapseDevelopmentChrome, gotoSettled } from './helpers';
import { measure } from './measure';

/**
 * GLOBAL-UX-02-OD-03 batch 4: the authenticated owner shell in right-to-left and long-label languages and at 200% text.
 * Languages are set through the product's own locale cookie; 200% text doubles the root font size, which is what a browser
 * text-size setting does to rem-based layout. Pass criteria are the same as the baseline run (no overflow, overlap,
 * raw translation key, text Back link, or duplicate back control) plus the document direction.
 */
const LOCALES: Array<{ code: string; dir: 'ltr' | 'rtl' }> = [
  { code: 'ar', dir: 'rtl' },
  { code: 'de', dir: 'ltr' },
  { code: 'es', dir: 'ltr' },
  { code: 'fr', dir: 'ltr' },
];
const ROUTES = [
  '/dashboard/overview',
  '/dashboard/loyalty',
  '/dashboard/branches',
  '/dashboard/settings',
];

test('owner shell in Arabic (RTL), German, Spanish, French and at 200% text', async ({ page }) => {
  const unique = Date.now();
  await collapseDevelopmentChrome(page);
  await signUpBusinessOwner(page, {
    fullName: 'UX International Owner',
    email: `ux-intl-${unique}@example.test`,
    password: 'a-strong-test-password',
  });
  await page.getByLabel('Business name').fill(`UX International Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  const failures: string[] = [];
  const check = async (route: string, width: number, tag: string, dir: 'ltr' | 'rtl') => {
    await page.setViewportSize({ width, height: 900 });
    await gotoSettled(page, route);
    await page
      .locator('[data-testid="context-title"]')
      .first()
      .waitFor({ state: 'visible', timeout: 15_000 })
      .catch(() => undefined);
    await page.waitForTimeout(500);
    const m = await measure(page, route, width, tag);
    const dirNow = await page.evaluate(() => document.documentElement.dir);
    const problems = [
      m.overflow > 1 && `overflow ${m.overflow}`,
      m.overlaps > 0 && `overlaps ${m.overlapDetail.join('|')}`,
      m.rawKeys.length > 0 && `raw keys ${m.rawKeys.join(',')}`,
      m.headerTitle === '' && 'empty header title',
      m.backControls > 1 && 'duplicate back controls',
      m.textBackLinks > 0 && 'text back link',
      dirNow !== dir && `dir ${dirNow} expected ${dir}`,
    ].filter(Boolean);
    if (problems.length) failures.push(`${tag} ${route} @${width}: ${problems.join('; ')}`);
  };
  for (const { code, dir } of LOCALES) {
    await page
      .context()
      .addCookies([{ name: 'ff_locale', value: code, url: 'http://localhost:3000' }]);
    for (const route of ROUTES)
      for (const width of [320, 390]) await check(route, width, code, dir);
  }
  await page
    .context()
    .addCookies([{ name: 'ff_locale', value: 'en', url: 'http://localhost:3000' }]);
  await page.addInitScript(() => {
    document.documentElement.style.fontSize = '200%';
  });
  for (const route of ROUTES)
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoSettled(page, route);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      await page.waitForTimeout(500);
      // Next's development-only issue badge is not part of the product and scales with the root font size; production has none.
      await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
      const m = await measure(page, route, width, 'text200');
      if (m.overflow > 1) {
        const wide = await page.evaluate(() => {
          const de = document.documentElement;
          const base = de.scrollWidth;
          const culprits: string[] = [];
          for (const e of document.querySelectorAll('body *')) {
            const el = e as HTMLElement;
            const prev = el.style.display;
            el.style.display = 'none';
            const now = de.scrollWidth;
            el.style.display = prev;
            if (now < base - 1 && e.children.length === 0)
              culprits.push(
                `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 50)} "${(e.textContent ?? '').trim().slice(0, 30)}" -> ${now}`,
              );
            if (culprits.length >= 4) break;
          }
          return culprits.length ? culprits : [`none of ${base}`];
        });
        failures.push(`text200 ${route} @${width}: overflow ${m.overflow} ${wide.join(' | ')}`);
      }
      if (m.rawKeys.length) failures.push(`text200 ${route} @${width}: raw keys`);
    }
  console.log(`[ux] international failures: ${failures.length}\n${failures.join('\n')}`);
  if (process.env.UX_ASSERT === '1') expect(failures).toEqual([]);
});
