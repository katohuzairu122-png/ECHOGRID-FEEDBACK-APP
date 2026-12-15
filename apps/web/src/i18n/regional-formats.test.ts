import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LOCALES } from '@echo-grid-feedback/shared-types';

/**
 * CCP-FINAL-07 (CONT-22): regional number, currency and date behaviour the screens rely on (they format through Intl with the business currency and timezone).
 * Kuwaiti dinar keeps its three decimals in every locale; zero-decimal currencies keep none; a date is shown in the BUSINESS timezone, not the browser's.
 */
const LOCALES = SUPPORTED_LOCALES;
// Normalise any native decimal digits (Arabic-Indic, Devanagari, Bengali, ...) to ASCII;
// locales such as bn correctly format with their own digits.
const NATIVE_ZEROS = [0x0660, 0x06f0, 0x0966, 0x09e6];
const digits = (s: string) =>
  s.replace(/\p{Nd}/gu, (d) => {
    const c = d.codePointAt(0)!;
    const zero = NATIVE_ZEROS.find((z) => c >= z && c <= z + 9);
    return zero === undefined ? d : String(c - zero);
  });

describe('currency fraction digits', () => {
  for (const locale of LOCALES) {
    it(`${locale}: KWD shows three decimals, JPY none, USD two`, () => {
      const kwd = new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' }).formatToParts(12.5);
      expect(digits(kwd.find((p) => p.type === 'fraction')!.value)).toBe('500');
      expect(new Intl.NumberFormat(locale, { style: 'currency', currency: 'JPY' }).formatToParts(12.5).some((p) => p.type === 'fraction')).toBe(false);
      expect(digits(new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' }).formatToParts(12.5).find((p) => p.type === 'fraction')!.value)).toBe('50');
    });
  }
  it('does not round a three-decimal amount away', () => {
    const out = digits(new Intl.NumberFormat('en', { style: 'currency', currency: 'KWD' }).format(1.235));
    expect(out).toMatch(/1\.235/);
  });
});

describe('dates in the business timezone', () => {
  const instant = new Date('2026-12-09T21:30:00Z'); // 00:30 on 10 Dec in Kuwait (UTC+3), still 9 Dec in UTC and New York
  const day = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant);
  it('the same instant is a different calendar day depending on the business timezone', () => {
    expect(day('Asia/Kuwait')).toBe('2026-12-10');
    expect(day('UTC')).toBe('2026-12-09');
    expect(day('America/New_York')).toBe('2026-12-09');
  });
  for (const locale of LOCALES) {
    it(`${locale}: formats a date in a requested timezone without throwing`, () => {
      expect(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kuwait' }).format(instant)).not.toThrow();
    });
  }
});

describe('Arabic layout direction', () => {
  it('the root layout derives dir from the shared RTL list (Arabic now, Urdu when published)', () => {
    const layout = readFileSync(join(__dirname, '../app/layout.tsx'), 'utf8');
    expect(layout).toContain('dir={textDirection(locale)}');
    expect(layout).toContain('lang={locale}');
  });
});
