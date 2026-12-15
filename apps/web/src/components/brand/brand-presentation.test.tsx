import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@echo-grid-feedback/shared-types';
import { Logo } from './logo';
import { cashierManifest } from '@/lib/cashier/manifest';
import { loadMessages } from '@/i18n/load-messages';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const oldBrand = /\becho[\s_-]*grid\b/i;

describe('BRAND-01A presentation', () => {
  it('renders the full indivisible wordmark, approved tagline and unchanged mark geometry', () => {
    const { container } = render(<Logo variant="full" />);
    expect(container.textContent).toContain('Tentaship');
    expect(container.textContent).not.toContain('Tenta ship');
    expect(screen.getByText('One account. Every loyalty.')).toBeVisible();
    const mark = container.querySelector('svg');
    expect(mark).toHaveAttribute('viewBox', '0 0 40 40');
    expect(mark?.querySelectorAll('circle')).toHaveLength(5);
  });

  it.each(SUPPORTED_LOCALES)('uses the same brand in active %s locales', async (locale) => {
    // Active draft locales have no messages/<locale>/ files; they are composed at
    // runtime, so check the catalogue exactly as the app loads it.
    const messages = (await loadMessages(locale)) as Record<string, Record<string, unknown>>;
    for (const file of ['common', 'cashier', 'dashboard', 'businessCommunity', 'b2b']) {
      expect(JSON.stringify(messages[file]), `${locale}/${file}`).not.toMatch(oldBrand);
    }
    expect(messages.common?.appName).toBe('Tentaship');
    expect(String(messages.cashier?.brand)).toContain('Tentaship');
  });

  it('rebrands the install and offline copy without changing the installed app identity', () => {
    expect(cashierManifest()).toMatchObject({
      name: 'Tentaship Cashier',
      short_name: 'Tentaship',
      id: '/cashier',
      scope: '/cashier/',
      start_url: '/cashier/',
    });
    expect(read('public/offline.html')).toContain('Tentaship');
    expect(read('public/offline.html')).not.toMatch(oldBrand);
    expect(read('public/sw.js')).toContain("'echo-grid-shell-v3'");
    expect(read('public/sw.js')).toContain('Offline · Tentaship');
  });
});
