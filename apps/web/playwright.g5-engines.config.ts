import base from './playwright.components.config';
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({ ...base, projects: [
  { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1280, height: 800 } } },
  { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } } },
] });
