import { describe, expect, it } from 'vitest';
import {
  computeEnforcementLevel, evaluatePublication, matchRiskTiers, publicationSnapshotCanonical,
  type EnforcementEvent, type PublicationFacts,
} from '@echo-grid-feedback/shared-types';

const base: PublicationFacts = {
  controlOn: true, bundleActive: true, businessActive: true, profilePublished: true, verification: 'verified', enforcementLevel: 0,
  publishingSuspended: false, termsAcknowledged: undefined, directLast24h: 0, directLast7d: 0, priorRejectionOnPost: false, hasImage: false,
  contentLocale: 'en', riskTiers: [], screening: { verdict: 'eligible', policyVersion: 'p1' },
};
const f = (o: Partial<PublicationFacts>): PublicationFacts => ({ ...base, ...o });

describe('evaluatePublication (EL-01..EL-12)', () => {
  it('publishes directly only when every condition holds', () => {
    const d = evaluatePublication(base);
    expect(d.outcome).toBe('publish_direct');
    expect(d.reasons).toEqual([]);
  });
  const cases: [string, Partial<PublicationFacts>, string][] = [
    ['control off', { controlOn: false }, 'control_off'],
    ['bundle inactive', { bundleActive: false }, 'policy_inactive'],
    ['business inactive', { businessActive: false }, 'business_inactive'],
    ['profile unpublished', { profilePublished: false }, 'profile_unpublished'],
    ['not verified', { verification: 'not_verified' }, 'not_verified'],
    ['verification expired', { verification: 'expired' }, 'verification_expired'],
    ['level 1', { enforcementLevel: 1 }, 'enforcement_level_l1'],
    ['level 2', { enforcementLevel: 2 }, 'enforcement_level_l1'],
    ['suspended', { publishingSuspended: true }, 'publishing_suspended'],
    ['terms not acknowledged', { termsAcknowledged: false }, 'terms_not_acknowledged'],
    ['24h limit', { directLast24h: 2 }, 'direct_limit_reached'],
    ['7d limit', { directLast7d: 7 }, 'direct_limit_reached'],
    ['resubmission', { priorRejectionOnPost: true }, 'resubmission_after_rejection'],
    ['restricted subject', { riskTiers: ['RT-06'] }, 'restricted_subject'],
    ['picture', { hasImage: true }, 'picture_attached'],
    ['uncovered language', { contentLocale: 'ar' }, 'language_not_covered'],
    ['screening review', { screening: { verdict: 'review_required', policyVersion: 'p1' } }, 'screening_review_required'],
  ];
  for (const [name, o, reason] of cases) {
    it(`routes to review when ${name} fails alone`, () => {
      const d = evaluatePublication(f(o));
      expect(d.outcome).toBe('route_to_review');
      expect(d.reasons).toContain(reason);
    });
  }
  const unknowns: [string, Partial<PublicationFacts>][] = [
    ['business', { businessActive: null }], ['profile', { profilePublished: null }], ['verification', { verification: null }],
    ['level', { enforcementLevel: null }], ['suspension', { publishingSuspended: null }], ['terms', { termsAcknowledged: null }],
    ['24h count', { directLast24h: null }], ['7d count', { directLast7d: null }], ['prior rejection', { priorRejectionOnPost: null }],
    ['screening', { screening: null }], ['screening checking', { screening: { verdict: 'checking', policyVersion: 'p1' } }],
  ];
  for (const [name, o] of unknowns) {
    it(`never publishes when ${name} is unknown`, () => {
      const d = evaluatePublication(f(o));
      expect(d.outcome).toBe('route_to_review');
      expect(d.reasons).toContain('facts_unknown');
    });
  }
  it('a correction is returned regardless of other facts', () => {
    expect(evaluatePublication(f({ controlOn: false, screening: { verdict: 'correction_required', policyVersion: 'p1' } })).outcome).toBe('correction_required');
  });
  it('limit boundaries: one below publishes', () => {
    expect(evaluatePublication(f({ directLast24h: 1, directLast7d: 6 })).outcome).toBe('publish_direct');
  });
  it('snapshot holds no post text and is canonical', () => {
    const d = evaluatePublication(base);
    expect(publicationSnapshotCanonical(d)).toBe(publicationSnapshotCanonical(evaluatePublication({ ...base })));
    expect(JSON.stringify(d.snapshot)).not.toMatch(/body/);
  });
  it('is deterministic', () => {
    expect(evaluatePublication(base)).toEqual(evaluatePublication(base));
  });
});

