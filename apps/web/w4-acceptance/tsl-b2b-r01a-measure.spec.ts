import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import authEn from '../messages/en/auth.json';

/**
 * TSL-UX-B2B-R01A measurement (W4 local stack only, synthetic owner created by tsl-b2b-r01a.spec.ts): API requests and wall-clock time for a full
 * load of the Business Network entry, so the same script can be run against the previous and the new build. Reads only; writes nothing.
 */
const sql = (query: string) => execFileSync('psql', ['-X', '-qAt', '-h', '127.0.0.1', '-U', 'echogrid', '-d', 'echogrid_w4_test', '-c', query], { encoding: 'utf8', env: { ...process.env, PGPASSWORD: 'echogrid' } }).trim();
const budget = async () => ((await (await fetch('http://127.0.0.1:8788/__w4/budget')).json()) as { recent: number }).recent;

test.skip(!process.env.R01A_MEASURE, 'Manual measurement (set R01A_MEASURE=1 after tsl-b2b-r01a.spec.ts has created its synthetic owner); never part of CI.');

test('full-load cost of /dashboard/network', async ({ page }) => {
  test.setTimeout(300_000);
  const email = sql(`SELECT email FROM users WHERE email LIKE 'w4n-%@example.test' ORDER BY created_at DESC LIMIT 1`);
  expect(email).not.toBe('');
  await page.goto('/login?role=business');
  await page.getByLabel(authEn.login.emailLabel, { exact: true }).fill(email);
  await page.getByLabel(authEn.login.passwordLabel, { exact: true }).fill('a-strong-test-password');
  await page.getByRole('button', { name: authEn.login.submit, exact: true }).click();
  await page.waitForURL(/\/dashboard/);
  await page.waitForLoadState('networkidle');
  const rows: string[] = [];
  for (let run = 1; run <= 3; run += 1) {
    for (let i = 0; i < 90 && (await budget()) > 2; i += 1) await page.waitForTimeout(1000);
    const before = await budget();
    const started = Date.now();
    await page.goto('/dashboard/network', { waitUntil: 'networkidle' });
    const elapsed = Date.now() - started;
    const nav = await page.evaluate(() => { const e = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming; return { ttfb: Math.round(e.responseStart), dcl: Math.round(e.domContentLoadedEventEnd) }; });
    rows.push(`run ${run}: ${(await budget()) - before} API requests, TTFB ${nav.ttfb} ms, DOMContentLoaded ${nav.dcl} ms, networkidle ${elapsed} ms`);
  }
  console.log('R01A_MEASURE\n' + rows.join('\n'));
});
