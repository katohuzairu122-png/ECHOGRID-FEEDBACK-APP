import { describe, expect, it } from 'vitest';
import {
  resolveB2bResearchDisclosurePolicy,
  suppressB2bResearchCohorts,
} from './b2b-research-privacy';

describe('B2B research disclosure gate', () => {
  it('keeps result publication disabled unless every policy input is configured', () => {
    expect(resolveB2bResearchDisclosurePolicy({})).toEqual({
      enabled: false,
      reason: 'publication_disabled',
    });
    expect(
      resolveB2bResearchDisclosurePolicy({
        B2B_RESEARCH_PUBLICATION_ENABLED: 'true',
        B2B_RESEARCH_MIN_GROUP_SIZE: '5',
      }),
    ).toEqual({ enabled: false, reason: 'policy_not_configured' });
  });

  it('rejects unapproved-sized or malformed thresholds', () => {
    for (const threshold of ['0', '1', '5', '9', '-1', '2.5', '1e2', '9007199254740992']) {
      expect(
        resolveB2bResearchDisclosurePolicy({
          B2B_RESEARCH_PUBLICATION_ENABLED: 'true',
          B2B_RESEARCH_MIN_GROUP_SIZE: threshold,
          B2B_RESEARCH_DISCLOSURE_POLICY_VERSION: 'owner-policy',
        }).enabled,
      ).toBe(false);
    }
    expect(
      resolveB2bResearchDisclosurePolicy({
        B2B_RESEARCH_PUBLICATION_ENABLED: 'true',
        B2B_RESEARCH_MIN_GROUP_SIZE: '10',
        B2B_RESEARCH_DISCLOSURE_POLICY_VERSION: 'owner-policy',
      }).enabled,
    ).toBe(true);
  });

  it('suppresses small cohorts and prevents subtraction from a small hidden bucket', () => {
    expect(
      suppressB2bResearchCohorts(
        [
          { key: 'a', businessCount: 12 },
          { key: 'b', businessCount: 6 },
          { key: 'c', businessCount: 2 },
          { key: 'd', businessCount: 1 },
        ],
        { minGroupSize: 10 },
      ),
    ).toEqual({
      totalBusinessCount: 21,
      cohorts: [{ key: null, businessCount: 21 }],
    });
  });

  it('does not publish total counts below the configured threshold', () => {
    expect(
      suppressB2bResearchCohorts([{ key: 'small', businessCount: 3 }], { minGroupSize: 10 }),
    ).toEqual({ totalBusinessCount: null, cohorts: [{ key: null, businessCount: null }] });
  });
});
