import {describe,it,expect} from 'vitest';
import {compileCampaign} from './template-registry';
import type {Terms} from './policy';
const terms:Terms={id:'c',merchantId:'m',currency:'KWD',rewardMinor:1000,quantity:100,maxHeld:2,starts:1,ends:100,branches:['b'],rules:[{kind:'referral',count:2}],minRedeemMinor:3000,funding:'merchant'};
describe('template registry',()=>{
 it('compiles referral',()=>expect(compileCampaign({template:'referral',version:1,terms}).terms.quantity).toBe(100));
 it('rejects mismatched rules',()=>expect(()=>compileCampaign({template:'survey',version:1,terms})).toThrow());
 it('requires combined conditions',()=>expect(()=>compileCampaign({template:'combined',version:1,terms})).toThrow());
});
