import { describe, expect, it } from 'vitest';
import type { ProfileContentInput } from './profile-content';
import { deriveProfileReadiness, PROFILE_STAGES, type ReadinessInput } from './profile-readiness';

const complete: ProfileContentInput = {
  websiteUrl: null,
  translations: [{ locale: 'en', displayName: 'Buddy Cafe', summary: 'Coffee shop', description: 'Specialty coffee.' }],
  locations: [{ kind: 'place', label: 'Salmiya', countryCode: 'KW', city: 'Kuwait City' }],
};
const base = (over: Partial<ReadinessInput> = {}): ReadinessInput => ({
  publicationState: 'unpublished', hasCategory: true, defaultLocale: 'en', open: null, ...over,
});

describe('BP-01 derived publication stage', () => {
  it('exposes exactly the six owner-facing stages', () => {
    expect([...PROFILE_STAGES]).toEqual(['draft', 'incomplete', 'ready_to_publish', 'published', 'unpublished', 'restricted']);
  });

  it('is draft before anything is saved, and lists the missing category', () => {
    const r = deriveProfileReadiness(base({ hasCategory: false }));
    expect(r).toEqual({ stage: 'draft', pendingReview: false, missing: [{ field: 'category', rule: 'required' }] });
  });

  it('is incomplete for an open draft that fails the submission rules, with field and rule names only', () => {
    const r = deriveProfileReadiness(base({ open: { status: 'draft', input: { ...complete, locations: [] } } }));
    expect(r.stage).toBe('incomplete');
    expect(r.missing.length).toBeGreaterThan(0);
    for (const m of r.missing) expect(Object.keys(m).sort()).toEqual(['field', 'rule']);
  });

  it('is incomplete when the category is missing even if the content is complete', () => {
    const r = deriveProfileReadiness(base({ hasCategory: false, open: { status: 'draft', input: complete } }));
    expect(r.stage).toBe('incomplete');
    expect(r.missing).toContainEqual({ field: 'category', rule: 'required' });
  });

  it('is ready_to_publish for a complete draft, and flags pendingReview once it was sent', () => {
    expect(deriveProfileReadiness(base({ open: { status: 'draft', input: complete } }))).toEqual({ stage: 'ready_to_publish', pendingReview: false, missing: [] });
    expect(deriveProfileReadiness(base({ open: { status: 'submitted', input: complete } }))).toEqual({ stage: 'ready_to_publish', pendingReview: true, missing: [] });
  });

  it('is published while live, even with an open update, and never reports missing fields', () => {
    const r = deriveProfileReadiness(base({ publicationState: 'published', open: { status: 'draft', input: { ...complete, locations: [] } } }));
    expect(r).toEqual({ stage: 'published', pendingReview: false, missing: [] });
  });

  it('is unpublished after the owner withdraws, keeping republish possible', () => {
    expect(deriveProfileReadiness(base({ publicationState: 'withdrawn' }))).toEqual({ stage: 'unpublished', pendingReview: false, missing: [] });
  });

  it('is restricted when the platform suspended the listing, regardless of any draft', () => {
    const r = deriveProfileReadiness(base({ publicationState: 'suspended', open: { status: 'draft', input: complete } }));
    expect(r).toEqual({ stage: 'restricted', pendingReview: false, missing: [] });
  });
});
