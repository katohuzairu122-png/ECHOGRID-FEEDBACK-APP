import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../../lib/errors';
import { bonusFor, parsePromotion, simulatePromotion, type PromotionDefinition, type PromotionSample } from './promotion';
import { isPromotionsEnabled } from './promotion-flag';
import { promotionRoutes } from './promotion.routes';

const mult = { kind: 'points_multiplier', name: 'Double points', startsAt: '2026-12-01T00:00:00Z', endsAt: '2026-12-31T00:00:00Z', minPurchase: null, customerCap: null, budgetPoints: null, multiplier: '2' };
const fixed = { kind: 'fixed_bonus', name: 'Bonus', startsAt: '2026-12-01T00:00:00Z', endsAt: null, minPurchase: '5.000', customerCap: 2, budgetPoints: 100, bonusPoints: 50 };
const def = (x: unknown) => { const p = parsePromotion(x); if (!p.ok) throw new Error(p.errors.join()); return p.definition; };
const sample = (o: Partial<PromotionSample> = {}): PromotionSample => ({ businessId: 'b1', now: new Date('2026-12-10T00:00:00Z'), purchaseAmount: '10.000', basePoints: 10, customerAwardsInPeriod: 0, spentPoints: 0, existingAwardKeys: new Set(), awardKey: 'k1', ...o });

describe('parsePromotion', () => {
  it('accepts both kinds and rejects unknown fields and kinds', () => {
    expect(parsePromotion(mult).ok).toBe(true);
    expect(parsePromotion(fixed).ok).toBe(true);
    expect(parsePromotion({ ...mult, extra: 1 }).ok).toBe(false);
    expect(parsePromotion({ ...mult, kind: 'free_item' }).ok).toBe(false);
  });
  it('rejects bad multipliers, dates and money', () => {
    for (const m of ['1', '0.5', '10.001', '2.0001', '-2', '1e1']) expect(parsePromotion({ ...mult, multiplier: m }).ok, m).toBe(false);
    expect(parsePromotion({ ...mult, endsAt: '2026-11-30T00:00:00Z' }).ok).toBe(false);
    expect(parsePromotion({ ...mult, startsAt: 'yesterday' }).ok).toBe(false);
    expect(parsePromotion({ ...fixed, minPurchase: '1.5555' }).ok).toBe(false);
    expect(parsePromotion({ ...fixed, bonusPoints: 0 }).ok).toBe(false);
  });
});

describe('bonusFor (exact, whole points)', () => {
  it('multiplies with floor and no floating point', () => {
    expect(bonusFor(def(mult), 10)).toBe(10);
    expect(bonusFor(def({ ...mult, multiplier: '1.5' }), 5)).toBe(2); // 7.5 -> 7, bonus 2
    expect(bonusFor(def({ ...mult, multiplier: '1.001' }), 999)).toBe(0);
    expect(bonusFor(def({ ...mult, multiplier: '10' }), 1_000_000_000)).toBe(9_000_000_000);
    expect(bonusFor(def(fixed), 3)).toBe(50);
  });
  it('refuses an invalid base', () => {
    expect(() => bonusFor(def(mult), -1)).toThrow();
    expect(() => bonusFor(def(mult), 1.5)).toThrow();
  });
});

