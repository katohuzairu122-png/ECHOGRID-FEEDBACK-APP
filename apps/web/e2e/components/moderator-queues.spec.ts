import { test, expect, type Page } from '@playwright/test';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Real-Chromium acceptance of the platform moderator queues (COMMUNITY-SCREEN-WEB-03): reports and appeals, desktop and mobile. Static pages rendered by
 * render-moderator-fixtures.vitest.ts; no server, API or database. English LTR and Arabic RTL.
 */
const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/moderator-queue-fixtures');
async function open(page: Page, name: string) { await page.goto(pathToFileURL(path.join(FIXTURE_DIR, `${name}.html`)).href); await page.evaluate(() => document.fonts.ready); }
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);

test('reports queue: groups, urgency, labelled controls, no overflow', async ({ page }) => {
  await open(page, 'reports');
  expect(await noOverflow(page)).toBe(true);
  await expect(page.getByTestId('report-group')).toHaveCount(3);
  await expect(page.locator('[data-testid="report-group"][data-urgent="true"]')).toHaveCount(2);
  await expect(page.getByTestId('report-group').first()).toContainText('Scam, Spam, Threat');
  // "Hide pending review" is offered only for an urgent report that is not already hidden
  await expect(page.getByRole('button', { name: 'Hide pending review' })).toHaveCount(1);
  for (const name of ['Re-screen with current policy', 'Dismiss reports', 'Confirm violation and remove']) await expect(page.getByRole('button', { name })).toHaveCount(3);
  // every form control has an accessible name
  for (const el of await page.locator('input:not([type=hidden]), select, textarea').all()) {
    const named = await el.evaluate((n) => !!((n as HTMLInputElement).labels?.length || n.getAttribute('aria-label') || n.closest('label')));
    expect(named, 'form control has a label').toBe(true);
  }
  // the page never shows a reporter or post text
  expect((await page.locator('main').innerText()).toLowerCase()).not.toMatch(/reporter:|reported by|post text/);
});

test('appeals queue: statement, reviewer role, decision fieldset, bidirectional text, no overflow', async ({ page }) => {
  await open(page, 'appeals');
  expect(await noOverflow(page)).toBe(true);
  await expect(page.getByTestId('appeal-row')).toHaveCount(2);
  await expect(page.getByRole('group', { name: 'Decision' })).toHaveCount(2);
  await expect(page.getByRole('radio')).toHaveCount(6);
  await expect(page.getByTestId('appeal-row').nth(1)).toContainText('Reviewer needed: administrator');
  await expect(page.getByRole('button', { name: 'Record decision' })).toHaveCount(2);
  // the long statement wraps inside the card instead of widening the page
  const card = await page.getByTestId('appeal-row').first().boundingBox();
  const viewport = page.viewportSize()!;
  expect(card!.x + card!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(await page.locator('blockquote').nth(1).getAttribute('dir')).toBe('auto');
});

test('empty queues say so plainly', async ({ page }) => {
  await open(page, 'reports-empty');
  await expect(page.getByTestId('reports-empty')).toHaveText('There are no open reports.');
  await open(page, 'appeals-empty');
  await expect(page.getByTestId('appeals-empty')).toHaveText('There are no open appeals.');
});


test('Arabic appeals keep translated action labels and valid form values without overflow', async ({ page }) => {
  await open(page, 'appeals-ar');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.getByRole('button', { name: 'تسجيل القرار' })).toHaveCount(2);
  await expect(page.getByRole('radio', { name: 'تأييد القرار' }).first()).toHaveAttribute('value', 'upheld');
  await expect(page.locator('blockquote').first()).toHaveAttribute('dir', 'auto');
  expect(await noOverflow(page)).toBe(true);
});
