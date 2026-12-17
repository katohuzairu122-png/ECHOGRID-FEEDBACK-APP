import { describe, expect, it } from 'vitest';
import { previewAcquisitionOutcome, previewAcquisitionFunnel, type AcquisitionEvidence, type PurchaseEvidence } from './acquisition-attribution-preview';
import { assessAcquisitionCreditReadiness, type CandidateAcquisitionOutcome } from './acquisition-economic-policy';
import { currentContinuityAcceptanceBoundary } from './continuity-acceptance-boundary';

const window = { asOf:1000, refundReviewMs:100 }; // synthetic test parameters, not economic policy
const e: AcquisitionEvidence = {
  exitId:'exit',originBusinessId:'origin',destinationBusinessId:'destination',customerId:'customer',
  membershipId:'membership',offerVersionId:'offer-v1',selectionId:'selection',joinEventId:'join',
  selectedAt:100,joinedAt:200,exitConfirmed:true,exitReversed:false,affectedCustomer:true,
  selectionAuthorized:true,joinConsentValid:true,firstRelationship:true,isTest:false,erased:false,fraudHold:false,
};
const p: PurchaseEvidence = {
  id:'purchase',businessId:'destination',customerId:'customer',membershipId:'membership',
  occurredAt:300,paymentStatus:'confirmed',positiveNetVerified:true,isTest:false,
};

describe('PCA-06 internal acquisition evidence preview',()=>{
  it('distinguishes a join, pending purchase, first and repeat confirmed outcomes',()=>{
    expect(previewAcquisitionOutcome(e,[],window)).toBe('joined');
    expect(previewAcquisitionOutcome(e,[{...p,occurredAt:950}],window)).toBe('first_purchase_pending');
    expect(previewAcquisitionOutcome(e,[p],window)).toBe('first_purchase_confirmed');
    expect(previewAcquisitionOutcome(e,[p,{...p,id:'second',occurredAt:500}],window)).toBe('repeat_purchase_confirmed');
  });
  const excludedEvidence: Partial<AcquisitionEvidence>[] = [
    {exitConfirmed:false},{exitReversed:true},{affectedCustomer:false},{selectionAuthorized:false},
    {joinConsentValid:false},{firstRelationship:false},{isTest:true},{erased:true},{fraudHold:true},
    {destinationBusinessId:'origin'},{offerVersionId:''},{joinEventId:''},{selectedAt:201},{joinedAt:1001},
  ];
  it.each(excludedEvidence)('excludes ineligible or contradictory attribution %j',patch=>{
    expect(previewAcquisitionOutcome({...e,...patch},[p],window)).toBe('excluded');
  });
  const excludedPurchase: Partial<PurchaseEvidence>[] = [
    {businessId:'foreign'},{customerId:'foreign'},{membershipId:'foreign'},{occurredAt:199},
    {occurredAt:1001},{paymentStatus:'refunded'},{paymentStatus:'reversed'},{positiveNetVerified:false},
    {isTest:true},{id:''},
  ];
  it.each(excludedPurchase)('excludes a nonqualifying purchase %j',patch=>{
    expect(previewAcquisitionOutcome(e,[{...p,...patch}],window)).toBe('joined');
  });
  it('collapses identical retries and excludes conflicting snapshots regardless of order',()=>{
    expect(previewAcquisitionOutcome(e,[p,p],window)).toBe('first_purchase_confirmed');
    const refunded: PurchaseEvidence={...p,paymentStatus:'refunded'};
    expect(previewAcquisitionOutcome(e,[p,refunded],window)).toBe('joined');
    expect(previewAcquisitionOutcome(e,[refunded,p],window)).toBe('joined');
  });
  it('recomputes a previously confirmed preview when the purchase reverses',()=>{
    expect(previewAcquisitionOutcome(e,[p],window)).toBe('first_purchase_confirmed');
    expect(previewAcquisitionOutcome(e,[{...p,paymentStatus:'reversed'}],window)).toBe('joined');
  });
  it('does not infer a zero-day refund review window',()=>{
    expect(previewAcquisitionOutcome(e,[p],{...window,refundReviewMs:0})).toBe('excluded');
    expect(previewAcquisitionFunnel('destination',[e],[p],{...window,refundReviewMs:-1})).toBeNull();
  });
  it('returns tenant-scoped aggregate counts only, with no duplicated relationships',()=>{
    const other: AcquisitionEvidence={...e,destinationBusinessId:'foreign'};
    expect(previewAcquisitionFunnel('destination',[e,e,other],[p,p],window)).toEqual({
      joined:1,firstPurchasePending:0,firstPurchaseConfirmed:1,repeatPurchaseConfirmed:0,
      conversionRate:1,repeatRate:0,
    });
    const ambiguous={...e,exitId:'another-exit'};
    expect(previewAcquisitionFunnel('destination',[e,ambiguous],[p],window)).toMatchObject({
      joined:0,conversionRate:null,repeatRate:null,
    });
  });
  it('does not invent conversion percentages when the denominator is empty',()=>{
    expect(previewAcquisitionFunnel('destination',[],[],window)).toMatchObject({conversionRate:null,repeatRate:null});
  });
});

describe('PCA-07/08 economic and operational acceptance boundary',()=>{
  const outcomes: CandidateAcquisitionOutcome[]=['excluded','joined','first_purchase_pending','first_purchase_confirmed','repeat_purchase_confirmed'];
  it.each(outcomes)('never mints or authorizes credits from %s',outcome=>{
    const result=assessAcquisitionCreditReadiness(outcome);
    expect(result.decision).toBe('blocked');
    expect(result.blockers).toContain('PC_ECON_2_NOT_APPROVED');
    expect(result).not.toHaveProperty('awardUnits');
    expect(result).not.toHaveProperty('invoiceDiscount');
  });
  it('does not confuse a successful synthetic conversion with operational acceptance',()=>{
    expect(previewAcquisitionOutcome(e,[p],window)).toBe('first_purchase_confirmed');
    expect(currentContinuityAcceptanceBoundary()).toMatchObject({
      operationalAcceptance:'not_established',customerRedistribution:'not_authorized',acquisitionCredits:'not_authorized',
    });
    expect(currentContinuityAcceptanceBoundary().blockers).toContain('VERIFIED_EXIT_AND_COHORT_NOT_ACCEPTED');
  });
});
