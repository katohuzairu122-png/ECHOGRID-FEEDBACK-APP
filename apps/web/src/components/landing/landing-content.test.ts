import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SUPPORTED_LOCALES } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '@/i18n/load-messages';

function messageKeys(value: unknown, prefix = ''): string[] {
  if (typeof value === 'string') return [prefix];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value)
    .flatMap(([key, child]) => messageKeys(child, prefix ? `${prefix}.${key}` : key))
    .sort();
}

describe('public landing content', () => {
  it('COM-ACQ-01: the public landing page shows no subscription pricing, plan comparison or billing allowances', async () => {
    const page = readFileSync(resolve(process.cwd(), 'src/app/page.tsx'), 'utf8');
    expect(page).not.toMatch(/id="pricing"|LANDING_PLANS|#pricing|pricing\./);
    for (const locale of SUPPORTED_LOCALES) {
      const marketing = (((await loadMessages(locale)).landing as { marketing: Record<string, unknown> }).marketing);
      expect(marketing).not.toHaveProperty('pricing');
      expect(marketing.nav).not.toHaveProperty('pricing');
      expect(marketing.stats).not.toHaveProperty('plans');
      expect(JSON.stringify(marketing)).not.toMatch(/eligible plans|\$\d|\/ month|monthly subscription/i);
    }
  });

  it.each(SUPPORTED_LOCALES)('provides every marketing message in %s', async (locale) => {
    const english = await loadMessages('en');
    const localized = await loadMessages(locale);
    const canonical = (english.landing as { marketing: unknown }).marketing;
    const translated = (localized.landing as { marketing: unknown }).marketing;
    expect(messageKeys(translated)).toEqual(messageKeys(canonical));
    expect(JSON.stringify(translated)).not.toMatch(/""/);
  });
});
