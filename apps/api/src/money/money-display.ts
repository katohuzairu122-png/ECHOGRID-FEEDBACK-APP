/**
 * CCP-18 — exact money DISPLAY formatting (pure; no floating point, no Intl number path).
 *
 * Reuses the authoritative exact-decimal helpers (integer thousandths as bigint); it adds only
 * presentation: digit grouping, locale digits and currency placement. KWD keeps three decimals.
 * Rendering never rounds: an amount needing more decimals than the scale is refused.
 */
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import { fromMilli, MoneyTextError } from '../loyalty/money-storage';

export type DisplayLocale = 'en' | 'ar';

const ARABIC_INDIC = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
/** ISO 4217 codes that denote no currency at all; they are never displayed as money. */
const NOT_A_CURRENCY: ReadonlySet<string> = new Set(['XXX', 'XTS']);

/** PCC-OD-03 REWARD-01: one source of truth for minor units (the shared ISO 4217 table), so display can never disagree with calculation. */
export const currencyScale = (currency: string): number => {
  if (NOT_A_CURRENCY.has(currency)) throw new MoneyTextError('INVALID_FORMAT', `Unsupported currency ${currency}.`);
  try {
    return currencyExponent(currency);
  } catch {
    throw new MoneyTextError('INVALID_FORMAT', `Unsupported currency ${currency}.`);
  }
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
