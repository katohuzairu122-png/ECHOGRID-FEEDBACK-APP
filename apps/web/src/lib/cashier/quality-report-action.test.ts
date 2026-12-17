import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  ensure: vi.fn(),
  surface: [] as boolean[],
  enabled: true,
  redirect: vi.fn((to: string) => { throw Object.assign(new Error('NEXT_REDIRECT'), { digest: `NEXT_REDIRECT;replace;${to};307;` }); }),
}));
vi.mock('next/navigation', () => ({ redirect: m.redirect }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'fr' }));
vi.mock('../api-client', () => ({ apiFetch: m.apiFetch }));
vi.mock('../quality-report', () => ({ isQualityReportsPanelEnabled: () => m.enabled }));
vi.mock('./host-guard', () => ({ requireCashierOrigin: async () => undefined }));
vi.mock('./auth-api', () => ({ ensureCashierAccess: m.ensure }));

import { ApiError } from '../api-error';
import { isCashierSurface } from './surface';
import { cashierSubmitQualityReportAction } from './quality-report-action';

const form = (o: Record<string, string> = {}) => { const f = new FormData(); for (const [k, v] of Object.entries({ category: 'WRONG_TRANSLATION', description: 'The French label here is wrong.', deviceCategory: 'phone', ...o })) f.set(k, v); return f; };

beforeEach(() => {
  m.enabled = true; m.surface.length = 0;
  m.ensure.mockReset().mockResolvedValue(true);
  m.apiFetch.mockReset().mockImplementation(async () => { m.surface.push(isCashierSurface()); return { id: 'r1', duplicate: false }; });
});

describe('cashierSubmitQualityReportAction', () => {
  it('sends only the report route, under the cashier surface, with a fixed route and no form-supplied route or role', async () => {
    const f = form({ route: '/cashier/redeem', reporterRole: 'platform_staff' });
    expect(await cashierSubmitQualityReportAction({}, f)).toEqual({ ok: 'sent' });
    expect(m.apiFetch).toHaveBeenCalledTimes(1);
    const [path, init] = m.apiFetch.mock.calls[0] as [string, { method: string; body: string }];
    expect(path).toBe('/staff-quality-reports');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body) as { context: { route: string; locale: string }; reporterRole?: unknown };
    expect(body.context.route).toBe('/cashier/account');
    expect(body.context.locale).toBe('fr');
    expect(body.reporterRole).toBeUndefined();
    expect(m.surface).toEqual([true]);
  });
  it('reports a duplicate', async () => {
    m.apiFetch.mockResolvedValueOnce({ id: 'r1', duplicate: true });
    expect(await cashierSubmitQualityReportAction({}, form())).toEqual({ ok: 'duplicate' });
  });
  it('is unavailable while the control is off, and sends nothing', async () => {
    m.enabled = false;
    expect(await cashierSubmitQualityReportAction({}, form())).toEqual({ error: 'unavailable' });
    expect(m.apiFetch).not.toHaveBeenCalled();
  });
  it('never sends the confidential category or an invalid report', async () => {
    expect(await cashierSubmitQualityReportAction({}, form({ category: 'SECURITY_VULNERABILITY' }))).toEqual({ error: 'confidential' });
    expect(await cashierSubmitQualityReportAction({}, form({ description: 'x' }))).toEqual({ error: 'invalid' });
    expect(m.apiFetch).not.toHaveBeenCalled();
  });
  it('sends the cashier to sign-in when the session is gone', async () => {
    m.ensure.mockResolvedValue(false);
    await expect(cashierSubmitQualityReportAction({}, form())).rejects.toThrow('NEXT_REDIRECT');
    expect(m.redirect).toHaveBeenCalledWith('/cashier/login');
    expect(m.apiFetch).not.toHaveBeenCalled();
  });
  it('maps API refusals', async () => {
    m.apiFetch.mockRejectedValueOnce(new ApiError('x', 429, 'RATE_LIMITED'));
    expect(await cashierSubmitQualityReportAction({}, form())).toEqual({ error: 'limit' });
    m.apiFetch.mockRejectedValueOnce(new ApiError('x', 404, 'NOT_FOUND'));
    expect(await cashierSubmitQualityReportAction({}, form())).toEqual({ error: 'unavailable' });
  });
});
