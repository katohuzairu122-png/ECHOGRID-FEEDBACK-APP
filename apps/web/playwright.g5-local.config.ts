import base from './playwright.components.config';
import { defineConfig, devices } from '@playwright/test';
const exe = process.env.G5_CHROMIUM ?? '/opt/pw-browsers/chromium';
export default defineConfig({ ...base, projects: [
  { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, launchOptions: { executablePath: exe, args: ['--no-sandbox'] } } },
  { name: 'mobile', use: { ...devices['Pixel 7'], launchOptions: { executablePath: exe, args: ['--no-sandbox'] } } },
] });
