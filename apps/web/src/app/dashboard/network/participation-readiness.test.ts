import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
vi.mock('next/link', () => ({ default: () => null }));

import type { Overview } from './commercial-overview';
import { readinessSteps, type ReadinessStep } from './participation-readiness';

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
