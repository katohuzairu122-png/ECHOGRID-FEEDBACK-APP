import {describe,it,expect} from 'vitest';
import {compileCampaign} from './template-registry';
import type {Terms} from './policy';
const terms:Terms={id:'c',merchantId:'m',currency:'KWD',rewardMinor:1000,quantity:100,maxHeld:2,starts:1,ends:100,branches:['b'],rules:[{kind:'referral',count:2}],minRedeemMinor:3000,funding:'merchant'};
describe('template registry',()=>{
 it('compiles referral',()=>expect(compileCampaign({template:'referral',version:1,terms}).terms.quantity).toBe(100));
 it('rejects mismatched rules',()=>expect(()=>compileCampaign({template:'survey',version:1,terms})).toThrow());
 it('requires combined conditions',()=>expect(()=>compileCampaign({template:'combined',version:1,terms})).toThrow());
});

describe('product_promotion template (TCSA-06-R01)', () => {
  const product = { name: 'Beans', reference: 'SKU', regularUnitMinor: 5000, promoUnitMinor: 3500, maxPerCustomer: 2 };
  const terms = { id: 'p', merchantId: 'm', currency: 'KWD', rewardMinor: 1500, quantity: 5, maxHeld: 2, starts: 1, ends: 10, branches: ['b'], rules: [{ kind: 'purchase' as const, count: 1, productId: 'SKU' }], minRedeemMinor: 0, funding: 'merchant' as const, product };
  it('compiles a consistent native promotion', () => { expect(compileCampaign({ template: 'product_promotion', version: 1, terms }).terms.product?.name).toBe('Beans'); });
  it('refuses inconsistent pricing, a per-customer cap above the quantity, a missing product and a product on another template', () => {
    for (const t of [{ ...terms, rewardMinor: 1 }, { ...terms, product: { ...product, promoUnitMinor: 5000 }, rewardMinor: 0 }, { ...terms, product: { ...product, maxPerCustomer: 9 } }, { ...terms, product: undefined }, { ...terms, minRedeemMinor: 5 }])
      expect(() => compileCampaign({ template: 'product_promotion', version: 1, terms: t as never })).toThrow();
    expect(() => compileCampaign({ template: 'repeat_purchase', version: 1, terms: { ...terms, rules: [{ kind: 'purchase', count: 2 }] } })).toThrow('invalid_product');
  });
  it('allows a survey condition next to the sale but never a community one', () => {
    const survey = { kind: 'survey' as const, count: 1, surveyId: 's' };
    expect(() => compileCampaign({ template: 'product_promotion', version: 1, terms: { ...terms, rules: [...terms.rules, survey] } })).not.toThrow();
    expect(() => compileCampaign({ template: 'product_promotion', version: 1, terms: { ...terms, rules: [...terms.rules, { kind: 'community', count: 1 }] } })).toThrow();
  });
});
