import { describe, expect, it } from 'vitest';
import { appealsEnabled, hasIndependentReviewGrant, independentlyEligible } from './independent-review';
import type { AppealEnv } from './independent-review';
import { appealInput, appealDecisionInput } from './support-appeals.service';
const reviewer='123e4567-e89b-42d3-a456-426614174000', other='123e4567-e89b-42d3-a456-426614174001';
const grant={userId:reviewer,permission:'support:independent-review',expiresAt:200,revoked:false};
const env:AppealEnv={ENVIRONMENT:'development',GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'true',GOV_ENG_APPEALS_SYNTHETIC_ENABLED:'true',GOV_ENG_INDEPENDENT_REVIEW_GRANTS:JSON.stringify([grant])};
describe('GOV-ENG-13 independent appeals',()=>{
 it('requires both switches in development and never opens shared environments',()=>{
   expect(appealsEnabled(env)).toBe(true);
   for(const ENVIRONMENT of ['staging','production'] as const)expect(appealsEnabled({...env,ENVIRONMENT})).toBe(false);
   expect(appealsEnabled({...env,GOV_ENG_SUPPORT_SYNTHETIC_ENABLED:'false'})).toBe(false);
 });
 it('requires an explicit active unique grant, not admin status',()=>{
   expect(hasIndependentReviewGrant(env,reviewer,100)).toBe(true);
   expect(hasIndependentReviewGrant(env,other,100)).toBe(false);
   expect(hasIndependentReviewGrant(env,reviewer,200)).toBe(false);
   for(const rows of [[grant,grant],[{...grant,revoked:true}],[{...grant,permission:'admin'}]])expect(hasIndependentReviewGrant({...env,GOV_ENG_INDEPENDENT_REVIEW_GRANTS:JSON.stringify(rows)},reviewer,100)).toBe(false);
 });
 it('rejects prior reviewers, absent evidence, missing identities and tenant conflicts',()=>{
   const valid={reviewerId:reviewer,priorReviewers:[other],tenantConflict:false,reporterConflict:false};
   expect(independentlyEligible(valid)).toBe(true);
   for(const change of [{priorReviewers:[reviewer]},{priorReviewers:[]},{priorReviewers:[null]},{tenantConflict:true},{reporterConflict:true}])expect(independentlyEligible({...valid,...change})).toBe(false);
 });
 it('accepts only bounded evidence review, not direct sanctions or client actors',()=>{
   expect(appealInput.safeParse({reason:'decision_error'}).success).toBe(true);
   expect(appealInput.safeParse({reason:'decision_error',customerId:other}).success).toBe(false);
   expect(appealDecisionInput.safeParse({outcome:'review_required',expectedRevision:0}).success).toBe(true);
   expect(appealDecisionInput.safeParse({outcome:'unban',expectedRevision:0}).success).toBe(false);
   expect(appealDecisionInput.safeParse({outcome:'upheld',expectedRevision:1}).success).toBe(false);
 });
});
