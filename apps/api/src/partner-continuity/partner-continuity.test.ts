import { describe, expect, it } from 'vitest';
import { buildCapabilityReadiness } from './capability-readiness';
import { reviewAcquisitionDraft } from './acquisition-offer-draft';
import { previewContinuityMatches, type MatchContext, type MatchingCandidate } from './matching-preview';

const now = new Date('2026-12-17T12:00:00Z');
describe('PCA-03 capability readiness', () => {
  it('does not turn active legacy enrollment and verified status into acquisition authority', () => {
    const r = buildCapabilityReadiness({
      enrollment: { status: 'active', policyVersion: 'PC-ECON/1', effectiveAt: now },
      verification: { state: 'verified', verifiedAt: now, expiresAt: null }, now,
    });
    expect(r.verificationCurrent).toBe(true);
    expect(r.legacyEnrollment?.status).toBe('active');
    expect(r.settlement.liveEligibility).toBe('not_evaluated');
    expect(r.acquisition.state).toBe('not_enabled');
    expect(r.continuity.state).toBe('not_enabled');
    expect(r.acquisition.blockers).toContain('V2_TERMS_NOT_AUTHORIZED');
  });
  it.each([null, { state: 'restricted', verifiedAt: now, expiresAt: null },
    { state: 'verified', verifiedAt: null, expiresAt: null },
    { state: 'verified', verifiedAt: now, expiresAt: now }])
    ('does not present missing, revoked, incomplete or expired verification as current', (verification) => {
      const r = buildCapabilityReadiness({ enrollment: null, verification, now });
      expect(r.verificationCurrent).toBe(false);
      expect(r.acquisition.blockers).toContain('VERIFICATION_NOT_CURRENT');
    });
});
const draft = {
  title:'Welcome coffee', benefitDescription:'One complimentary coffee', conditions:'No purchase required',
  fulfillmentInstructions:'Show accepted offer at counter', funding:'destination_business',
  startsAt:'2026-12-17T00:00:00Z', endsAt:'2027-01-01T00:00:00Z', capacity:10, branchIds:[],
  benefit:{kind:'complimentary_item',item:'Coffee',purchaseRequired:false},
};
describe('PCA-04 acquisition offer draft validation', () => {
  it('accepts a structurally complete draft but refuses publication', () => {
    expect(reviewAcquisitionDraft(draft)).toMatchObject({valid:true,publication:'blocked'});
  });
  it.each([
    {capacity:0}, {endsAt:draft.startsAt}, {funding:'platform'},
    {benefit:{...draft.benefit,purchaseRequired:true}},
    {benefit:{kind:'cash',amount:10}},
    {benefit:{kind:'destination_bonus_points',points:-5,purchaseRequired:false}},
    {benefit:{kind:'first_purchase_discount',discountDescription:'10%',purchaseRequired:false}},
    {creditAward:1}, {conditions:''}, {branchIds:['not-a-uuid']},
  ])('rejects incomplete or unsupported draft %j', patch => {
    expect(reviewAcquisitionDraft({...draft,...patch}).valid).toBe(false);
  });
});
const context: MatchContext = {originBusinessId:'origin',exitConfirmed:true,exitReversed:false,
  affectedCustomer:true,customerActive:true,customerOptedOut:false,now:100};
const candidate: MatchingCandidate = {businessId:'destination',offerId:'offer',active:true,verified:true,
  capabilityApproved:true,offerApproved:true,startsAt:0,endsAt:200,capacityRemaining:1,
  customerEligible:true,existingRelationship:false,categoryId:'coffee',areaCode:'selected-area'};
describe('PCA-05 internal matching filter', () => {
  it('returns only neutral ordered identifiers and deduplicates identical offers', () => {
    expect(previewContinuityMatches(context,[candidate,{...candidate,businessId:'a'},candidate]))
      .toEqual([{businessId:'a',offerId:'offer'},{businessId:'destination',offerId:'offer'}]);
  });
  it.each([{exitConfirmed:false},{exitReversed:true},{affectedCustomer:false},{customerActive:false},{customerOptedOut:true},{now:NaN}])
    ('returns no alternatives when exit/customer gate fails: %j', patch => {
      expect(previewContinuityMatches({...context,...patch},[candidate])).toEqual([]);
    });
  it.each([{active:false},{verified:false},{capabilityApproved:false},{offerApproved:false},
    {capacityRemaining:0},{capacityRemaining:1.5},{endsAt:100},{startsAt:101},
    {customerEligible:false},{existingRelationship:true},{businessId:'origin'}])
    ('excludes unavailable or ineligible offers: %j', patch => {
      expect(previewContinuityMatches(context,[{...candidate,...patch}])).toEqual([]);
    });
  it('supports voluntary filters without making location mandatory', () => {
    expect(previewContinuityMatches({...context,categoryId:'coffee'},[candidate])).toHaveLength(1);
    expect(previewContinuityMatches({...context,areaCode:'elsewhere'},[candidate])).toEqual([]);
    expect(previewContinuityMatches(context,[{...candidate,areaCode:null}])).toHaveLength(1);
  });
});
