import { defineConfig, devices } from '@playwright/test';
import w4 from './playwright.w4.config';

/**
 * D12-TRANSITION-FINAL-R02 (Phase D): the W4 local stack reached over HTTPS (disposable self-signed certificate, see w4-acceptance/tls-front.mjs) in Chromium, Firefox and
 * WebKit, with the transition runtime and a test-only second-factor key switched on for the disposable local API ONLY. Deployed environments are unaffected.
 */
const servers = Array.isArray(w4.webServer) ? w4.webServer : [];
const withControls = servers.map((s) => ('command' in s && String(s.command).includes('wrangler dev')
  ? { ...s, command: `${String(s.command)} --var LOYALTY_TRANSITIONS_ENABLED:true --var MFA_ENCRYPTION_KEY:w4-local-mfa-key-0123456789` } : s));
export default defineConfig({
  ...w4,
  workers: 1,
  testIgnore: [],
  use: { ...w4.use, baseURL: 'https://localhost:3443', ignoreHTTPSErrors: true, trace: 'off' },
  webServer: [...withControls, { command: 'node w4-acceptance/tls-front.mjs 3443 3000', url: 'https://localhost:3443/__tls-front/health', ignoreHTTPSErrors: true, reuseExistingServer: false, timeout: 30_000 }],
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], ...(process.env.W4_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.W4_CHROMIUM_PATH, args: ['--no-sandbox'] } } : {}) } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
