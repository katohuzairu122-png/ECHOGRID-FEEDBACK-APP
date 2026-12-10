import { describe, expect, it } from 'vitest';
import { acceptanceVersionHref, readRequirements, readStatus } from './legal-acceptance';

const v = (slug: string, no: number) => ({ slug, versionId: `${no}`.padStart(8, '0') + '-1ef4-4872-b445-fca151ba65aa', versionNo: no, locale: 'en', jurisdiction: 'GLOBAL', title: 'X', effectiveDate: null, contentDigest: 'a'.repeat(64) });

describe('LEGAL-CENTER-01D acceptance model', () => {
  it('links to the exact version page', () => {
    expect(acceptanceVersionHref({ slug: 'terms-of-service', versionId: 'abc' })).toBe('/legal/terms-of-service/versions/abc');
  });
  it('treats anything but a complete active payload as "no acceptance step"', () => {
    const active = { active: true, terms: v('terms-of-service', 1), privacy: v('privacy-policy', 1) };
    expect(readRequirements(active)).toEqual(active);
    for (const bad of [null, undefined, 'x', {}, { active: false, terms: null, privacy: null }, { active: true, terms: v('terms-of-service', 1), privacy: null },
      { active: true, terms: {}, privacy: v('privacy-policy', 1) }]) expect(readRequirements(bad)).toBeNull();
  });
  it('reads a status, dropping malformed items, and rejects a malformed envelope', () => {
    const status = { active: true, required: true, items: [{ purpose: 'terms_acceptance', version: v('terms-of-service', 2), accepted: false, reason: 'new_version' }, { nope: 1 }] };
    expect(readStatus(status)?.items).toHaveLength(1);
    expect(readStatus({ active: true, required: 'yes', items: [] })).toBeNull();
    expect(readStatus(null)).toBeNull();
  });
});
