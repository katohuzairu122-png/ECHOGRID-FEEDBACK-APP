import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PARTNER_TERMS_V1 } from '../partner-credits/partner-consent.routes';
import { provisionalAwardEligibility, partnerEarningMonthUtc } from '../partner-credits/partner-credit-award-eligibility';
import { emptyObligations, evaluateClosureEligibility } from '../business-closure/closure-eligibility';
import { assessAcquisitionCreditReadiness } from './acquisition-economic-policy';

/** Cross-domain baseline regression: these tests protect frozen contracts.
 * They do not exercise or certify a new live continuity journey. */
describe('PCA-08 protected predecessor contracts',()=>{
  it('preserves the exact PC-ECON/1 governing statement digest',()=>{
    expect(createHash('sha256').update(PARTNER_TERMS_V1,'utf8').digest('hex'))
      .toBe('0c4505743936378cba21cf2fcacef08744c9f333a5a0b12ef4bd2315a965bba0');
  });
  it('preserves the legacy earning cap, UTC month, and pre-enrollment exclusion',()=>{
    const fulfilledAt=new Date('2026-12-31T23:59:59.999Z');
    const input={fulfilledAt,enrolledEffectiveAt:new Date('2026-12-01T00:00:00Z'),
      policyEffectiveAt:new Date('2026-12-01T00:00:00Z'),awardedUnitsInUtcMonth:9};
    expect(partnerEarningMonthUtc(fulfilledAt)).toBe('2026-12');
    expect(provisionalAwardEligibility(input)).toBe('eligible');
    expect(provisionalAwardEligibility({...input,awardedUnitsInUtcMonth:10})).toBe('cap_exceeded');
    expect(provisionalAwardEligibility({...input,enrolledEffectiveAt:new Date('2027-01-01T00:00:00Z')})).toBe('pre_enrollment');
    expect(assessAcquisitionCreditReadiness('repeat_purchase_confirmed').decision).toBe('blocked');
  });
  it('does not remove the existing closure policy blocker even with zero obligations',()=>{
    expect(evaluateClosureEligibility(emptyObligations())).toMatchObject({
      processing:'blocked',blockers:['CLOSURE_POLICY_NOT_APPROVED'],
    });
  });
});
