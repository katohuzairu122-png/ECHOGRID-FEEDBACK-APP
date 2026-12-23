// Pure domain policy: call only from authenticated server-side handlers.
export const templates = {
  referral: ['referral'], survey: ['survey'], purchase_feedback: ['purchase','survey'],
  market_research: ['survey'], community: ['community'], repeat_purchase: ['purchase'],
  minimum_spend: ['purchase'], product_launch: ['purchase'], product_trial: ['purchase'],
  product_validation: ['purchase','survey'], product_referral: ['referral','purchase'],
  product_promotion: ['purchase'],
  combined: []
} as const;
export type Kind = 'referral'|'survey'|'purchase'|'community';
export type Rule = {kind: Kind; count: number; productId?: string; surveyId?: string; minMinor?: number};
/** TCSA-06-R01 native product promotion: described in the campaign itself (no catalogue, no inventory system). `regularUnitMinor`/`promoUnitMinor` are per unit in the campaign currency; quantity (available units) and maxPerCustomer (units) bound the allocation. */
export type ProductSpec = {name:string; reference?:string; description?:string; imageUrl?:string; regularUnitMinor:number; promoUnitMinor:number; maxPerCustomer:number};
export type Terms = {product?:ProductSpec; id:string; merchantId:string; currency:string; rewardMinor:number; quantity:number; maxHeld:number; starts:number; ends:number; branches:readonly string[]; rules:readonly Rule[]; minRedeemMinor:number; funding:'merchant'};
const nat=(n:number)=>Number.isSafeInteger(n)&&n>=0;
export function validateProduct(t:Terms):void {
 const p=t.product;
 if(!p||!p.name.trim()||p.name.length>120||(p.reference!==undefined&&(!p.reference.trim()||p.reference.length>64))||(p.description!==undefined&&p.description.length>1000)||(p.imageUrl!==undefined&&!/^https:\/\/[^\s]{1,500}$/.test(p.imageUrl))
  ||![p.regularUnitMinor,p.promoUnitMinor,p.maxPerCustomer].every(nat)||!p.regularUnitMinor||p.promoUnitMinor>=p.regularUnitMinor||!p.maxPerCustomer||p.maxPerCustomer>t.quantity
  ||t.rewardMinor!==p.regularUnitMinor-p.promoUnitMinor||t.minRedeemMinor!==0) throw Error('invalid_product');
}
export function validate(t:Terms):void {
 if(!t.id||!t.merchantId||! /^[A-Z]{3}$/.test(t.currency)||t.funding!=='merchant'||![t.rewardMinor,t.quantity,t.maxHeld,t.starts,t.ends,t.minRedeemMinor].every(nat)||!t.rewardMinor||!t.quantity||!t.maxHeld||t.ends<=t.starts||!t.rules.length||!t.branches.length) throw Error('invalid_terms');
 const kinds=new Set<string>();
 for(const r of t.rules){if(!['referral','survey','purchase','community'].includes(r.kind)||kinds.has(r.kind)||!nat(r.count)||!r.count||(r.minMinor!==undefined&&!nat(r.minMinor))||(r.kind==='survey'&&!r.surveyId))throw Error('invalid_rule');kinds.add(r.kind);}
}
export type Evidence={id:string; kind:Kind; customerId:string; merchantId?:string; campaignId:string; verified:boolean; occurredAt:number; newNetworkIdentity?:boolean; referredId?:string; productId?:string; surveyId?:string; amountMinor?:number; currency?:string; reversed?:boolean};
// Evidence must be loaded from trusted stores; referral IDs must be reserved globally in the same transaction.
export function qualifies(t:Terms,customerId:string,claimedAt:number,events:readonly Evidence[]):boolean{
 validate(t);
 return t.rules.every(r=>{const seen=new Set<string>();for(const e of events){if(!e.verified||e.reversed||e.kind!==r.kind||e.customerId!==customerId||e.campaignId!==t.id||!nat(e.occurredAt)||e.occurredAt<claimedAt||e.occurredAt>=t.ends||!e.id)continue;
 if(r.kind==='referral'){if(!e.newNetworkIdentity||!e.referredId||e.referredId===customerId)continue;seen.add(e.referredId);continue;}
 if((r.kind==='purchase'||r.kind==='survey')&&e.merchantId!==t.merchantId)continue;
 if(r.kind==='survey'&&e.surveyId!==r.surveyId)continue;
 if(r.kind==='purchase'&&(e.currency!==t.currency||!nat(e.amountMinor??-1)||(e.amountMinor??0)<(r.minMinor??0)||(r.productId&&r.productId!==e.productId)))continue;
 seen.add(e.id);}return seen.size>=r.count;});
}
// Minimal evidence for activation: the first `count` distinct qualifying events per rule (never more), so surplus evidence stays available for another ticket.
export function selectEvidence(t:Terms,customerId:string,claimedAt:number,events:readonly Evidence[]):Evidence[]{
 validate(t);
 const chosen:Evidence[]=[];
 for(const r of t.rules){const seen=new Set<string>();for(const e of events){
 if(seen.size>=r.count)break;
 if(!e.verified||e.reversed||e.kind!==r.kind||e.customerId!==customerId||e.campaignId!==t.id||!nat(e.occurredAt)||e.occurredAt<claimedAt||e.occurredAt>=t.ends||!e.id)continue;
 if(r.kind==='referral'){if(!e.newNetworkIdentity||!e.referredId||e.referredId===customerId||seen.has(e.referredId))continue;seen.add(e.referredId);chosen.push(e);continue;}
 if((r.kind==='purchase'||r.kind==='survey')&&e.merchantId!==t.merchantId)continue;
 if(r.kind==='survey'&&e.surveyId!==r.surveyId)continue;
 if(r.kind==='purchase'&&(e.currency!==t.currency||!nat(e.amountMinor??-1)||(e.amountMinor??0)<(r.minMinor??0)||(r.productId&&r.productId!==e.productId)))continue;
 if(seen.has(e.id))continue;seen.add(e.id);chosen.push(e);}}
 return chosen;
}
export type Ticket={id:string;campaignId:string;customerId:string;claimedAt:number;state:'claimed'|'active'|'redeemed'|'expired'|'revoked'};
export function activate(t:Terms,ticket:Ticket,events:readonly Evidence[],now:number):Ticket{
 if(ticket.campaignId!==t.id||ticket.state!=='claimed'||now<t.starts||now>=t.ends||!qualifies(t,ticket.customerId,ticket.claimedAt,events.filter(e=>e.occurredAt<=now)))throw Error('activation_denied');return {...ticket,state:'active'};
}
export function redemption(t:Terms,ticket:Ticket,p:{merchantId:string;branchId:string;customerId:string;currency:string;amountMinor:number;now:number}){
 validate(t);if(ticket.state!=='active'||ticket.campaignId!==t.id||p.customerId!==ticket.customerId||p.merchantId!==t.merchantId||!t.branches.includes(p.branchId)||p.currency!==t.currency||!nat(p.amountMinor)||p.amountMinor<t.minRedeemMinor||p.amountMinor<t.rewardMinor||p.now<t.starts||p.now>=t.ends)throw Error('redemption_denied');
 return {ticket:{...ticket,state:'redeemed' as const},discountMinor:t.rewardMinor,payableMinor:p.amountMinor-t.rewardMinor,tentashipLiabilityMinor:0};
}
