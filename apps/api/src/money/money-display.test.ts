import { describe, expect, it } from 'vitest';
import { MoneyTextError } from '../loyalty/money-storage';
import { currencyScale, formatMoney } from './money-display';

describe('money display', () => {
  it('keeps three decimals for KWD and groups thousands', () => {
    expect(formatMoney(1234500n, 'KWD')).toBe('KWD 1,234.500');
    expect(formatMoney(0n, 'KWD')).toBe('KWD 0.000');
    expect(formatMoney(5n, 'KWD')).toBe('KWD 0.005');
  });
  it('is exact for values beyond float precision', () => {
    expect(formatMoney(9007199254740993000n, 'KWD')).toBe('KWD 9,007,199,254,740,993.000');
  });
  it('uses two decimals for two-decimal currencies and refuses a rounded amount', () => {
    expect(formatMoney(12340n, 'USD')).toBe('USD 12.34');
    expect(() => formatMoney(12345n, 'USD')).toThrow(MoneyTextError);
  });
  it('renders Arabic digits and separators', () => {
    expect(formatMoney(1234500n, 'KWD', 'ar')).toBe('١٬٢٣٤٫٥٠٠ KWD');
  });
  it('refuses negatives and unknown currencies', () => {
    expect(() => formatMoney(-1n, 'KWD')).toThrow(MoneyTextError);
    expect(() => currencyScale('XXX')).toThrow(MoneyTextError);
    expect(() => currencyScale('CLF')).toThrow(MoneyTextError);
    expect(() => currencyScale('usd')).toThrow(MoneyTextError);
    expect(currencyScale('JPY')).toBe(0);
    expect(currencyScale('JOD')).toBe(3);
    expect(currencyScale('NGN')).toBe(2);
  });
});
