import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const h = vi.hoisted(() => ({
  pub: vi.fn(), staff: vi.fn(), cust: vi.fn(), hasStaff: vi.fn(), hasCust: vi.fn(), enabled: true, shots: false,
}));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'fr' }));
vi.mock('@/lib/public-api-client', () => ({ publicApiFetch: h.pub }));
vi.mock('@/lib/api-client', () => ({ apiFetch: h.staff, ApiError: class ApiError extends Error { constructor(public status: number) { super('x'); } } }));
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: h.cust }));
vi.mock('@/lib/session', () => ({ hasSession: h.hasStaff }));
vi.mock('@/lib/customer-session', () => ({ hasCustomerSession: h.hasCust }));
vi.mock('@/lib/quality-report', () => ({ isQualityReportsPanelEnabled: () => h.enabled, isQualityAttachmentsPanelEnabled: () => h.enabled && h.shots }));

import { submitQualityReportAction } from './quality-report';

const form = (o: Record<string, string> = {}) => { const f = new FormData(); for (const [k, v] of Object.entries({ category: 'WRONG_TRANSLATION', description: 'The French label here is wrong.', route: '/legal/terms', deviceCategory: 'phone', ...o })) f.set(k, v); return f; };

beforeEach(() => {
  vi.clearAllMocks(); h.enabled = true; h.shots = false; h.hasStaff.mockResolvedValue(false); h.hasCust.mockResolvedValue(false);
  h.pub.mockResolvedValue({ duplicate: false });
});

describe('anonymous report (signed out)', () => {
  it('sends only the closed contract to the public route, no session and no form-supplied identity', async () => {
    expect(await submitQualityReportAction({}, form({ email: 'a@b.test', reporterRole: 'platform_staff', anonymous: '1' }))).toEqual({ ok: 'sent' });
    expect(h.pub).toHaveBeenCalledTimes(1);
    const [path, init] = h.pub.mock.calls[0] as [string, { body: string }];
    expect(path).toBe('/public-quality-reports');
    const body = JSON.parse(init.body) as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['category', 'context', 'description']);
    expect(JSON.stringify(body)).not.toMatch(/a@b\.test|platform_staff/);
    expect(h.staff).not.toHaveBeenCalled(); expect(h.cust).not.toHaveBeenCalled();
  });
  it('reports a duplicate', async () => {
    h.pub.mockResolvedValueOnce({ duplicate: true });
    expect(await submitQualityReportAction({}, form())).toEqual({ ok: 'duplicate' });
  });
  it('answers a filled honeypot with a quiet success and sends nothing', async () => {
    expect(await submitQualityReportAction({}, form({ website: 'http://spam.test' }))).toEqual({ ok: 'sent' });
    expect(h.pub).not.toHaveBeenCalled();
  });
  it('refuses a page outside the public allow-list, the confidential category, and a description over the anonymous limit', async () => {
    expect(await submitQualityReportAction({}, form({ route: '/dashboard' }))).toEqual({ error: 'unavailable' });
    expect(await submitQualityReportAction({}, form({ route: '/login' }))).toEqual({ error: 'unavailable' });
    expect(await submitQualityReportAction({}, form({ category: 'SECURITY_VULNERABILITY' }))).toEqual({ error: 'confidential' });
    expect(await submitQualityReportAction({}, form({ description: 'x'.repeat(501) }))).toEqual({ error: 'invalid' });
    expect(h.pub).not.toHaveBeenCalled();
  });
  it('is unavailable while the control is off', async () => {
    h.enabled = false;
    expect(await submitQualityReportAction({}, form())).toEqual({ error: 'unavailable' });
    expect(h.pub).not.toHaveBeenCalled();
  });
  it('a signed-in person never takes the anonymous path', async () => {
    h.hasStaff.mockResolvedValue(true); h.staff.mockResolvedValue({ id: 'r1', duplicate: false });
    expect(await submitQualityReportAction({}, form({ route: '/dashboard' }))).toEqual({ ok: 'sent' });
    expect(h.pub).not.toHaveBeenCalled();
  });
  describe('optional screenshot (MASTER-05)', () => {
    // jsdom's File has no arrayBuffer(); the real server runtime does, so the test supplies it.
    const withBytes = (file: File) => Object.defineProperty(file, 'arrayBuffer', { value: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer }) as File;
    const png = () => withBytes(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'a.png', { type: 'image/png' }));
    const withShot = (file: File) => { const f = form({ route: '/dashboard' }); f.set('screenshot', file); return f; };
    beforeEach(() => { h.shots = true; h.hasStaff.mockResolvedValue(true); h.staff.mockResolvedValue({ id: 'r1', duplicate: false }); });
    it('uploads after the report exists, with the declared image type, and never before', async () => {
      expect(await submitQualityReportAction({}, withShot(png()))).toEqual({ ok: 'sent' });
      expect(h.staff).toHaveBeenCalledTimes(2);
      expect(h.staff.mock.calls[1]?.[0]).toBe('/staff-quality-reports/r1/attachments');
      expect(h.staff.mock.calls[1]?.[1]?.headers).toEqual({ 'Content-Type': 'image/png' });
    });
    it('keeps the report sent and says the image was not saved when the upload fails or the file is wrong', async () => {
      h.staff.mockResolvedValueOnce({ id: 'r1', duplicate: false }).mockRejectedValueOnce(new Error('boom'));
      expect(await submitQualityReportAction({}, withShot(png()))).toEqual({ ok: 'sent', screenshot: 'not_saved' });
      h.staff.mockReset(); h.staff.mockResolvedValue({ id: 'r1', duplicate: false });
      expect(await submitQualityReportAction({}, withShot(new File(['x'], 'a.gif', { type: 'image/gif' })))).toEqual({ ok: 'sent', screenshot: 'not_saved' });
      expect(h.staff).toHaveBeenCalledTimes(1);
    });
    it('sends no screenshot while the screenshot control is off, and none for a duplicate', async () => {
      h.shots = false;
      await submitQualityReportAction({}, withShot(png()));
      expect(h.staff).toHaveBeenCalledTimes(1);
      h.shots = true; h.staff.mockReset(); h.staff.mockResolvedValue({ id: 'r1', duplicate: true });
      expect(await submitQualityReportAction({}, withShot(png()))).toEqual({ ok: 'duplicate' });
      expect(h.staff).toHaveBeenCalledTimes(1);
    });
  });
});
