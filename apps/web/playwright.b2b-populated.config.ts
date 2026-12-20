import { defineConfig, devices } from '@playwright/test';
import base from './playwright.ux-acceptance.config';

/**
 * B2B-EXT-11C: the populated Business Network acceptance in three engines. Enables the two B2B controls on the LOCAL disposable API only (they are
 * default-off everywhere else and are never set in deployed configuration). B2B_BROWSERS=chromium,firefox,webkit selects engines (default: all three).
 * The shared webServer entries are reused when already running and given a cold-start allowance that matches wrangler's local build.
 */
const known = { chromium: devices['Desktop Chrome'], firefox: devices['Desktop Firefox'], webkit: devices['Desktop Safari'] } as const;
const names = (process.env.B2B_BROWSERS ?? 'chromium,firefox,webkit').split(',').map((s) => s.trim()).filter((s): s is keyof typeof known => s in known);
const executablePath = process.env.UX_CHROMIUM_PATH;
const servers = (Array.isArray(base.webServer) ? base.webServer : []).map((s, i) => ({
  ...s, reuseExistingServer: true, timeout: 240_000,
  ...(i === 0 && typeof s.command === 'string' ? { command: `${s.command} --var B2B_CATALOGUE_ENABLED:true --var B2B_INQUIRIES_ENABLED:true` } : {}),
}));
export default defineConfig({
  ...base,
  testMatch: ['b2b-populated.spec.ts', 'b2b-network.spec.ts'],
  testIgnore: [],
  timeout: 900_000,
  webServer: servers,
  projects: names.map((name) => ({ name, use: { ...known[name], launchOptions: name === 'chromium' && executablePath ? { executablePath, args: ['--no-sandbox'] } : {} } })),
});