describe('matchRiskTiers', () => {
  it('flags restricted subjects and passes plain text', () => {
    expect(matchRiskTiers('Win a free gift this weekend')).toContain('RT-06');
    expect(matchRiskTiers('Our award-winning bakery')).toContain('RT-07');
    expect(matchRiskTiers('Better than our competitors')).toContain('RT-08');
    expect(matchRiskTiers('Invest in bitcoin')).toContain('RT-02');
    expect(matchRiskTiers('Fresh bread every morning at the corner shop')).toEqual([]);
  });
  it('skips an invalid pattern instead of throwing', () => {
    expect(matchRiskTiers('x', [{ id: 'RT-01', patterns: ['('] }])).toEqual([]);
  });
});

describe('computeEnforcementLevel', () => {
  const now = new Date('2026-06-01T00:00:00Z');
  const ev = (id: string, kind: EnforcementEvent['kind'], severity: EnforcementEvent['severity'], daysAgo: number, extra: Partial<EnforcementEvent> = {}): EnforcementEvent =>
    ({ id, kind, severity, occurredAt: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(), ...extra });
  it('empty ledger is level 0', () => expect(computeEnforcementLevel([], now).level).toBe(0));
  it('two rejections (2 points) stay level 0; three reach level 1', () => {
    expect(computeEnforcementLevel([ev('a', 'pre_publication_rejection', 'S3', 1), ev('b', 'pre_publication_rejection', 'S3', 2)], now).level).toBe(0);
    expect(computeEnforcementLevel([ev('a', 'pre_publication_rejection', 'S3', 1), ev('b', 'pre_publication_rejection', 'S3', 2), ev('c', 'pre_publication_rejection', 'S2', 3)], now).level).toBe(1);
  });
  it('a rejection expires after 30 days', () => {
    expect(computeEnforcementLevel([ev('a', 'pre_publication_rejection', 'S3', 29), ev('b', 'pre_publication_rejection', 'S3', 29), ev('c', 'pre_publication_rejection', 'S3', 29)], now).level).toBe(1);
    expect(computeEnforcementLevel([ev('a', 'pre_publication_rejection', 'S3', 31), ev('b', 'pre_publication_rejection', 'S3', 31), ev('c', 'pre_publication_rejection', 'S3', 31)], now).level).toBe(0);
  });
  it('any S1 is level 1, S1 removal reaches level 2 (6 points)', () => {
    expect(computeEnforcementLevel([ev('a', 'pre_publication_rejection', 'S1', 5)], now).level).toBe(1);
    expect(computeEnforcementLevel([ev('a', 'post_removal', 'S1', 5)], now).level).toBe(2);
  });
  it('two S2 removals within 90 days is level 2', () => {
    expect(computeEnforcementLevel([ev('a', 'post_removal', 'S2', 10), ev('b', 'post_removal', 'S2', 80)], now).level).toBe(2);
    expect(computeEnforcementLevel([ev('a', 'post_removal', 'S2', 10), ev('b', 'post_removal', 'S2', 100)], now).level).toBe(1);
  });
  it('a voided event never counts', () => {
    const l = computeEnforcementLevel([ev('a', 'post_removal', 'S1', 5), ev('v', 'voided', 'S1', 4, { voidsEventId: 'a' })], now);
    expect(l.level).toBe(0); expect(l.counted).toEqual([]);
  });
  it('reinstatement clears an earlier S1 but not a later one', () => {
    expect(computeEnforcementLevel([ev('a', 'pre_publication_rejection', 'S1', 20), ev('r', 'reinstatement', 'S3', 10)], now).level).toBe(0);
    expect(computeEnforcementLevel([ev('r', 'reinstatement', 'S3', 20), ev('a', 'pre_publication_rejection', 'S1', 10)], now).level).toBe(1);
  });
  it('ignores future-dated and malformed events and is order independent', () => {
    const a = [ev('a', 'post_removal', 'S2', 10), ev('b', 'post_removal', 'S2', 20), ev('x', 'post_removal', 'S1', -5)];
    expect(computeEnforcementLevel(a, now)).toEqual(computeEnforcementLevel([...a].reverse(), now));
    expect(computeEnforcementLevel([{ id: 'z', kind: 'post_removal', severity: 'S1', occurredAt: 'nope' }], now).level).toBe(0);
  });
});
