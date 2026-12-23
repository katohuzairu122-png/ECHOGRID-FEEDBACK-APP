import { evaluateFeature, type BusinessEntitlementContext, type PlanEntitlements } from './entitlement-gate';
export const commercialCapabilities = ['survey_publish','campaign_publish','campaign_trial','referral_ticket','product_promotion','combined_campaign','usage_expansion'] as const;
export type CommercialCapability = typeof commercialCapabilities[number];
export type CommercialGrant = { planId: string; capabilities: readonly CommercialCapability[]; limits: Partial<Record<CommercialCapability,number>> };
// Supply only owner-approved grants from the existing server-side configuration.
export function evaluateCommercial(feature: CommercialCapability, context: BusinessEntitlementContext, plans: readonly PlanEntitlements[], grants: readonly CommercialGrant[], used: number, requested = 1): {allowed:boolean;reason:string} {
 const deny=(reason:string)=>({allowed:false,reason});
 if (!commercialCapabilities.includes(feature)) return deny('unknown_feature');
 const base=evaluateFeature('loyalty_programmes',context,plans);
 if (!base.allowed) return deny(base.reasons.join(','));
 if (!Number.isSafeInteger(used)||used<0||!Number.isSafeInteger(requested)||requested<=0) return deny('invalid_usage');
 const matching=grants.filter(g=>g.planId===context.planId);
 if(matching.length!==1) return deny('unapproved_grant');
 const grant=matching[0]!;
 if(!grant.capabilities.includes(feature)) return deny('feature_not_in_plan');
 const limit=grant.limits[feature];
 if(limit===undefined||!Number.isSafeInteger(limit)||limit<0) return deny('unapproved_limit');
 if(requested>limit-used) return deny('limit_reached');
 return {allowed:true,reason:'allowed'};
}
