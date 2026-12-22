import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';

/** Renders the CONTAINED components to static HTML fixtures for the real-Chromium spec (see playwright.components.config.ts). Not part of `pnpm test`. */
export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: { environment: 'node', include: ['e2e/components/render-fixtures.vitest.ts', 'e2e/components/render-community-fixtures.vitest.ts', 'e2e/components/render-moderator-fixtures.vitest.ts', 'e2e/components/render-support-fixtures.vitest.ts', 'e2e/components/render-profile-fixtures.vitest.ts', 'e2e/components/render-discovery-fixtures.vitest.ts', 'e2e/components/render-quality-fixtures.vitest.ts', 'e2e/components/render-translation-fixtures.vitest.ts', 'e2e/components/render-cashier-report-fixtures.vitest.ts', 'e2e/components/render-nav-fixtures.vitest.ts', 'e2e/components/render-survey-formats-fixtures.vitest.ts'], testTimeout: 60000 },
});
