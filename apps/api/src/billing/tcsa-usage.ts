import {evaluateCommercial,type CommercialCapability,type CommercialGrant} from '../entitlements/tcsa-commercial';
import type {BusinessEntitlementContext,PlanEntitlements} from '../entitlements/entitlement-gate';
export interface UsageRequest {merchantId:string; capability:CommercialCapability; key:string; units:number}
export interface UsageRecord extends UsageRequest {period:string}
export interface UsageTransaction {
 // Lock merchant subscription and current billing period before reading usage; all callers share this lock.
 lockAccount(merchantId:string):Promise<{context:BusinessEntitlementContext;period:string;plans:readonly PlanEntitlements[];grants:readonly CommercialGrant[]}|null>;
 findEvent(merchantId:string,key:string):Promise<UsageRecord|null>;
 count(merchantId:string,period:string,capability:CommercialCapability):Promise<number>;
 insert(event:UsageRecord):Promise<void>;
}
export interface UsageStore {transaction<T>(fn:(tx:UsageTransaction)=>Promise<T>):Promise<T>}
// Call from an authorized server-side operation; compose with its transaction, not a separate commit.
export async function consumeUsage(tx:UsageTransaction,r:UsageRequest):Promise<{period:string;replayed:boolean}>{
 if(!r.merchantId||!r.key||!Number.isSafeInteger(r.units)||r.units<=0)throw Error('invalid_usage');
 const account=await tx.lockAccount(r.merchantId);if(!account||!account.period)throw Error('account_unavailable');
 const prior=await tx.findEvent(r.merchantId,r.key);
 if(prior){if(prior.merchantId!==r.merchantId||prior.capability!==r.capability||prior.units!==r.units)throw Error('idempotency_conflict');return {period:prior.period,replayed:true};}
 const used=await tx.count(r.merchantId,account.period,r.capability);
 const decision=evaluateCommercial(r.capability,account.context,account.plans,account.grants,used,r.units);
 if(!decision.allowed)throw Error(decision.reason);
 await tx.insert({...r,period:account.period});return {period:account.period,replayed:false};
}
export type Rate={currency:string;unitMinor:number;maxUnits:number;approved:boolean};
// Quote only; never charge or mutate Stripe. Rate must originate in an approved contract.
export function quoteUsage(rate:Rate,units:number){if(!rate.approved||! /^[A-Z]{3}$/.test(rate.currency)||![rate.unitMinor,rate.maxUnits,units].every(n=>Number.isSafeInteger(n)&&n>=0)||units>rate.maxUnits)throw Error('rate_denied');const amountMinor=units*rate.unitMinor;if(!Number.isSafeInteger(amountMinor))throw Error('amount_overflow');return {currency:rate.currency,amountMinor};}
export function transitionPolicy(state:BusinessEntitlementContext['subscription'],approvedTarget:boolean){return {allowNewPremiumUsage:approvedTarget&&(state==='active'||state==='grace'),preserveRecords:true as const,preserveEarnedRewards:true as const,deleteMemberships:false as const};}
