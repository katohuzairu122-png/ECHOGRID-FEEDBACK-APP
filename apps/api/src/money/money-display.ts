/**
 * CCP-18 — exact money DISPLAY formatting (pure; no floating point, no Intl number path).
 *
 * Reuses the authoritative exact-decimal helpers (integer thousandths as bigint); it adds only
 * presentation: digit grouping, locale digits and currency placement. KWD keeps three decimals.
 * Rendering never rounds: an amount needing more decimals than the scale is refused.
 */
import { fromMilli, MoneyTextError } from '../loyalty/money-storage';

export type DisplayLocale = 'en' | 'ar';

const ARABIC_INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const CURRENCY_SCALE: Readonly<Record<string, number>> = { KWD: 3, BHD: 3, OMR: 3, USD: 2, EUR: 2, GBP: 2, AED: 2, SAR: 2 };

export const currencyScale = (currency: string): number => {
  const s = CURRENCY_SCALE[currency];
  if (s === undefined) throw new MoneyTextError('INVALID_FORMAT', `Unsupported currency ${currency}.`);
  return s;
};

const group = (whole: string, sep: string): string => whole.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
const digits = (text: string, locale: DisplayLocale): string =>
  locale === 'ar' ? text.replace(/\d/g, (d) => ARABIC_INDIC[Number(d)]!) : text;

/** `milli` is non-negative integer thousandths. Returns e.g. "KWD 1,234.500" (en) or "١٬٢٣٤٫٥٠٠ KWD" (ar). */
export function formatMoney(milli: bigint, currency: string, locale: DisplayLocale = 'en'): string {
  if (milli < 0n) throw new MoneyTextError('INVALID_FORMAT', 'Negative amounts are not displayed here.');
  const scale = currencyScale(currency);
  const [whole, frac] = fromMilli(milli, scale).split('.');
  if (locale === 'ar') {
    const body = digits(group(whole!, ','), locale).replace(/,/g, '٬');
    return `${frac ? `${body}٫${digits(frac, locale)}` : body} ${currency}`;
  }
  const body = group(whole!, ',');
  return `${currency} ${frac ? `${body}.${frac}` : body}`;
}
