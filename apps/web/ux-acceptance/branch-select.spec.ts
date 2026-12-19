import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { collapseDevelopmentChrome, measureSettled, safeGoto } from './helpers';
import { signUpBusinessOwner, skipProgrammeSetup } from '../e2e/helpers/signup';
import { measure } from './measure';

/**
 * GLOBAL-UX-02-OD-03: the Business Overview branch filter is a searchable selector. With two branches the owner types to filter,
 * picks one, applies the filter (a plain GET form) and the page reports the active branch. Layout is measured at phone and desktop widths.
 */
const OUT = process.env.UX_OUT ?? path.resolve(__dirname, '../test-results/ux');
const API = 'http://localhost:8787/api/v1';
const PASSWORD = 'a-strong-test-password';

test('overview branch filter: type to search, choose, apply', async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const unique = Date.now();
  await collapseDevelopmentChrome(page);
  await signUpBusinessOwner(page, { fullName: 'UX Branch Owner', email: `ux-branch-${unique}@example.test`, password: PASSWORD });
  await page.getByLabel('Business name').fill(`UX Branch Business ${unique}`);
  await page.getByRole('button', { name: 'Create business' }).click();
  await skipProgrammeSetup(page);
  const access = (await page.context().cookies('http://localhost:3000')).find((c) => c.name === 'ff_access_token')?.value;
  const base = { authorization: `Bearer ${access}`, 'content-type': 'application/json' };
  const businesses = (await (await page.request.get(`${API}/businesses`, { headers: base })).json()) as { data: { id: string }[] };
  const biz = { ...base, 'x-business-id': businesses.data[0]!.id };
  for (const name of ['Kampala Central', 'Entebbe Road']) {
    const res = await page.request.post(`${API}/branches`, {
      headers: biz,
      data: { name, slug: `${name.toLowerCase().replace(/\s+/g, '-')}-${unique}`, timezone: 'Africa/Kampala' },
    });
    expect(res.ok(), `create ${name}: ${(await res.text()).slice(0, 160)}`).toBe(true);
  }
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await safeGoto(page, '/dashboard/overview');
    await collapseDevelopmentChrome(page);
    const box = page.getByRole('combobox', { name: 'Branch' });
    const list = page.getByRole('listbox', { name: 'Branch' });
    await expect(box).toBeVisible({ timeout: 30_000 });
    await expect(async () => {
      await box.click();
      await box.fill('ebb');
      await expect(list.getByRole('option')).toHaveCount(1, { timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await list.getByRole('option', { name: 'Entebbe Road' }).click();
    await page.getByRole('button', { name: 'Apply filter' }).click();
    await expect(page).toHaveURL(/branch=/);
    await expect(page.getByText(/Entebbe Road/).first()).toBeVisible();
    const m = await measureSettled(page, () => measure(page, '/dashboard/overview?branch', width, 'light'));
    expect(m.overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(0);
    expect(m.overlaps, `overlapping controls at ${width}px: ${m.overlapDetail.join('; ')}`).toBe(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="combobox"]')]
        .filter((e) => e.getClientRects().length > 0 && e.getBoundingClientRect().height < 43 && e.getBoundingClientRect().top < window.innerHeight)
        .map((e) => `${e.tagName.toLowerCase()}[${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 30) ?? ''}] ${Math.round(e.getBoundingClientRect().height)}px`),
    );
    expect(m.smallTargets, `targets under 44px at ${width}px: ${small.join('; ')}`).toBe(0);
  }
});
