import {describe,it,expect} from 'vitest';
import {activate,redemption,type Terms,type Ticket,type Evidence} from './policy';
import {compileCampaign} from './template-registry';
import {externalDeliveryAllowed} from './publication';
import {quoteProductOffer,type ProductOffer,type VerifiedLine} from './product-promotion';
import {quoteUsage,transitionPolicy} from '../../billing/tcsa-usage';
const terms:Terms={id:'c',merchantId:'m',currency:'KWD',rewardMinor:1000,quantity:100,maxHeld:2,starts:1,ends:100,branches:['b'],rules:[{kind:'referral',count:2}],minRedeemMinor:3000,funding:'merchant'};
const ticket:Ticket={id:'t',campaignId:'c',customerId:'u',claimedAt:2,state:'claimed'};
const evidence=(id:string):Evidence=>({id,kind:'referral',customerId:'u',campaignId:'c',verified:true,occurredAt:3,newNetworkIdentity:true,referredId:id});
describe('TCSA cross-module policy',()=>{
 it('requires two distinct referrals and rejects self-referral',()=>{expect(()=>activate(terms,ticket,[evidence('a'),evidence('a'),evidence('u')],4)).toThrow();expect(activate(terms,ticket,[evidence('a'),evidence('b')],4).state).toBe('active');});
 it('rejects foreign merchant and expired redemption',()=>{const t=activate(terms,ticket,[evidence('a'),evidence('b')],4);const p={merchantId:'m',branchId:'b',customerId:'u',currency:'KWD',amountMinor:3000,now:5};expect(()=>redemption(terms,t,{...p,merchantId:'other'})).toThrow();expect(()=>redemption(terms,t,{...p,now:100})).toThrow();expect(redemption(terms,t,p)).toMatchObject({payableMinor:2000,tentashipLiabilityMinor:0});});
 it('rejects invalid template conditions',()=>{expect(()=>compileCampaign({template:'combined',version:1,terms})).toThrow();});
 it('honors messaging opt-out',()=>{expect(externalDeliveryAllowed({optedIn:true,optedOut:true,providerEnabled:true})).toBe(false);});
 it('keeps merchant promotion separate from platform charges',()=>{const o:ProductOffer={id:'o',merchantId:'m',productId:'p',currency:'KWD',branchIds:['b'],starts:1,ends:100,promotionalUnitMinor:1500,maxUnits:10,maxUnitsPerCustomer:2,funding:'merchant'};const l:VerifiedLine={merchantId:'m',branchId:'b',productId:'p',currency:'KWD',customerId:'u',purchaseId:'x',lineId:'l',regularUnitMinor:2500,units:1,reversed:false};expect(quoteProductOffer(o,l,5,0,0)).toEqual({payableMinor:1500,discountMinor:1000,tentashipLiabilityMinor:0});expect(()=>quoteProductOffer(o,{...l,reversed:true},5,0,0)).toThrow();});
 it('fails closed on unapproved rates and preserves earned benefits',()=>{expect(()=>quoteUsage({currency:'USD',unitMinor:2,maxUnits:10,approved:false},1)).toThrow();expect(transitionPolicy('past_due',true)).toMatchObject({allowNewPremiumUsage:false,preserveEarnedRewards:true,preserveRecords:true});});
});
