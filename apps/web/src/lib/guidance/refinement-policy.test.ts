import { describe, expect, it } from 'vitest';
import { automaticOffer, resumeStep, type OfferContext } from './refinement-policy';
import { tutorialById, tutorialRevision } from './registry';

const base: OfferContext = {
  pathname: '/dashboard/surveys', eligible: ['surveys'], audience: 'management', hydrated: true, suggestions: true,
  activationOpen: false, active: false, operationalBusy: false, offered: [], status: () => 'new',
};

describe('HFR-09B automatic offers', () => {
  it('offers the page tutorial once to an eligible management user', () => {
    expect(automaticOffer(base)).toBe('surveys');
  });
  it.each<[string, Partial<OfferContext>]>([
    ['before hydration', { hydrated: false }],
    ['when suggestions are off', { suggestions: false }],
    ['while an activation guide is open', { activationOpen: true }],
    ['during a running tour', { active: true }],
    ['during an operation (scan, transaction, modal)', { operationalBusy: true }],
    ['to a cashier (explicit help only)', { audience: 'cashier' }],
    ['when the audience cannot be resolved', { audience: 'unavailable' }],
    ['to a customer on a business page', { audience: 'customer' }],
    ['when the tutorial is not authorized', { eligible: [] }],
    ['when already offered', { offered: ['surveys'] }],
    ['when already completed', { status: () => 'completed' }],
    ['on a route without a tutorial', { pathname: '/unknown' }],
  ])('offers nothing %s', (_label, patch) => {
    expect(automaticOffer({ ...base, ...patch })).toBeNull();
  });
});

describe('HFR-09E explicit resume', () => {
  const record = { revision: tutorialRevision(tutorialById('surveys')!), step: 1, status: 'in_progress' };
  it('resumes the saved step of the current revision', () => expect(resumeStep('surveys', ['surveys'], record)).toBe(1));
  it('refuses a tutorial that is not authorized or unknown', () => {
    expect(resumeStep('surveys', [], record)).toBeNull();
    expect(resumeStep('missing', ['missing'], record)).toBeNull();
  });
  it.each<[string, Partial<typeof record>]>([
    ['out-of-range step', { step: 99 }], ['stale revision', { revision: 'old' }], ['completed tutorial', { status: 'completed' }],
  ])('restarts from the beginning for a %s', (_label, patch) => expect(resumeStep('surveys', ['surveys'], { ...record, ...patch })).toBe(0));
  it('starts at the beginning with no record', () => expect(resumeStep('surveys', ['surveys'], undefined)).toBe(0));
});
