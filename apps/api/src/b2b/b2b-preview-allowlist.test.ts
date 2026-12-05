import { describe, expect, it } from 'vitest';
import { previewEntry, previewSearch, PREVIEW_SUMMARY_MAX } from './b2b-preview-allowlist';

const full = {
  businessId: 'b1', handle: 'h'.repeat(22), categoryId: 'c1', category: 'Cafe', revisionId: 'rev-secret', displayName: 'Bad Cafe',
  summary: 'Short', description: 'FULL COMMERCIAL TEXT', websiteUrl: 'https://cafe.example', publishedAt: '2026-01-01', available: true,
  contactEmail: 'owner@cafe.example', contactPhone: '+15551234567', catalogue: [{ sku: 1 }], inquiryEmail: 'x@y.z', apiKey: 'secret', internalNotes: 'n',
  locations: [{ kind: 'branch', label: '12 Private Street, Suite 4', city: 'Calgary', region: 'AB', countryCode: 'CA', phone: '+1555', geo: { lat: 1, lng: 2 } }],
};

describe('B2B free preview allowlist (adversarial)', () => {
  const p = previewEntry(full) as Record<string, unknown>;
  it('keeps exactly the approved preview fields', () => {
    expect(Object.keys(p).sort()).toEqual(['available', 'businessId', 'category', 'categoryId', 'displayName', 'handle', 'locations', 'publishedAt', 'summary']);
  });
  it('drops every commercial and internal field, including ones the service may add later', () => {
    const json = JSON.stringify(p);
    for (const secret of ['FULL COMMERCIAL TEXT', 'cafe.example', 'owner@cafe', '+15551234567', 'sku', 'x@y.z', 'secret', 'rev-secret', 'Private Street', '"lat"', '+1555']) expect(json, secret).not.toContain(secret);
  });
  it('keeps only coarse location fields', () => {
    expect(p.locations).toEqual([{ kind: 'branch', city: 'Calgary', region: 'AB', countryCode: 'CA' }]);
  });
  it('a long summary cannot carry the full description in disguise', () => {
    const q = previewEntry({ ...full, summary: 'x'.repeat(5000) }) as { summary: string };
    expect(q.summary.length).toBeLessThanOrEqual(PREVIEW_SUMMARY_MAX);
  });
  it('is hostile-input safe: prototype keys, missing locations and null summary', () => {
    expect(previewEntry({ handle: 'h', __proto__: { description: 'x' }, locations: null } as never)).toEqual({ handle: 'h', locations: [] });
    expect(() => previewEntry({ locations: [null as never] })).not.toThrow();
  });
  it('search projects every entry and passes navigation data through', () => {
    const r = previewSearch({ data: [full, full], categories: [{ id: 'c1' }], page: { limit: 50, offset: 0, hasMore: false } });
    expect(r.categories).toEqual([{ id: 'c1' }]);
    expect(r.page).toEqual({ limit: 50, offset: 0, hasMore: false });
    expect(r.data.every((e) => !('description' in e) && !('websiteUrl' in e))).toBe(true);
  });
});
