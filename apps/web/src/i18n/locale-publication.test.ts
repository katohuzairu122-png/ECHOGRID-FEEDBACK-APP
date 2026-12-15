import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BATCH_2_DRAFT_LOCALES,
  EXISTING_UI_LOCALES,
  HISTORICAL_LOCALE_ALIASES,
  isOwnerActivatedUnreviewed,
  isRegisteredLocale,
  LOCALE_REGISTRY,
  type PriorityLocale,
  REGISTERED_LOCALES,
  SUPPORTED_LOCALES,
  localeSchema,
  resolveSupportedLocale,
  searchSupportedLocales,
  textDirection,
} from '@echo-grid-feedback/shared-types';

const root = join(__dirname, '../../messages');

describe('I18N-GLOBAL locale publication gate', () => {
  it('registers the exact forty canonical Owner-approved languages with script and fallback metadata', () => {
    expect([...REGISTERED_LOCALES].sort()).toEqual(
      'en ar fr es de it pt nl pl ro ru uk el sv nb da fi cs hu hi ur bn ta ne si zh-Hans zh-Hant ja ko id ms th vi fil sw lg ha yo am tr'.split(' ').sort(),
    );
    for (const tag of REGISTERED_LOCALES) {
      const entry = LOCALE_REGISTRY[tag];
      expect(Intl.getCanonicalLocales(tag)).toEqual([tag]);
      expect(Intl.getCanonicalLocales(entry.formattingLocale)).toHaveLength(1);
      expect(entry.englishName).toBeTruthy();
      expect(entry.nativeName).toBeTruthy();
      expect(entry.script).toMatch(/^[A-Z][a-z]{3}$/);
      expect(entry.fontRequirement).toBeTruthy();
      expect(localeSchema.safeParse(entry.fallbackLocale).success).toBe(true);
    }
  });

  it('keeps the four existing languages selectable without bundles for inactive locales', () => {
    expect(SUPPORTED_LOCALES.slice(0, EXISTING_UI_LOCALES.length)).toEqual(EXISTING_UI_LOCALES);
    expect(readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort())
      .toEqual([...EXISTING_UI_LOCALES].sort());
    const drafting: ReadonlySet<string> = new Set(BATCH_2_DRAFT_LOCALES);
    for (const tag of REGISTERED_LOCALES) {
      expect(localeSchema.safeParse(tag).success).toBe(LOCALE_REGISTRY[tag].available);
      expect(LOCALE_REGISTRY[tag].readiness).toBe(
        LOCALE_REGISTRY[tag].available ? drafting.has(tag) ? (isOwnerActivatedUnreviewed(tag as PriorityLocale) ? 'owner-activated-unreviewed' : 'approved') : 'existing' : drafting.has(tag) ? 'translation-in-development' : 'registered',
      );
    }
  });

  it('never normalizes historical, unsupported or unsafe values into an available language except the default fallback', () => {
    expect(HISTORICAL_LOCALE_ALIASES).toEqual({ tl: 'fil', zh: 'zh-Hans' });
    for (const tag of ['tl', 'zh', 'ja', '../ar', '__proto__', 'constructor', 'AR']) {
      expect(localeSchema.safeParse(tag).success).toBe(false);
      expect(resolveSupportedLocale(tag)).toBe('en');
    }
    expect(isRegisteredLocale('constructor')).toBe(false);
    expect(isRegisteredLocale('ur')).toBe(true);
  });

  it('marks Arabic and Urdu RTL without bypassing release approval', () => {
    expect(REGISTERED_LOCALES.filter((tag) => textDirection(tag) === 'rtl').sort()).toEqual(['ar', 'ur']);
    expect(textDirection(null)).toBe('ltr');
    expect(localeSchema.safeParse('ur').success).toBe(LOCALE_REGISTRY.ur.available);
  });

  it('searches native names, English names and codes without offering inactive languages', () => {
    expect(searchSupportedLocales('espanol')).toEqual(['es']);
    expect(searchSupportedLocales('French')).toEqual(['fr']);
    expect(searchSupportedLocales('العربية')).toEqual(['ar']);
    expect(searchSupportedLocales('zh-Hans')).toEqual(LOCALE_REGISTRY['zh-Hans'].available ? ['zh-Hans'] : []);
    expect(searchSupportedLocales('')).toEqual(SUPPORTED_LOCALES);
  });
});
