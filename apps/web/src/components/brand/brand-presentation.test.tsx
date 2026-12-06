import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@echo-grid-feedback/shared-types';
import { Logo } from './logo';
import { cashierManifest } from '@/lib/cashier/manifest';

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

  it.each(SUPPORTED_LOCALES)('uses the same brand in active %s locales', (locale) => {
    for (const file of ['common', 'cashier', 'dashboard', 'businessCommunity', 'b2b']) {
      const catalog = read(`messages/${locale}/${file}.json`);
      expect(catalog, `${locale}/${file}`).not.toMatch(oldBrand);
    }
    expect(JSON.parse(read(`messages/${locale}/common.json`)).appName).toBe('Tentaship');
    expect(JSON.parse(read(`messages/${locale}/cashier.json`)).brand).toContain('Tentaship');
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
    expect(read('public/sw.js')).toContain("'echo-grid-shell-v2'");
    expect(read('public/sw.js')).toContain('Offline · Tentaship');
  });
});