describe('simulatePromotion', () => {
  it('always reports a refusal from the overlay engine while the policy is unapproved', () => {
    const r = simulatePromotion(def(mult), sample());
    expect(r.wouldAward).toBe(10);
    expect(r.live).toEqual({ ok: false, reason: 'POLICY_UNAPPROVED', policyVersion: 0 });
  });
  it('applies the minimum purchase exactly', () => {
    expect(simulatePromotion(def(fixed), sample({ purchaseAmount: '4.999' })).wouldAward).toBe(0);
    expect(simulatePromotion(def(fixed), sample({ purchaseAmount: '4.999' })).notes).toEqual(['BELOW_MINIMUM_PURCHASE']);
    expect(simulatePromotion(def(fixed), sample({ purchaseAmount: '5' })).wouldAward).toBe(50);
  });
  it('delegates window, cap, budget, duplicate and tenant boundaries to the overlay engine (approved policy)', () => {
    const approved = { version: 3, status: 'approved' as const };
    expect(simulatePromotion(def(mult), sample(), approved).live).toEqual({ ok: true, policyVersion: 3 });
    const reason = (s: PromotionSample, d = mult) => { const l = simulatePromotion(def(d), s, approved).live; return l.ok ? 'ok' : l.reason; };
    expect(reason(sample({ now: new Date('2026-11-30T00:00:00Z') }))).toBe('NOT_YET_ACTIVE');
    expect(reason(sample({ now: new Date('2026-12-31T00:00:00Z') }))).toBe('EXPIRED');
    expect(reason(sample({ existingAwardKeys: new Set(['k1']) }))).toBe('DUPLICATE_AWARD');
    expect(reason(sample({ customerAwardsInPeriod: 2 }), fixed as never)).toBe('CUSTOMER_CAP_REACHED');
    expect(reason(sample({ spentPoints: 60, purchaseAmount: '9' }), fixed as never)).toBe('BUDGET_EXHAUSTED');
  });
  it('never mutates or selects: no stacking or winner API exists on this module', async () => {
    const mod = await import('./promotion');
    expect(Object.keys(mod).filter((k) => /select|stack|winner|award$/i.test(k))).toEqual([]);
  });
});

describe('flag and routes', () => {
  const app = new Hono();
  app.onError((err, c) => (err instanceof AppError ? c.json({ success: false }, err.status as 404) : c.json({ success: false }, 500)));
  app.route('/p', promotionRoutes);
  it('is enabled only by the exact string "true"', () => {
    expect(isPromotionsEnabled({})).toBe(false);
    for (const v of ['', 'TRUE', '1', ' true']) expect(isPromotionsEnabled({ LOYALTY_PROMOTIONS_ENABLED: v })).toBe(false);
    expect(isPromotionsEnabled({ LOYALTY_PROMOTIONS_ENABLED: 'true' })).toBe(true);
  });
  it('is a generic 404 before authentication when off', async () => {
    const res = await app.request('/p/preview', { method: 'POST', headers: { Authorization: 'Bearer x' }, body: '{}' }, {});
    expect(res.status).toBe(404);
  });
  it('exposes the preview and the lifecycle/read paths, and no path that awards or evaluates a purchase', () => {
    const paths = (promotionRoutes as unknown as { routes: { method: string; path: string }[] }).routes.filter((r) => r.method !== 'ALL');
    expect([...new Set(paths.map((r) => `${r.method} ${r.path}`))]).toEqual([
      'POST /preview', 'POST /', 'GET /', 'GET /:id', 'POST /:id/activate', 'POST /:id/pause', 'POST /:id/end', 'GET /:id/awards',
    ]);
  });
});
void (undefined as unknown as PromotionDefinition);

describe('CCP-OD-02 stacksWith', () => {
  const base = { name: 'p', kind: 'fixed_bonus', bonusPoints: 5, startsAt: '2026-12-01T00:00:00Z', endsAt: null, minPurchase: null, customerCap: null, budgetPoints: null };
  it('defaults to no stacking and accepts only uuids, at most 20', () => {
    const ok = parsePromotion(base);
    expect(ok.ok && ok.definition.stacksWith).toEqual([]);
    expect(parsePromotion({ ...base, stacksWith: ['00000000-0000-4000-8000-000000000001'] }).ok).toBe(true);
    expect(parsePromotion({ ...base, stacksWith: ['not-a-uuid'] }).ok).toBe(false);
    expect(parsePromotion({ ...base, stacksWith: Array.from({ length: 21 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`) }).ok).toBe(false);
  });
});
