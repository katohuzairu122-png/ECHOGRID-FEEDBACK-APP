import {describe,it,expect} from 'vitest';
import {activate,redemption,selectEvidence, type Terms,type Ticket,type Evidence} from './policy';
const t:Terms={id:'c',merchantId:'m',currency:'KWD',rewardMinor:1000,quantity:100,maxHeld:2,starts:1,ends:100,branches:['b'],rules:[{kind:'referral',count:2}],minRedeemMinor:3000,funding:'merchant'};
const ticket:Ticket={id:'t',campaignId:'c',customerId:'u',claimedAt:2,state:'claimed'};
const ref=(id:string):Evidence=>({id,kind:'referral',customerId:'u',campaignId:'c',verified:true,occurredAt:3,newNetworkIdentity:true,referredId:id});
describe('merchant campaign policy',()=>{it('requires distinct referrals',()=>expect(()=>activate(t,ticket,[ref('a'),ref('a')],4)).toThrow());it('rejects self referral',()=>expect(()=>activate(t,ticket,[ref('u'),ref('a')],4)).toThrow());it('redeems without platform liability',()=>{const a=activate(t,ticket,[ref('a'),ref('b')],4);expect(redemption(t,a,{merchantId:'m',branchId:'b',customerId:'u',currency:'KWD',amountMinor:3000,now:5}).tentashipLiabilityMinor).toBe(0);expect(()=>redemption(t,a,{merchantId:'other',branchId:'b',customerId:'u',currency:'KWD',amountMinor:3000,now:5})).toThrow();});});
describe('selectEvidence',()=>{
 const t:Terms={id:'c',merchantId:'m',currency:'KWD',rewardMinor:1000,quantity:10,maxHeld:2,starts:1,ends:100,branches:['b'],rules:[{kind:'referral',count:2}],minRedeemMinor:0,funding:'merchant'};
 const ev=(id:string,over:Partial<Evidence>={}):Evidence=>({id:'e'+id,kind:'referral',customerId:'u',campaignId:'c',verified:true,occurredAt:3,newNetworkIdentity:true,referredId:id,...over});
 it('returns exactly the evidence needed and skips unusable events',()=>{
  const chosen=selectEvidence(t,'u',2,[ev('a'),ev('a'),ev('x',{verified:false}),ev('u'),ev('b'),ev('c')]);
  expect(chosen.map(e=>e.referredId)).toEqual(['a','b']);
 });
 it('returns less than required when evidence is short (caller still fails via qualifies)',()=>{expect(selectEvidence(t,'u',2,[ev('a')])).toHaveLength(1);});
});
