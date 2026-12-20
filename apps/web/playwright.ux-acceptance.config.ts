import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * GLOBAL-UX-02L: authenticated browser acceptance against the REAL local stack (wrangler dev --local API + the Next.js web app) on a disposable, synthetic
 * database. Identities are created through the real sign-up and sign-in forms; no permission is bypassed. Refuses any database that is not the dedicated one.
 */
const database = new URL(process.env.DATABASE_URL ?? 'postgresql://localhost/unknown');
if (!['localhost', '127.0.0.1'].includes(database.hostname) || database.pathname !== '/echogrid_ux_test') {
  throw new Error('UX acceptance requires the disposable local echogrid_ux_test database.');
}
const executablePath = process.env.UX_CHROMIUM_PATH;
export default defineConfig({
  ...base,
  testDir: './ux-acceptance',
  // B2B-EXT-11: the Business Network specs need the two B2B controls on (default-off, never set in hosted config) and, for the populated one, the
  // API fixture; they run under playwright.b2b-populated.config.ts, which enables the controls on the disposable local API only.
  testIgnore: ['**/b2b-network.spec.ts', '**/b2b-populated.spec.ts'],
  timeout: 480_000,
  retries: 0,
  reporter: [['list']],
  use: { ...base.use, trace: 'off', screenshot: 'off', ...(executablePath ? { launchOptions: { executablePath, args: ['--no-sandbox'] } } : {}) },
  webServer: (Array.isArray(base.webServer) ? base.webServer : []).map((s) => ({ ...s, reuseExistingServer: false })),
});
