import { describe, expect, it } from 'vitest';
import { canonicalJson, decimalToMinor, initialPublicationStatus, usagePeriod } from './tcsa.store';
import { mapTcsaError } from './tcsa.service';
import { AppError } from '../../lib/errors';

describe('TCSA adapter helpers', () => {
  it('converts exact decimal amounts to minor units and refuses silent rounding', () => {
    expect(decimalToMinor('12.500', 3)).toBe(12500);
    expect(decimalToMinor('12.5', 3)).toBe(12500);
    expect(decimalToMinor('12.50', 2)).toBe(1250);
    expect(decimalToMinor('12.500', 2)).toBe(1250); // trailing zeros beyond the currency scale are exact
    expect(() => decimalToMinor('12.505', 2)).toThrow('amount_invalid');
    expect(() => decimalToMinor('-1', 2)).toThrow('amount_invalid');
    expect(() => decimalToMinor('1e3', 2)).toThrow('amount_invalid');
    expect(decimalToMinor('1500', 0)).toBe(1500);
  });
  it('compares JSON independent of key order (jsonb does not keep it)', () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { y: 1, x: 2 }], c: null } })).toBe(canonicalJson({ a: { c: null, d: [1, { x: 2, y: 1 }] }, b: 1 }));
    expect(canonicalJson({ a: 1 })).not.toBe(canonicalJson({ a: 2 }));
  });
  it('keys usage by the stored billing period, else the UTC calendar month', () => {
    expect(usagePeriod(new Date('2026-12-05T03:00:00Z'), new Date('2026-12-20T00:00:00Z'))).toBe('p:2026-12-05');
    expect(usagePeriod(null, new Date('2026-12-31T23:59:59Z'))).toBe('m:2026-12');
    expect(usagePeriod(new Date('nope'), new Date('2026-01-01T00:00:00Z'))).toBe('m:2026-01');
  });
  it('releases only member and own-segment audiences directly', () => {
    expect(['business', 'segment', 'community', 'network', 'public'].map((a) => initialPublicationStatus(a as never))).toEqual(['active', 'active', 'pending_review', 'pending_review', 'pending_review']);
  });
  it('maps domain codes to stable HTTP errors and leaves unknown errors alone', () => {
    expect(mapTcsaError(new Error('entitlement_denied'))).toMatchObject({ status: 403, code: 'ENTITLEMENT_REQUIRED' });
    expect(mapTcsaError(new Error('redemption_denied'))).toMatchObject({ status: 409, code: 'REDEMPTION_DENIED' });
    expect(mapTcsaError(new Error('invalid_terms'))).toBeInstanceOf(AppError);
    const unknown = new Error('boom');
    expect(mapTcsaError(unknown)).toBe(unknown);
  });
});
