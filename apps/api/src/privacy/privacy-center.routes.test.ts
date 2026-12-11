import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { errorHandler } from '../lib/error-handler';
import { privacyCenterRoutes, isPrivacyCenterEnabled } from './privacy-center.routes';

/** LEGAL-CENTER-01H: the whole surface is a generic 404 unless the gate is exactly "true", and authentication still precedes any data. */
const call = (env: Record<string, unknown>, method: string, path: string) => {
  const app = new Hono();
  app.onError(errorHandler as unknown as Parameters<typeof app.onError>[0]);
  app.route('/privacy-center', privacyCenterRoutes);
  return app.request(`/privacy-center${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? null : '{}' }, env);
};

describe('privacy center gate', () => {
  it('is enabled only by the exact string "true"', () => {
    for (const v of [undefined, '', 'TRUE', '1', 'yes', 'false']) expect(isPrivacyCenterEnabled({ PRIVACY_CENTER_ENABLED: v })).toBe(false);
    expect(isPrivacyCenterEnabled({ PRIVACY_CENTER_ENABLED: 'true' })).toBe(true);
  });
  it('answers 404 on every route when off, before authentication', async () => {
    for (const [m, p] of [['GET', '/'], ['PUT', '/preferences/platform-marketing'], ['POST', '/preferences/community-discoverability/withdraw'], ['POST', '/requests'], ['POST', '/requests/PRV-AAAAAAAAAAAA/cancel']] as const) {
      expect((await call({}, m, p)).status).toBe(404);
    }
  });
  it('requires a customer session when on (no anonymous access)', async () => {
    const res = await call({ PRIVACY_CENTER_ENABLED: 'true' }, 'GET', '/');
    expect([401, 403]).toContain(res.status);
  });
});
