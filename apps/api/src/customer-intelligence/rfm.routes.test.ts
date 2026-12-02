import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { AppError } from '../lib/errors';
import { isCustomerIntelligenceEnabled } from './rfm-flag';
import { rfmRoutes } from './rfm.routes';
import { canonicalJson, parseRfmConfig } from './rfm-config.service';

const app = new Hono();
app.onError((err, c) => (err instanceof AppError ? c.json({ success: false, error: { code: err.code } }, err.status as 404) : c.json({ success: false }, 500)));
app.route('/customer-intelligence', rfmRoutes);

describe('RFM control and routes (CONT-04)', () => {
  it('is enabled only by the exact string "true"', () => {
    expect(isCustomerIntelligenceEnabled({})).toBe(false);
    for (const v of ['', 'TRUE', '1', 'yes', ' true']) expect(isCustomerIntelligenceEnabled({ CUSTOMER_INTELLIGENCE_ENABLED: v }), v).toBe(false);
    expect(isCustomerIntelligenceEnabled({ CUSTOMER_INTELLIGENCE_ENABLED: 'true' })).toBe(true);
  });
  it('answers a generic 404 before authentication for every method and path when off', async () => {
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [method, path] of [['GET', '/rfm/configs'], ['POST', '/rfm/configs'], ['POST', `/rfm/configs/${id}/activate`], ['POST', `/rfm/configs/${id}/archive`], ['POST', '/rfm/preview'], ['GET', '/rfm/segments']] as const) {
      const res = await app.request(`/customer-intelligence${path}`, { method, headers: { Authorization: 'Bearer x' } }, {});
      expect(res.status, `${method} ${path}`).toBe(404);
    }
  });
  it('canonical JSON ignores key order and parseRfmConfig refuses non-objects', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
    for (const bad of [null, 'x', 5, [], {}]) expect(() => parseRfmConfig(bad)).toThrow(AppError);
  });
});
