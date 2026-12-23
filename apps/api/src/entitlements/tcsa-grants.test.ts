import { describe, expect, it } from 'vitest';
import { APPROVED_COMMERCIAL_GRANTS } from './tcsa-grants';
import { APPROVED_PLAN_ENTITLEMENTS } from '../communications/approved-plans';
import { commercialCapabilities, evaluateCommercial } from './tcsa-commercial';

describe('TCSA-01 approved commercial grants (pinned)', () => {
  it('has no approved grant yet, so every capability on every plan fails closed', () => {
    expect(APPROVED_COMMERCIAL_GRANTS).toEqual([]);
    for (const plan of ['starter', 'growth', 'business', 'enterprise', 'free', 'unknown']) {
      for (const capability of commercialCapabilities) {
        const decision = evaluateCommercial(capability, { planId: plan, subscription: 'active' }, APPROVED_PLAN_ENTITLEMENTS, APPROVED_COMMERCIAL_GRANTS, 0);
        expect(decision.allowed).toBe(false);
      }
    }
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
