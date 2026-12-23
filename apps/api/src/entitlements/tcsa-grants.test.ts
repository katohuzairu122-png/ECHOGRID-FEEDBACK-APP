import { describe, expect, it } from 'vitest';
import { APPROVED_COMMERCIAL_GRANTS, usageExpansionEligible } from './tcsa-grants';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { commercialCapabilities, evaluateCommercial } from './tcsa-commercial';

describe('TCSA-01 approved commercial grants (pinned)', () => {
  const TABLE: Record<string, Record<string, number>> = {
    starter: { survey_publish: 3, campaign_publish: 2 },
    growth: { survey_publish: 15, campaign_publish: 10, campaign_trial: 5, referral_ticket: 5, product_promotion: 10, combined_campaign: 5, usage_expansion: 1 },
    business: { survey_publish: 50, campaign_publish: 30, campaign_trial: 20, referral_ticket: 20, product_promotion: 30, combined_campaign: 20, usage_expansion: 1 },
  };
  it('pins the Owner-approved TCSA-09A allowances for every package', () => {
    for (const plan of ['starter', 'growth', 'business']) {
      for (const capability of commercialCapabilities) {
        const limit = TABLE[plan]![capability] ?? 0;
        const at = (used: number) => evaluateCommercial(capability, { planId: plan, subscription: 'active' }, APPROVED_PLAN_ENTITLEMENTS, APPROVED_COMMERCIAL_GRANTS, used);
        if (limit === 0) expect(at(0).allowed, `${plan}/${capability}`).toBe(false);
        else { expect(at(limit - 1).allowed, `${plan}/${capability}`).toBe(true); expect(at(limit).allowed, `${plan}/${capability}`).toBe(false); }
      }
    }
  });
  it('gives Enterprise, free and unknown plans no grant (contractual is never unlimited)', () => {
    for (const plan of ['enterprise', 'free', 'unknown']) {
      for (const capability of commercialCapabilities) {
        expect(evaluateCommercial(capability, { planId: plan, subscription: 'active' }, APPROVED_PLAN_ENTITLEMENTS, APPROVED_COMMERCIAL_GRANTS, 0).allowed).toBe(false);
      }
    }
    expect(usageExpansionEligible('growth')).toBe(true);
    expect(usageExpansionEligible('business')).toBe(true);
    expect(usageExpansionEligible('starter')).toBe(false);
    expect(usageExpansionEligible('enterprise')).toBe(false);
  });
  it('refuses a grant that states no numeric limit, an unknown plan and a duplicated plan grant', () => {
    const ctx = { planId: 'growth', subscription: 'active' as const };
    expect(evaluateCommercial('survey_publish', ctx, APPROVED_PLAN_ENTITLEMENTS, [{ planId: 'growth', capabilities: ['survey_publish'], limits: {} }], 0).reason).toBe('unapproved_limit');
    expect(evaluateCommercial('survey_publish', { ...ctx, planId: 'ghost' }, APPROVED_PLAN_ENTITLEMENTS, [{ planId: 'ghost', capabilities: ['survey_publish'], limits: { survey_publish: 5 } }], 0).allowed).toBe(false);
    const g = { planId: 'growth', capabilities: ['survey_publish'] as const, limits: { survey_publish: 5 } };
    expect(evaluateCommercial('survey_publish', ctx, APPROVED_PLAN_ENTITLEMENTS, [g, g], 0).reason).toBe('unapproved_grant');
  });
  it('counts a multi-unit request against the limit and never goes negative', () => {
    const ctx = { planId: 'growth', subscription: 'active' as const };
    const g = [{ planId: 'growth', capabilities: ['campaign_publish'] as const, limits: { campaign_publish: 3 } }];
    expect(evaluateCommercial('campaign_publish', ctx, APPROVED_PLAN_ENTITLEMENTS, g, 2, 2).allowed).toBe(false);
    expect(evaluateCommercial('campaign_publish', ctx, APPROVED_PLAN_ENTITLEMENTS, g, 2, 1).allowed).toBe(true);
    expect(evaluateCommercial('campaign_publish', ctx, APPROVED_PLAN_ENTITLEMENTS, g, -1, 1).allowed).toBe(false);
  });
});
