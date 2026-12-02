import { describe, expect, it } from 'vitest';

/**
 * CONT-22 acceptance: how the web screens render money. Screens format an exact decimal TEXT through `Number(...)` and Intl currency formatting
 * (e.g. programme-form, reward detail). That path is exact for KWD only while two facts hold, and this test pins both so a change cannot silently
 * lose precision: (1) the currency's own fraction digits are three in every supported locale, and (2) any amount the API accepts
 * (`\d{1,12}(\.\d{1,3})?`, at most 15 significant digits) survives the Number round trip unchanged. No rounding is ever needed for valid amounts.
 */
const LOCALES = ['en', 'ar', 'es', 'fr'] as const;
const AMOUNTS = ['0', '0.001', '0.005', '0.5', '12.1', '1234.567', '100000.000', '999999999999.999'];
const fmt = (locale: string, amount: string) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' }).format(Number(amount));
describe('KWD display is exact at three decimals in every supported locale', () => {
  for (const locale of LOCALES) {
    it(`${locale}: always exactly three fraction digits`, () => {
      for (const amount of AMOUNTS) {
        const shown = fmt(locale, amount);
        const frac = new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' }).formatToParts(Number(amount)).find((p) => p.type === 'fraction')?.value ?? '';
        expect(frac.length, `${locale} ${amount} -> ${shown}`).toBe(3);
      }
    });
    it(`${locale}: the shown digits equal the exact input`, () => {
      for (const amount of AMOUNTS) {
        const [whole, frac = ''] = amount.split('.');
        const expected = `${whole}.${frac.padEnd(3, '0')}`;
        const parts = new Intl.NumberFormat(locale, { style: 'currency', currency: 'KWD' }).formatToParts(Number(amount));
        const w = parts.filter((p) => p.type === 'integer').map((p) => p.value).join('');
        const f = parts.find((p) => p.type === 'fraction')!.value;
        const norm = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
        expect(`${norm(w)}.${norm(f)}`, `${locale} ${amount}`).toBe(expected);
      }
    });
  }
  it('the largest amount the API accepts survives the Number round trip (15 significant digits)', () => {
    expect(Number.MAX_SAFE_INTEGER).toBeGreaterThan(999_999_999_999_999);
    for (const amount of ['999999999999.999', '123456789012.345', '0.001']) expect(String(Number(amount))).toBe(amount);
  });
  it('a classic float trap shows the exact stored amount, not a drifted one', () => {
    // 0.1 + 0.2 is 0.30000000000000004 as a float; the API sends the exact text "0.300", which is what must be shown.
    const nb = (v: string) => v.replace(/\u00a0/g, ' ');
    expect(nb(fmt('en', '0.300'))).toBe('KWD 0.300');
    expect(nb(fmt('en', String(0.1 + 0.2)))).toBe('KWD 0.300');
  });
  it('Arabic output is right-to-left text with its currency, which the page lays out with dir="rtl"', () => {
    const shown = fmt('ar', '1234.567');
    expect(shown).toContain('د.ك');
    expect(shown.includes('‏')).toBe(true);
  });
});
