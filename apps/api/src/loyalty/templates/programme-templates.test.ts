import { describe, expect, it } from 'vitest';
import { instantiateTemplate, listTemplates, PROGRAMME_TEMPLATES } from './programme-templates';

const ctx = { currency: 'KWD' };
const reward = '3f2b8c1e-5d4a-4b7e-9c1a-2e6f7a8b9c0d';

describe('programme templates', () => {
  it('lists only available programme types', () => {
    expect(listTemplates().map((t) => t.id)).toEqual(['stamp_card', 'fixed_points_per_purchase', 'spend_and_earn']);
  });
  it('instantiates a stamp card only with explicit reward and expiry', () => {
    expect(instantiateTemplate('stamp_card', {}, ctx)).toMatchObject({ ok: false, errors: [{ code: 'REQUIRED_INPUT', path: 'rewardId' }] });
    expect(instantiateTemplate('stamp_card', { rewardId: reward }, ctx)).toMatchObject({ ok: false, errors: [{ path: 'stampExpiryDays' }] });
    const ok = instantiateTemplate('stamp_card', { rewardId: reward, stampExpiryDays: null }, ctx);
    expect(ok).toMatchObject({ ok: true, programType: 'LP-01', config: { stampThreshold: 8, stampExpiryDays: null, resetPolicy: 'on_completion' } });
  });
  it('normalises exact money through the existing validator (KWD three decimals)', () => {
    const r = instantiateTemplate('fixed_points_per_purchase', { minimumPurchaseAmount: '2.5' }, ctx);
    expect(r).toMatchObject({ ok: true, config: { pointsPerPurchase: 10, minimumPurchaseAmount: '2.500' } });
  });
  it('lets the business override suggestions but refuses unknown or engine-internal fields', () => {
    expect(instantiateTemplate('spend_and_earn', { pointsPerCurrencyUnit: '2' }, ctx)).toMatchObject({ ok: true, config: { pointsPerCurrencyUnit: '2' } });
    for (const key of ['legacy', 'rounding', 'resetPolicy', 'balance']) {
      expect(instantiateTemplate('spend_and_earn', { [key]: 'x' }, ctx)).toMatchObject({ ok: false, errors: [{ code: 'FIELD_NOT_ALLOWED' }] });
    }
  });
  it('rejects invalid overrides via the existing validator', () => {
    expect(instantiateTemplate('stamp_card', { rewardId: reward, stampExpiryDays: 30, stampThreshold: 1 }, ctx)).toMatchObject({ ok: false });
    expect(instantiateTemplate('fixed_points_per_purchase', { pointsPerPurchase: 0 }, ctx)).toMatchObject({ ok: false });
  });
  it('refuses an unknown template', () => {
    expect(instantiateTemplate('nope', {}, ctx)).toMatchObject({ ok: false, errors: [{ code: 'TEMPLATE_UNAVAILABLE' }] });
  });
  it('carries no prices or competitor names', () => {
    const text = JSON.stringify(PROGRAMME_TEMPLATES).toLowerCase();
    for (const banned of ['price', 'starbucks', 'stocard', 'fidall', 'kwd']) expect(text).not.toContain(banned);
  });
});
