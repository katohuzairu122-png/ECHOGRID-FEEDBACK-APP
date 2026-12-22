import { describe, it, expect } from 'vitest';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from '@echo-grid-feedback/shared-types';
import { loadMessages } from './load-messages';

const EXPECTED_NAMESPACES = [
  'common',
  'dashboard',
  'auth',
  'branches',
  'feedback',
  'loyalty',
  'analytics',
  'notifications',
  'platform',
  'landing',
  'messaging',
  'cashier',
  'businessCommunity',
  'b2b',
  'legal',
  'guidance',
];

/**
 * loadMessages dynamically imports every namespace's messages/<locale>/*.json
 * file (i18n & Multi-Currency Block 2). A missing file, a typo'd namespace
 * name, or invalid JSON in any of the 44 files this app now ships (11
 * namespaces x 4 locales) would only surface at request time in the real
 * app -- this exercises the exact same import path for every supported
 * locale up front, so a broken file fails a test instead of a page.
 */
describe('loadMessages', () => {
  it.each(SUPPORTED_LOCALES)('loads every expected namespace for locale "%s"', async (locale) => {
    const messages = await loadMessages(locale);

    for (const namespace of EXPECTED_NAMESPACES) {
      expect(messages).toHaveProperty(namespace);
      expect(typeof messages[namespace]).toBe('object');
      expect(messages[namespace]).not.toBeNull();
    }
  });

  it.each(SUPPORTED_LOCALES)(
    'includes analytics and billing display keys for "%s"',
    async (locale) => {
      const messages = await loadMessages(locale);
      for (const key of ['empty', 'ariaLabel', 'positive', 'neutral', 'negative']) {
        expect(messages.analytics).toHaveProperty(`page.chart.${key}`);
      }
      expect(messages.analytics).toHaveProperty('summariesList.unavailable');
      for (const key of ['starter', 'growth', 'enterprise']) {
        expect(messages.dashboard).toHaveProperty(`billing.plans.catalog.${key}.name`);
        expect(messages.dashboard).toHaveProperty(`billing.plans.catalog.${key}.description`);
      }
    },
  );

  it('returns no namespaces beyond the expected set', async () => {
    const messages = await loadMessages(DEFAULT_LOCALE);
    expect(Object.keys(messages).sort()).toEqual([...EXPECTED_NAMESPACES].sort());
  });
});

it.each(['ja', 'tl', '../ar', '__proto__'])('loads the English bundle for unavailable or invalid locale %s', async (locale) => {
  expect(await loadMessages(locale)).toEqual(await loadMessages('en'));
});
