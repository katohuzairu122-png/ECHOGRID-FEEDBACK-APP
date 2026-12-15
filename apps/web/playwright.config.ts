import { defineConfig, devices } from '@playwright/test';

/**
 * E2E layer: the only tier that exercises this app's async Server
 * Components, real Server Actions, and the actual BFF httpOnly-cookie flow
 * end to end -- none of which vitest.config.ts's jsdom layer can touch.
 *
 * Least likely of this project's test tiers to run cleanly out of the box,
 * same caveat apps/api's test:workers carries: `webServer` below starts
 * both dev servers automatically, but neither migrations nor
 * `pnpm db:seed` are run for you, and DATABASE_URL/Hyperdrive must already
 * point at a real, reachable Postgres. Unverified this session -- see
 * README's testing section before trusting it.
 */
export default defineConfig({
  testDir: './e2e',
  testIgnore: [
    '**/components/**', // Requires fixtures prepared by `pnpm test:components`.
    '**/i18n-global-activation.spec.ts', // Runs in the dedicated locale workflow with its disposable auth/mailbox fixture.
  ],
  fullyParallel: false, // signup/business/branch data isn't isolated per test yet
  workers: 1,
  timeout: 60_000,
  // Hosted CI shares one source address with every spec, so the API's per-minute rate limits (e.g. 10 authentication and 20 public requests) can
  // reject a request that has nothing to do with what a spec verifies. A rejected request creates nothing and the window clears within a minute,
  // so a failed spec is retried (twice) in CI only; a retried pass is reported as FLAKY by Playwright, never hidden. Local runs never retry.
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  webServer: [
    {
      // BCOMM-03: the disposable local API opens business publishing so My Posts can be exercised end to end. This is a local test-stack variable only.
      // OD-38: the production [vars] now enable every feature control (owner-authorized 2026-12-04), and `wrangler dev` reads them. The e2e suite's baseline is
      // the pre-activation state (Community, Badges, etc. closed), so each control is pinned to "false" here; deployed environments are unaffected.
      command: ['pnpm --filter @echo-grid-feedback/api exec wrangler dev --local --var NETWORK_BUSINESS_PUBLISHING_ENABLED:true --var ENVIRONMENT:development',
        '--var AUTOMATION_ENABLED:false --var B2B_RESEARCH_PUBLICATION_ENABLED:false --var BUSINESS_ASSETS_ENABLED:false '+
        '--var CARD_DESIGNS_ENABLED:false --var COMMUNICATIONS_ENABLED:false --var COMMUNITY_MEMBERSHIP_CLEARANCE_ENABLED:false '+
        '--var COMMUNITY_MEMBERSHIP_JOIN_ENABLED:false --var COMMUNITY_MEMBERSHIP_REJOIN_ENABLED:false --var COMMUNITY_MEMBERSHIP_RESTORE_ENABLED:false '+
        '--var CRM_DIRECTORY_ENABLED:false --var CUSTOMER_DELETION_ENABLED:false --var CUSTOMER_INTELLIGENCE_ENABLED:false '+
        '--var CUSTOMER_LEGACY_UPGRADE_ENABLED:false --var CUSTOMER_RECOVERY_ENABLED:false --var ENTITLEMENT_ENFORCEMENT_ENABLED:false '+
        '--var INTEGRATIONS_ENABLED:false --var KIOSK_ENABLED:false --var LOYALTY_ANALYTICS_ENABLED:false '+
        '--var LOYALTY_PROMOTIONS_ENABLED:false --var NETWORK_BUSINESS_DISTRIBUTION_ENABLED:false --var NETWORK_FEED_ENABLED:false '+
        '--var TENTASHIP_BADGES_ENABLED:false --var TENTASHIP_DROPS_ENABLED:false --var TENTASHIP_SHUFFLE_ENABLED:false '+
        '--var VERIFICATION_EVIDENCE_ENABLED:false'].join(' '),
      url: 'http://localhost:8787/health',
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: 'pnpm dev',
      url: 'http://localhost:3000',
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

