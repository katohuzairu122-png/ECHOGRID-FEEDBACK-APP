import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ api: vi.fn(), cust: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { constructor(message: string, public status = 500, public code?: string) { super(message); } }
  return { apiFetch: h.api, ApiError };
});
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: h.cust }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: () => undefined }));
vi.mock('@/lib/quality-workspace', () => ({ isQualityReportsWebEnabled: () => process.env.QUALITY_REPORTS_ENABLED === 'true' }));
import { ApiError } from '@/lib/api-client';
import { reopenOwnQualityReportAction, transitionQualityReportAction } from './quality-workspace';

const ID = '33333333-3333-4333-8333-333333333333';
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
beforeEach(() => { vi.clearAllMocks(); process.env.QUALITY_REPORTS_ENABLED = 'true'; h.api.mockResolvedValue({}); h.cust.mockResolvedValue({}); });

describe('quality workspace actions', () => {
  it('does nothing while the control is off', async () => {
    process.env.QUALITY_REPORTS_ENABLED = 'false';
    expect(await transitionQualityReportAction({}, fd({ id: ID, to: 'TRIAGED' }))).toEqual({ error: 'unavailable' });
    expect(h.api).not.toHaveBeenCalled();
  });
  it('validates before calling the API: bad id, rejection without a reason, duplicate without an original', async () => {
    expect(await transitionQualityReportAction({}, fd({ id: 'x', to: 'TRIAGED' }))).toEqual({ error: 'invalid' });
    expect(await transitionQualityReportAction({}, fd({ id: ID, to: 'REJECTED' }))).toEqual({ error: 'invalid' });
    expect(await transitionQualityReportAction({}, fd({ id: ID, to: 'DUPLICATE' }))).toEqual({ error: 'invalid' });
    expect(h.api).not.toHaveBeenCalled();
  });
  it('sends only the closed fields to the transition route', async () => {
    expect(await transitionQualityReportAction({}, fd({ id: ID, to: 'RESOLVED', note: 'n', publicMessage: 'm', extra: 'ignored' }))).toEqual({ ok: 'saved' });
    const [path, init] = h.api.mock.calls[0]!;
    expect(path).toBe(`/platform/quality-reports/${ID}/transition`);
    expect(JSON.parse((init as { body: string }).body)).toEqual({ to: 'RESOLVED', note: 'n', publicMessage: 'm' });
  });
  it('maps API refusals to specific states', async () => {
    h.api.mockRejectedValueOnce(new ApiError('x', 409, 'VERIFIER_MUST_DIFFER'));
    expect(await transitionQualityReportAction({}, fd({ id: ID, to: 'VERIFIED' }))).toEqual({ error: 'verifier' });
    h.api.mockRejectedValueOnce(new ApiError('x', 409, 'ILLEGAL_TRANSITION'));
    expect(await transitionQualityReportAction({}, fd({ id: ID, to: 'CLOSED' }))).toEqual({ error: 'illegal' });
    h.api.mockRejectedValueOnce(new ApiError('x', 500, 'INTERNAL_ERROR'));
    expect(await transitionQualityReportAction({}, fd({ id: ID, to: 'CLOSED' }))).toEqual({ error: 'unavailable' });
  });
  it('reopen uses the customer or the staff session as told, and needs a real note', async () => {
    expect(await reopenOwnQualityReportAction('customer', {}, fd({ id: ID, note: 'abc' }))).toEqual({ error: 'invalid' });
    expect(await reopenOwnQualityReportAction('customer', {}, fd({ id: ID, note: 'Still not fixed' }))).toEqual({ ok: 'reopened' });
    expect(h.cust).toHaveBeenCalledTimes(1); expect(h.api).not.toHaveBeenCalled();
    expect(await reopenOwnQualityReportAction('staff', {}, fd({ id: ID, note: 'Still not fixed' }))).toEqual({ ok: 'reopened' });
    expect(h.api).toHaveBeenCalledTimes(1);
  });
});
