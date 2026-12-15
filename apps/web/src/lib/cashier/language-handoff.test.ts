import { describe, expect, it } from 'vitest';
import { cashierLaunchWithLanguage, isTrustedCashierLanguageHost, readCashierLanguageOffer } from './language-handoff';

const production = 'https://cashier.echo-grid.uk';
const staging = 'https://echo-grid-feedback-cashier-staging.katohuzairu122.workers.dev';
describe('cashier language launch contract', () => {
  it.each([production, staging])('offers only locale to %s', (origin) => {
    const result = cashierLaunchWithLanguage(origin + '/cashier', 'ar');
    expect(result).toBe(origin + '/cashier/login#cashier-language=ar');
    const url = new URL(result!);
    expect(url.search).toBe('');
    expect(readCashierLanguageOffer(url.hash)).toBe('ar');
    expect(isTrustedCashierLanguageHost(origin, url.host)).toBe(true);
  });

  it('leaves local, mismatched, redirected, and non-HTTPS launches unchanged', () => {
    for (const url of [
      null, '/cashier', 'http://cashier.echo-grid.uk/cashier', 'https://cashier.echo-grid.uk.evil.test/cashier',
      'https://cashier.echo-grid.uk:8443/cashier', 'https://user@cashier.echo-grid.uk/cashier',
      production + '/cashier?next=other', production + '/cashier#existing', production + '/different',
    ]) expect(cashierLaunchWithLanguage(url, 'ar')).toEqual(url);
    expect(isTrustedCashierLanguageHost(production, new URL(staging).host)).toBe(false);
    expect(isTrustedCashierLanguageHost(staging + '/invalid', new URL(staging).host)).toBe(false);
  });

  it.each(['ur', 'lg', 'zh-Hans'])('offers the owner-activated %s locale', (locale) => {
    const result = cashierLaunchWithLanguage(production + '/cashier', locale);
    expect(result).toBe(production + '/cashier/login#cashier-language=' + locale);
    expect(readCashierLanguageOffer(new URL(result!).hash)).toBe(locale);
  });

  it('rejects aliases, extra values, and unreleased locales without changing direct or PWA links', () => {
    const target = production + '/cashier';
    for (const candidate of ['ja', 'zh-Hant', 'tl', 'zh', '../ar', 'ar&next=bad', 'AR', 'ar%20']) {
      expect(cashierLaunchWithLanguage(target, candidate)).toBe(target);
      expect(readCashierLanguageOffer('#cashier-language=' + candidate)).toBeNull();
    }
    expect(readCashierLanguageOffer('')).toBeNull();
    expect(readCashierLanguageOffer('#unknown=fr')).toBeNull();
  });
});
