import { test, expect } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * HFR-11 PWA acceptance in a real browser: the production service worker (apps/web/public/sw.js) and offline shell served by a tiny static server. Proves the
 * worker installs and activates, caches ONLY the static offline shell (never an API or page response), answers an offline page navigation with the shell
 * in English and, with the locale cookie, Arabic right-to-left, leaves non-navigation requests untouched, and the shell fits from 320 to 1920 px.
 */
const PUBLIC_DIR = path.resolve(__dirname, '../../public');
let server: Server;
let origin = '';
let apiHits = 0;

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const url = (req.url ?? '/').split('?')[0]!;
    if (url === '/sw.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'service-worker-allowed': '/' }); res.end(readFileSync(path.join(PUBLIC_DIR, 'sw.js'))); return; }
    if (url === '/offline.html') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(readFileSync(path.join(PUBLIC_DIR, 'offline.html'))); return; }
    if (url === '/api/ping') { apiHits += 1; res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end('{"n":' + apiHits + '}'); return; }
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>App</title></head><body><h1 id="app">App page</h1></body></html>');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
test.afterAll(async () => { await new Promise((resolve) => server.close(resolve)); });

const ready = async (page: import('@playwright/test').Page) => {
  await page.goto(`${origin}/`);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
  });
  // The worker claims the page on activation.
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
};

test('installs, caches only the offline shell, and never an API or page response', async ({ page }) => {
  await ready(page);
  const cached = await page.evaluate(async () => {
    await fetch('/api/ping');
    const out: Record<string, string[]> = {};
    for (const name of await caches.keys()) out[name] = (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname);
    return out;
  });
  expect(Object.values(cached).flat()).toEqual(['/offline.html']);
});

test('non-navigation requests pass straight through (offline API call fails, nothing stale is served)', async ({ page, context }) => {
  await ready(page);
  await page.evaluate(() => fetch('/api/ping').then((r) => r.json()));
  await context.setOffline(true);
  const outcome = await page.evaluate(() => fetch('/api/ping').then(() => 'served', () => 'failed'));
  expect(outcome).toBe('failed');
});

for (const [locale, dir] of [['en', 'ltr'], ['ar', 'rtl']] as const) {
  test(`offline page navigation shows the shell in ${locale} (${dir}) and fits 320 to 1920 px`, async ({ page, context }) => {
    await context.addCookies([{ name: 'ff_locale', value: locale, url: origin }]);
    await ready(page);
    await context.setOffline(true);
    await page.goto(`${origin}/dashboard`).catch(() => undefined);
    await expect(page.locator('[data-offline-heading]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(dir);
    expect(await page.evaluate(() => document.documentElement.lang)).toBe(locale);
    for (const width of [320, 375, 768, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `no overflow at ${width}px`).toBe(true);
    }
  });
}
