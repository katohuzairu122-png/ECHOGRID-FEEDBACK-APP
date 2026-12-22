import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * TENTASHIP-UGS-02: the guidance browser suite in more browsers. Same disposable local stack and feature pins as the default configuration
 * (its webServer entries are reused unchanged); only the browsers differ.
 * UGS_BROWSERS selects projects (CI: all five). Locally the default is Chromium only, because the other engines need their own download.
 */
const known = {
  chromium: devices['Desktop Chrome'],
  firefox: devices['Desktop Firefox'],
  webkit: devices['Desktop Safari'],
  'mobile-chrome': devices['Pixel 7'],
  'mobile-safari': devices['iPhone 14'],
} as const;
const browsers = (process.env.UGS_BROWSERS ?? 'chromium').split(',').map((b) => b.trim()).filter(Boolean);
for (const b of browsers) if (!(b in known)) throw new Error('Unknown UGS browser: ' + b);

export default defineConfig({
  ...base,
  testIgnore: [],
  testMatch: ['guidance.spec.ts', 'guidance-ugs02.spec.ts', 'guidance-pwa.spec.ts'],
  timeout: 120_000,
  projects: browsers.map((name) => ({ name, use: { ...known[name as keyof typeof known] } })),
});
