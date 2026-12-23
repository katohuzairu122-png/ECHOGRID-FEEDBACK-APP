import {describe,it,expect} from 'vitest';
import {evaluateCommercial,type CommercialGrant} from './tcsa-commercial';
import type {PlanEntitlements} from './entitlement-gate';
const plans:PlanEntitlements[]=[{planId:'growth',features:['loyalty_programmes'],limits:{}}];
const grants:CommercialGrant[]=[{planId:'growth',capabilities:['campaign_publish'],limits:{campaign_publish:2}}];
const ctx={planId:'growth',subscription:'active' as const};
describe('commercial entitlement',()=>{
 it('allows approved capacity',()=>expect(evaluateCommercial('campaign_publish',ctx,plans,grants,1).allowed).toBe(true));
 it('denies exhausted capacity',()=>expect(evaluateCommercial('campaign_publish',ctx,plans,grants,2).allowed).toBe(false));
 it('denies absent grants',()=>expect(evaluateCommercial('campaign_publish',ctx,plans,[],0).allowed).toBe(false));
 it('denies inactive plan',()=>expect(evaluateCommercial('campaign_publish',{...ctx,subscription:'past_due'},plans,grants,0).allowed).toBe(false));
});
