import { test, expect } from '@playwright/test';

/**
 * TENTASHIP-UGS-02: the installed-app (PWA) path a new business or customer would use. Checks what each browser can check without installing
 * anything: the manifest the pages link to, its installable icons, the service worker and the offline page it keeps.
 */

test('the app is installable: manifest, icons, service worker and offline page', async ({ page, request, browserName }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href, 'pages link a manifest').toBeTruthy();

  const manifestResponse = await request.get(new URL(href!, page.url()).href);
  expect(manifestResponse.ok()).toBe(true);
  const manifest = (await manifestResponse.json()) as { name: string; start_url: string; display: string; icons: { src: string; sizes: string }[] };
  expect(manifest.name).toBe('Tentaship');
  expect(manifest.start_url).toBe('/');
  expect(manifest.display).toBe('standalone');
  for (const size of ['192x192', '512x512']) {
    const icon = manifest.icons.find((entry) => entry.sizes === size);
    expect(icon, `a ${size} icon`).toBeTruthy();
    const image = await request.get(new URL(icon!.src, page.url()).href);
    expect(image.ok()).toBe(true);
    expect(image.headers()['content-type']).toContain('image/png');
  }

  const offline = await request.get('/offline.html');
  expect(offline.ok()).toBe(true);

  const worker = await request.get('/sw.js');
  expect(worker.ok()).toBe(true);
  // Registration needs a secure context; localhost counts in every engine Playwright drives.
  const registered = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return 'unsupported';
    const registration = await Promise.race([
      navigator.serviceWorker.ready.then((r) => r.active?.scriptURL ?? 'no-active'),
      new Promise<string>((resolve) => setTimeout(() => resolve('timeout'), 20_000)),
    ]);
    return registration;
  });
  // Every engine under test supports service workers; a missing one is a failure, not a skip.
  expect(registered, `service worker in ${browserName}`).toMatch(/\/sw\.js$/);
});
