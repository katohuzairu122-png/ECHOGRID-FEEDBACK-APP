import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
// ADMIN-UX-01K acceptance: measurements and before/after screenshots on the disposable PCC fixture (same guards as playwright.pcc.config.ts).
const base = 'http://localhost:3000', api = 'http://127.0.0.1:8796';
const key = process.env.PCC_BROWSER_FIXTURE_KEY ?? '';
const out = process.env.ADMIN_UX_OUT ?? 'test-results/admin-ux';
const WIDTHS = (process.env.ADMIN_UX_WIDTHS ?? '320,360,375,390,412,768,1024,1280,1440,1920').split(',').map(Number);
const PAGES = process.env.ADMIN_UX_PAGES ? process.env.ADMIN_UX_PAGES.split(',') : ['/platform', '/platform/businesses', '/platform/customers', '/platform/customers/reports', '/platform/audit-log', '/platform/billing'];
test.skip(process.env.PCC_BROWSER_TEST_ONLY !== 'true', 'Dedicated disposable PCC fixture only');

async function metrics(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const header = [...document.querySelectorAll('header')].map((h) => h.getBoundingClientRect()).find((r) => r.height > 0);
    const wide: string[] = [];
    document.querySelectorAll('body *').forEach((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      if (r.width > 0 && r.right > doc.clientWidth + 1) wide.push(`${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 60)}`);
    });
    const small = [...document.querySelectorAll('a, button, summary, select, input')].filter((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      return r.width > 0 && r.height > 0 && (r.height < 43.5 || r.width < 43.5) && getComputedStyle(el).visibility !== 'hidden';
    }).length;
    // Overlapping interactive controls: any two visible, non-nested controls whose boxes intersect by more than 2 px in both axes.
    const ctrls = [...document.querySelectorAll('a[href], button, summary, select, input:not([type=hidden])')].map((el) => ({ el, r: (el as HTMLElement).getBoundingClientRect() })).filter(({ el, r }) => r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.sr-only'));
    const layer = (el: Element) => { for (let n: Element | null = el; n; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === 'fixed' || p === 'sticky') return n; } return null; };
    let overlaps = 0;
    const pairs: string[] = [];
    const desc = (el: Element) => `${el.tagName.toLowerCase()}[${(el.getAttribute('href') ?? el.textContent ?? '').trim().slice(0, 24)}]@${Math.round((el as HTMLElement).getBoundingClientRect().left)},${Math.round((el as HTMLElement).getBoundingClientRect().top)}`;
    for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
      const a = ctrls[i]!, b = ctrls[j]!;
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // Scrolling content passes beneath fixed or sticky chrome by design; compare controls only within the same layer.
      if (layer(a.el) !== layer(b.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 2 && h > 2) { overlaps++; if (pairs.length < 4) pairs.push(`${desc(a.el)} x ${desc(b.el)}`); }
    }
    return {
      overlaps, pairs, overflow: doc.scrollWidth - doc.clientWidth, wide: wide.slice(0, 6), toolbarHeight: header ? Math.round(header.height) : null,
      scrollHeight: doc.scrollHeight, viewport: window.innerHeight, h1: document.querySelectorAll('h1').length,
      bordered: document.querySelectorAll('[class*="border"][class*="rounded"]').length, smallTargets: small,
      h1Size: (() => { const h = document.querySelector('h1'); return h ? parseFloat(getComputedStyle(h).fontSize) : null; })(),
    };
  });
}

test('administration interface measurements and screenshots', async ({ browser, request }) => {
  test.setTimeout(2_400_000);
  mkdirSync(out, { recursive: true });
  const res = await request.get(api + '/__test/identities', { headers: { Authorization: 'Bearer ' + key }, timeout: 20000 });
  const { tokens } = (await res.json()) as { tokens: Record<string, string> };
  const rows: unknown[] = [];
  for (const scheme of (process.env.ADMIN_UX_SCHEMES ?? 'light,dark').split(',') as ('light' | 'dark')[]) {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ baseURL: base, serviceWorkers: 'block', viewport: { width, height: 800 }, colorScheme: scheme });
      try {
        context.setDefaultNavigationTimeout(60000);
        const cookie = { url: base, httpOnly: true, sameSite: 'Lax' as const };
        await context.addCookies([{ ...cookie, name: 'ff_access_token', value: tokens.admin! }, { ...cookie, name: 'ff_refresh_token', value: 'synthetic-presence-only-no-refresh' }]);
        const page = await context.newPage();
        for (const href of PAGES) {
          await page.goto(href, { waitUntil: 'domcontentloaded' });
          await page.locator('h1').first().waitFor({ timeout: 15000 }).catch(() => undefined);
          const m = await metrics(page);
          rows.push({ scheme, width, href, ...m });
          if (href === '/platform' || href === '/platform/customers/reports') await page.screenshot({ path: `${out}/${scheme}-${width}-${href.replace(/\W+/g, '_')}.png` });
        }
      } finally { await context.close(); }
    }
  }
  writeFileSync(`${out}/metrics.json`, JSON.stringify(rows, null, 1));
  const bad = (rows as { overflow: number; overlaps: number; width: number; href: string; scheme: string; wide: string[] }[]).filter((r) => r.overflow > 1 || r.overlaps > 0);
  expect(bad, JSON.stringify(bad.slice(0, 3))).toEqual([]);
});
