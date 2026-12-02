import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';
import { isAutomationEnabled } from './automation-flag';
import { automationRoutes } from './automation.routes';
import { sanitiseFacts, contextFromFacts } from './automation.service';

const app = new Hono();
app.onError((err, c) => (err instanceof AppError ? c.json({ success: false, error: { code: err.code } }, err.status as 404) : c.json({ success: false }, 500)));
app.route('/automation', automationRoutes);

describe('automation control and routes (CONT-07)', () => {
  it('is enabled only by the exact string "true"', () => {
    expect(isAutomationEnabled({})).toBe(false);
    for (const v of ['', 'TRUE', '1', 'yes', ' true']) expect(isAutomationEnabled({ AUTOMATION_ENABLED: v }), v).toBe(false);
    expect(isAutomationEnabled({ AUTOMATION_ENABLED: 'true' })).toBe(true);
  });
  it('answers a generic 404 before authentication for every route when off', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [m, p] of [['GET', '/workflows'], ['POST', '/workflows'], ['POST', `/workflows/${id}/enable`], ['POST', `/workflows/${id}/pause`], ['POST', `/workflows/${id}/archive`], ['GET', '/runs'], ['GET', `/runs/${id}/steps`], ['POST', `/runs/${id}/cancel`]] as const) {
      const res = await app.request(`/automation${p}`, { method: m, headers: { Authorization: 'Bearer x' } }, {});
      expect(res.status, `${m} ${p}`).toBe(404);
    }
  });
  it('has no route that injects a trigger event', () => {
    const paths = (automationRoutes as unknown as { routes: { method: string; path: string }[] }).routes.map((r) => r.path).filter((p) => p !== '/*');
    for (const p of paths) expect(p).not.toMatch(/event|trigger|inject|fire/i);
  });
});

describe('event facts', () => {
  it('keeps only known, well-typed facts and defaults consent to none', () => {
    expect(sanitiseFacts(undefined)).toEqual({ consent: {} });
    expect(sanitiseFacts({ segment: 'loyal', tierId: 5, evil: 'x', purchaseAmountMinor: '1500', daysSinceLastPurchase: -1, consent: { email: true, sms: 'yes', fax: true } })).toEqual({ segment: 'loyal', purchaseAmountMinor: '1500', consent: { email: true } });
    expect(sanitiseFacts({ purchaseAmountMinor: '1.5' })).toEqual({ consent: {} });
  });
  it('builds a context with exact money as bigint', () => {
    expect(contextFromFacts({ purchaseAmountMinor: '12500', consent: { email: true } }).purchaseAmountMinor).toBe(12500n);
  });
});
