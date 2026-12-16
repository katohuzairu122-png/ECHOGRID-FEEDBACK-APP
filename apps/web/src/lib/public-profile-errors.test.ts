import { describe, expect, it } from 'vitest';
import { elementIdFor, messageKeyFor, readProfileFieldErrors, resolveProfileFieldErrors, type ProfileFormMap } from './public-profile-errors';

const map: ProfileFormMap = { translationLocales: ['fr', 'en'], primary: 'en', locationScreenIndexes: [1, 3], hourDays: ['mon', 'tue'], socialPlatforms: ['instagram', 'facebook'] };

describe('BDPN-FIX-03C field-specific errors', () => {
  it('reads the service errors and the body-shape errors, and drops anything unsafe', () => {
    expect(readProfileFieldErrors({ details: [{ field: 'translations[0].summary', rule: 'length' }, { field: '<script>', rule: 'x' }, 'x', null] })).toEqual([{ field: 'translations[0].summary', rule: 'length' }]);
    expect(readProfileFieldErrors([{ path: ['locations', 2, 'countryCode'], message: 'bad' }])).toEqual([{ field: 'locations[2].country_code', rule: 'invalid' }]);
    expect(readProfileFieldErrors(undefined)).toEqual([]);
    expect(readProfileFieldErrors({ details: new Array(80).fill({ field: 'website_url', rule: 'length' }) })).toHaveLength(50);
  });
  it('maps every API field to the exact control, using the submitted positions', () => {
    expect(elementIdFor('website_url', map)).toBe('pp-website');
    expect(elementIdFor('translations[0].display_name', map)).toBe('pp-name-fr');
    expect(elementIdFor('translations[1].description', map)).toBe('pp-desc-en');
    expect(elementIdFor('translations.default_locale', map)).toBe('pp-name-en');
    expect(elementIdFor('locations[1].city', map)).toBe('pp-loc-city-3');
    expect(elementIdFor('locations[0].country_code', map)).toBe('pp-loc-country-1');
    expect(elementIdFor('locations', map)).toBe('pp-loc-label-0');
    expect(elementIdFor('presentation.hours[1].intervals[0]', map)).toBe('pp-hours-tue-open');
    expect(elementIdFor('hours[0].intervals', map)).toBe('pp-hours-mon-open');
    expect(elementIdFor('presentation.social[1].url', map)).toBe('pp-social-facebook');
    expect(elementIdFor('contact.email', map)).toBe('pp-email');
    expect(elementIdFor('presentation.contact.phone', map)).toBe('pp-phone');
    expect(elementIdFor('publish_programme', map)).toBeNull();
  });
  it('explains the first problem per control, in submission order, and reports fields without a control', () => {
    const r = resolveProfileFieldErrors([{ field: 'translations[0].summary', rule: 'contact_pattern' }, { field: 'translations[0].summary', rule: 'length' }, { field: 'website_url', rule: 'invalid_host' }, { field: 'publish_programme', rule: 'invalid' }], map);
    expect(r.ordered.map((e) => [e.id, e.messageKey])).toEqual([['pp-summary-fr', 'contactPattern'], ['pp-website', 'invalidUrl']]);
    expect(r.unplaced).toEqual([{ field: 'publish_programme', rule: 'invalid' }]);
  });
  it('has a message for every rule the API can send', () => {
    for (const rule of ['required', 'length', 'characters', 'contact_pattern', 'too_many_lines', 'invalid', 'invalid_url', 'invalid_host', 'invalid_country', 'invalid_time', 'overlap', 'wrong_host', 'duplicate', 'not_allowed', 'opt_in_required', 'too_many', 'unsupported_locale']) expect(messageKeyFor(rule)).toBeTruthy();
    expect(messageKeyFor('something_new')).toBe('invalid');
  });
});
