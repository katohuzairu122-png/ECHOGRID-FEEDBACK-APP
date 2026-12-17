import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('next/link', () => ({ default: () => null }));

import type { Overview } from './commercial-overview';
import { currentStepKey, readinessSteps, type ReadinessStep } from './participation-readiness';

const base: Overview = {
  participation: 'not_enrolled',
  verification: 'unverified',
  profilePublished: false,
  profileConfigured: null,
  discoverability: null,
  fullCommercialAccess: false,
  publishedListings: null,
  activePartnerships: 0,
  communications: null,
  terms: { active: false, version: null, acceptedCurrent: false, awaitingEnrollment: false },
};
const byKey = (overview: Overview, canManage = true) =>
  Object.fromEntries(readinessSteps(overview, canManage).map((step) => [step.key, step])) as Record<ReadinessStep['key'], ReadinessStep>;

describe('Business Network participation readiness (B2B-ACTIVATION-01)', () => {
  it('names every missing prerequisite with who acts and where, before terms exist', () => {
    const steps = byKey(base);
    expect(steps.terms).toMatchObject({ status: 'waiting', detail: 'notPublished' });
    expect(steps.verification).toMatchObject({ status: 'action', detail: 'start', href: '/dashboard/profile/verification' });
    expect(steps.profile).toMatchObject({ status: 'action', href: '/dashboard/profile/public' });
    expect(steps.acceptance).toMatchObject({ status: 'blocked', detail: 'waitingForTerms' });
    expect(steps.enrollment).toMatchObject({ status: 'blocked', detail: 'afterPrerequisites' });
    expect(steps.plan).toMatchObject({ status: 'action', optional: true });
  });

  it('offers acceptance only to a manager once terms are active, and shows review after acceptance', () => {
    const live = { ...base, verification: 'verified' as const, terms: { active: true, version: 'v1', acceptedCurrent: false, awaitingEnrollment: false } };
    expect(byKey(live).acceptance).toMatchObject({ status: 'action', detail: 'accept' });
    expect(byKey(live, false).acceptance).toMatchObject({ status: 'action', detail: 'askManager' });
    const waiting = { ...live, terms: { ...live.terms, awaitingEnrollment: true } };
    expect(byKey(waiting).acceptance.status).toBe('done');
    expect(byKey(waiting).enrollment).toMatchObject({ status: 'waiting', detail: 'inReview' });
  });

  it('never reports a pass the API did not report, and tolerates an older overview without terms', () => {
    const older: Overview = { ...base, verification: 'under_review' };
    delete older.terms;
    const steps = byKey(older);
    expect(steps.terms.status).toBe('waiting');
    expect(steps.verification).toMatchObject({ status: 'waiting', detail: 'inReview' });
    expect(byKey({ ...base, participation: 'active', verification: 'verified' }).enrollment.status).toBe('done');
    expect(byKey({ ...base, participation: 'suspended' }).enrollment).toMatchObject({ status: 'blocked', detail: 'suspended' });
  });
});

describe('BN-DESIGN-01: the step the person should act on next', () => {
  it('emphasises the first required step the person can act on, never an optional one or a finished one', () => {
    const keyOf = (overview: Overview, canManage = true) => currentStepKey(readinessSteps(overview, canManage));
    // Terms are not published (waiting on the platform) but verification needs the person: act on verification.
    expect(keyOf(base)).toBe('verification');
    const verified: Overview = { ...base, verification: 'verified', profilePublished: true, terms: { active: true, version: 'v1', acceptedCurrent: false, awaitingEnrollment: false } };
    expect(keyOf(verified)).toBe('acceptance');
  });

  it('falls back to a step waiting on someone else, and to none once every required step is done', () => {
    const waiting: Overview = { ...base, verification: 'under_review', profilePublished: true };
    expect(currentStepKey(readinessSteps(waiting, true))).toBe('terms');
    const enrolled: Overview = { ...base, verification: 'verified', profilePublished: true, participation: 'active', fullCommercialAccess: false, terms: { active: true, version: 'v1', acceptedCurrent: true, awaitingEnrollment: false } };
    expect(currentStepKey(readinessSteps(enrolled, true))).toBeNull();
  });
});
