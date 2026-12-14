import { defineConfig } from '@playwright/test';
import base from './playwright.customer-auth-r5.config';

export default defineConfig({
  ...base,
  testMatch: ['i18n-global-activation.spec.ts'],
  timeout: 360_000,
  use: { ...base.use, serviceWorkers: 'block', video: 'off' },
});
