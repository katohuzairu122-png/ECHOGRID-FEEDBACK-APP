import { describe, expect, it } from 'vitest';
import { DIALLING_TERRITORIES, defaultCountryIso, flagEmoji, normalizePhone, searchTerritories, splitInternational, territoriesForDial } from '@echo-grid-feedback/shared-types';

describe('CASHIER-CX-02K default country', () => {
  it('uses the branch country, then the business country, else nothing; never language or currency', () => {
    expect(defaultCountryIso({ branchCountryCode: 'KW' })).toBe('KW');
    expect(defaultCountryIso({ branchCountryCode: 'ug', businessCountryCode: 'KW' })).toBe('UG');
    expect(defaultCountryIso({ branchCountryCode: null, businessCountryCode: 'GB' })).toBe('GB');
    expect(defaultCountryIso({ branchCountryCode: 'ZZ', businessCountryCode: 'AE' })).toBe('AE');
    expect(defaultCountryIso({})).toBeNull();
  });
  it.each([['KW', '965'], ['UG', '256'], ['GB', '44'], ['AE', '971'], ['SA', '966'], ['IN', '91'], ['BD', '880'], ['EG', '20'], ['PH', '63']])('%s resolves to +%s', (iso, dial) => {
    const iso2 = defaultCountryIso({ branchCountryCode: iso });
    expect(DIALLING_TERRITORIES.find((t) => t.iso === iso2)?.dial).toBe(dial);
  });
});

describe('CASHIER-CX-02K catalogue', () => {
  it('has unique ISO codes, valid dial prefixes and shared prefixes resolve to several countries', () => {
    const isos = DIALLING_TERRITORIES.map((t) => t.iso);
    expect(new Set(isos).size).toBe(isos.length);
    expect(isos.length).toBeGreaterThan(230);
    expect(DIALLING_TERRITORIES.every((t) => /^[A-Z]{2}$/.test(t.iso) && /^[1-9]\d{0,3}$/.test(t.dial))).toBe(true);
    expect(territoriesForDial('1').map((t) => t.iso)).toEqual(expect.arrayContaining(['US', 'CA', 'JM']));
    expect(territoriesForDial('7').map((t) => t.iso).sort()).toEqual(['KZ', 'RU']);
  });
  it('renders flags and searches by localized name and by dialling code', () => {
    expect(flagEmoji('KW')).toBe('🇰🇼');
    expect(searchTerritories('kuwait', 'en').map((t) => t.iso)).toContain('KW');
    expect(searchTerritories('الكويت', 'ar').map((t) => t.iso)).toContain('KW');
    expect(searchTerritories('+256', 'en').map((t) => t.iso)).toContain('UG');
    expect(searchTerritories('966', 'en').map((t) => t.iso)).toContain('SA');
  });
});

describe('CASHIER-CX-02K normalisation to E.164', () => {
  it('applies the selected country to a local number and drops one trunk zero', () => {
    expect(normalizePhone('5551 2345', 'KW')).toMatchObject({ ok: true, e164: '+96555512345' });
    expect(normalizePhone('0772 123 456', 'UG')).toMatchObject({ ok: true, e164: '+256772123456' });
    expect(normalizePhone('+44 (0)7700 900123', null)).toMatchObject({ ok: true, e164: '+447700900123' });
    expect(normalizePhone('07700 900123', 'GB')).toMatchObject({ ok: true, e164: '+447700900123' });
  });
  it('keeps the leading zero for Italy', () => {
    expect(normalizePhone('06 1234 5678', 'IT')).toMatchObject({ ok: true, e164: '+390612345678' });
    expect(normalizePhone('+39 06 1234 5678', null)).toMatchObject({ ok: true, e164: '+390612345678' });
  });
  it('recognises a complete international number regardless of the selected country, with +, 00 or spaces', () => {
    expect(normalizePhone('+256 772 123 456', 'KW')).toMatchObject({ ok: true, e164: '+256772123456', dial: '256' });
    expect(normalizePhone('+91 98765 43210', 'KW')).toMatchObject({ ok: true, e164: '+919876543210', dial: '91' });
    expect(normalizePhone('00971 50 123 4567', 'UG')).toMatchObject({ ok: true, e164: '+971501234567' });
    expect(normalizePhone('+1 (202) 555-0147', null)).toMatchObject({ ok: true, e164: '+12025550147', dial: '1' });
  });
  it('never doubles a prefix that is already present', () => {
    expect(normalizePhone('256772123456', 'UG')).toMatchObject({ ok: true, e164: '+256772123456' });
    expect(normalizePhone('+256772123456', 'UG')).toMatchObject({ ok: true, e164: '+256772123456' });
  });
  it('rejects empty, unknown prefix, too short, too long, letters, and a national number with no country', () => {
    expect(normalizePhone('', 'KW')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizePhone('+', 'KW')).toEqual({ ok: false, reason: 'empty' });
    expect(normalizePhone('+999 1234 5678', 'KW')).toEqual({ ok: false, reason: 'unknownCountryCode' });
    expect(normalizePhone('123', 'KW')).toEqual({ ok: false, reason: 'tooShort' });
    expect(normalizePhone('+256 7721234567890123', null)).toEqual({ ok: false, reason: 'tooLong' });
    expect(normalizePhone('abc123456', 'KW')).toEqual({ ok: false, reason: 'invalidCharacters' });
    expect(normalizePhone('55512345', null)).toEqual({ ok: false, reason: 'needsCountry' });
  });
  it('splits by the longest prefix (a +1xxx number is +1, a +880 number is Bangladesh)', () => {
    expect(splitInternational('8801712345678')).toEqual({ dial: '880', national: '1712345678' });
    expect(splitInternational('12025550147')).toEqual({ dial: '1', national: '2025550147' });
  });
});

describe('HFR-11-R02 partial-number (prefix) normalization', () => {
  it('accepts a partial number from seven digits in total and never fewer', () => {
    expect(normalizePhone('+2567001', null, { prefix: true })).toMatchObject({ ok: true, e164: '+2567001' });
    expect(normalizePhone('0700123', 'UG', { prefix: true })).toMatchObject({ ok: true, e164: '+256700123' });
    expect(normalizePhone('+256700', null, { prefix: true })).toMatchObject({ ok: false, reason: 'tooShort' });
    expect(normalizePhone('+256700', null)).toMatchObject({ ok: false, reason: 'tooShort' });
  });
  it('keeps the strict rules for the exact lookup', () => {
    expect(normalizePhone('+2567001', null)).toMatchObject({ ok: false, reason: 'tooShort' });
  });
  it('still rejects wildcards, letters and unknown dial codes', () => {
    expect(normalizePhone('+256700%', null, { prefix: true })).toMatchObject({ ok: false, reason: 'invalidCharacters' });
    expect(normalizePhone('+9999999', null, { prefix: true })).toMatchObject({ ok: false });
  });
});
