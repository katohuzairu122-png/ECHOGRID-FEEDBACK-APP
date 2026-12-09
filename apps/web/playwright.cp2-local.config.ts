import { defineConfig, devices } from '@playwright/test';

/**
 * CP2-04 local acceptance (NOT part of hosted CI): needs an already-running disposable stack, started by hand with the post-images control open:
 * API `wrangler dev --local --var NETWORK_BUSINESS_PUBLISHING_ENABLED:true --var NETWORK_FEED_ENABLED:true --var NETWORK_BUSINESS_DISTRIBUTION_ENABLED:true
 * --var COMMUNITY_POST_IMAGES_ENABLED:true`, web `pnpm dev`, and DATABASE_URL pointing at the same local database. See docs/architecture/builds/TENTASHIP/CP2_IMAGE_RELEASE_READINESS.md.
 */
export default defineConfig({
  testDir: './e2e-local',
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3000', trace: 'off', launchOptions: { ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}) } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
