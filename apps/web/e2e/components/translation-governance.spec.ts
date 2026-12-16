import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * I18N-GOV-02I: the translation notice (02C), the readiness table (02F) and the correction forms (02E) in a REAL browser in all 16 interface languages (LTR and RTL):
 * the notice appears only for the 12 machine-drafted languages, is non-modal, offers another language and dismisses; the table shows the honest class; the forms
 * submit exactly their fields and show translated status; no horizontal overflow (desktop and Pixel 7), no leaked keys; axe WCAG 2.2 AA in Day and Night for a
 * representative set. Automated evidence only: NO human screen-reader pass, and the drafted languages remain unreviewed.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
interface Row { locale: string; dir: 'ltr' | 'rtl'; applies: boolean; title: string; body: string; understood: string; chooseLanguage: string; classLabel: string; colClass: string; createTitle: string; createSubmit: string; createKey: string; createText: string; toLabel: string; submit: string; saved: string; errAdmin: string; validation: string; released: string; formRelease: string }
const rows: Row[] = JSON.parse(readFileSync(path.join(FIXTURE_DIR, 'translation-manifest.json'), 'utf8'));
const url = (locale: string, query: string) => `${pathToFileURL(path.join(FIXTURE_DIR, `translation-${locale}.html`)).href}?${query}`;
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
const LEAKS = [/common\.translationNotice/, /platform\.console/, /translation\.(class|statuses)/, /\bundefined\b/, /\[object Object\]/, /MISSING_MESSAGE/];
const noInternals = async (page: Page) => { const text = await page.locator('body').innerText(); for (const leak of LEAKS) expect(text, String(leak)).not.toMatch(leak); };
const submitted = (page: Page) => page.evaluate(() => (window as unknown as { __submitted?: { name: string; fields: Record<string, string> }[] }).__submitted ?? []);
const AXE_LOCALES = new Set(['en', 'fr', 'ar', 'ur', 'zh-Hans', 'de']);

for (const row of rows) {
  test.describe(`translation governance [${row.locale}]`, () => {
    test(`notice: ${row.applies ? 'shown, non-modal, dismissible' : 'not shown for an existing language'} (${row.dir})`, async ({ page }) => {
      await page.goto(url(row.locale, 'view=notice'));
      expect(await page.evaluate(() => document.documentElement.dir)).toBe(row.dir);
      const notice = page.getByTestId('translation-notice');
      if (!row.applies) { await page.waitForTimeout(200); await expect(notice).toHaveCount(0); return; }
      await expect(notice).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: row.title })).toBeVisible();
      await expect(notice.getByText(row.body)).toBeVisible();
      await expect(notice.locator('select, [role="combobox"], input[type="search"]').first()).toBeVisible(); // another language is on offer
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
      await page.getByRole('button', { name: row.understood, exact: true }).click();
      await expect(notice).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as { __acks?: string[] }).__acks)).toEqual(['/fixture']);
      await page.reload();
      await page.waitForTimeout(200);
      await expect(page.getByTestId('translation-notice')).toHaveCount(0); // remembered
    });

    test('readiness table: 12 languages, the honest class, no overflow', async ({ page }) => {
      await page.goto(url(row.locale, 'view=table'));
      await expect(page.getByRole('columnheader', { name: row.colClass })).toBeVisible();
      await expect(page.getByRole('row')).toHaveCount(13);
      await expect(page.getByText(row.classLabel)).toHaveCount(12);
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
    });

    test('forms: propose submits exactly its fields; a transition shows translated status and the release reference only for a release', async ({ page }) => {
      await page.goto(url(row.locale, 'view=create'));
      await expect(page.getByRole('heading', { name: row.createTitle })).toBeVisible();
      await expect(page.getByRole('button', { name: row.createSubmit, exact: true })).toBeDisabled();
      await page.locator('select[name="locale"]').selectOption('de');
      await page.locator('input[name="translationKey"]').fill('common.reportIssue.title');
      await page.locator('textarea[name="proposedText"]').fill('Ein Problem melden');
      await page.getByRole('button', { name: row.createSubmit, exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: row.saved })).toBeVisible();
      expect((await submitted(page))[0]).toEqual({ name: 'create', fields: { locale: 'de', translationKey: 'common.reportIssue.title', proposedText: 'Ein Problem melden' } });
      await page.goto(url(row.locale, 'view=transition'));
      await expect(page.locator('input[name="releaseReference"]')).toHaveCount(0);
      await page.locator('select[name="to"]').selectOption('VALIDATION');
      await expect(page.locator('select[name="to"] option', { hasText: row.validation })).toHaveCount(1);
      await page.getByRole('button', { name: row.submit, exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: row.saved })).toBeVisible();
      await page.goto(url(row.locale, 'view=release'));
      await page.locator('select[name="to"]').selectOption('RELEASED');
      await expect(page.locator('input[name="releaseReference"]')).toBeVisible();
      expect(await noOverflow(page)).toBe(true);
      await noInternals(page);
    });

    test('forms: an administrator-only refusal is shown as one translated message', async ({ page }) => {
      await page.goto(url(row.locale, 'view=transition&mode=admin-only'));
      await page.locator('select[name="to"]').selectOption('VALIDATION');
      await page.getByRole('button', { name: row.submit, exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: row.errAdmin })).toBeVisible();
    });

    if (AXE_LOCALES.has(row.locale)) {
      for (const scheme of ['light', 'dark'] as const) {
        for (const view of ['notice', 'table', 'create'] as const) {
          test(`axe WCAG 2.2 AA, ${view}, ${scheme === 'light' ? 'Day' : 'Night'}`, async ({ page }) => {
            await page.emulateMedia({ colorScheme: scheme });
            await page.goto(url(row.locale, `view=${view}`));
            await page.waitForTimeout(150);
            const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
            expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
          });
        }
      }
    }
  });
}
