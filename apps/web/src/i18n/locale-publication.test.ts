import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APPROVED_ADDITIONAL_LOCALES,
  APPROVED_ADDITIONAL_LOCALE_LABELS,
  SUPPORTED_LOCALES,
  isRtlLocale,
  localeSchema,
  textDirection,
} from '@echo-grid-feedback/shared-types';

/**
 * I18N-D01 publication gate. The twelve approved additional languages are a roadmap, not yet published: none may be
 * accepted by the contract, and none may exist as a partial messages/<locale> directory. A language moves into
 * SUPPORTED_LOCALES only with a complete message set (locale-parity.test.ts then enforces key and ICU-argument parity).
 */
const root = join(__dirname, '../../messages');

describe('locale publication gate (I18N-D01)', () => {
  it('lists exactly the twelve Owner-approved languages, each with a native label', () => {
    expect([...APPROVED_ADDITIONAL_LOCALES].sort()).toEqual(['de', 'ha', 'hi', 'it', 'lg', 'pt', 'sw', 'tl', 'tr', 'ur', 'yo', 'zh']);
    for (const l of APPROVED_ADDITIONAL_LOCALES) expect(APPROVED_ADDITIONAL_LOCALE_LABELS[l]).toBeTruthy();
  });

  it('keeps unpublished languages out of the contract (rejected until published)', () => {
    for (const l of APPROVED_ADDITIONAL_LOCALES) {
      const published = (SUPPORTED_LOCALES as readonly string[]).includes(l);
      expect(localeSchema.safeParse(l).success).toBe(published);
    }
  });

  it('never ships a partial translation directory for an unpublished language', () => {
    const dirs = readdirSync(root);
    for (const l of APPROVED_ADDITIONAL_LOCALES) {
      if (!(SUPPORTED_LOCALES as readonly string[]).includes(l)) expect(existsSync(join(root, l)) ? dirs : []).not.toContain(l);
    }
  });

  it('every published language has a message directory', () => {
    for (const l of SUPPORTED_LOCALES) expect(existsSync(join(root, l))).toBe(true);
  });

  it('treats Arabic and Urdu as right-to-left and everything else as left-to-right', () => {
    expect(isRtlLocale('ar')).toBe(true);
    expect(isRtlLocale('ur')).toBe(true);
    expect(textDirection('ur')).toBe('rtl');
    for (const l of ['en', 'es', 'fr', 'sw', 'hi', 'zh']) expect(textDirection(l)).toBe('ltr');
    expect(textDirection(null)).toBe('ltr');
  });
});
