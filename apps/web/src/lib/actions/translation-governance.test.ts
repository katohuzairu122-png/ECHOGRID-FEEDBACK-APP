import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ api: vi.fn(), cust: vi.fn(), hasCustomer: vi.fn(), hasStaff: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next-intl/server', () => ({ getLocale: async () => 'de' }));
vi.mock('@/lib/api-client', () => {
  class ApiError extends Error { constructor(message: string, public status = 500, public code?: string) { super(message); } }
  return { apiFetch: h.api, ApiError };
});
vi.mock('@/lib/customer-api-client', () => ({ customerApiFetch: h.cust }));
vi.mock('@/lib/customer-session', () => ({ hasCustomerSession: h.hasCustomer }));
vi.mock('@/lib/session', () => ({ hasSession: h.hasStaff }));
vi.mock('@/lib/rethrow-control-flow', () => ({ rethrowControlFlow: () => undefined }));
vi.mock('@/lib/translation-governance', () => ({
  isTranslationNoticeWebEnabled: () => process.env.TRANSLATION_NOTICE_ENABLED === 'true',
  isTranslationGovernanceWebEnabled: () => process.env.TRANSLATION_GOVERNANCE_ENABLED === 'true',
}));
import { ApiError } from '@/lib/api-client';
import { acknowledgeTranslationNoticeAction, createTranslationCorrectionAction, transitionTranslationCorrectionAction } from './translation-governance';

const ID = '44444444-4444-4444-8444-444444444444';
const fd = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
beforeEach(() => {
  vi.clearAllMocks(); process.env.TRANSLATION_NOTICE_ENABLED = 'true'; process.env.TRANSLATION_GOVERNANCE_ENABLED = 'true';
  h.api.mockResolvedValue({}); h.cust.mockResolvedValue({}); h.hasCustomer.mockResolvedValue(false); h.hasStaff.mockResolvedValue(true);
});

describe('02C acknowledgement action', () => {
  it('does nothing while the control is off and records nothing for an anonymous visitor', async () => {
    process.env.TRANSLATION_NOTICE_ENABLED = 'false';
    await acknowledgeTranslationNoticeAction('/dashboard');
    process.env.TRANSLATION_NOTICE_ENABLED = 'true'; h.hasStaff.mockResolvedValue(false);
    await acknowledgeTranslationNoticeAction('/dashboard');
    expect(h.api).not.toHaveBeenCalled(); expect(h.cust).not.toHaveBeenCalled();
  });
  it('sends only the request language and the notice version, on the plane of the signed-in person', async () => {
    await acknowledgeTranslationNoticeAction('/dashboard');
    expect(h.api).toHaveBeenCalledWith('/staff-translation-notice', { method: 'POST', body: JSON.stringify({ locale: 'de', noticeVersion: 'draft-1' }) });
    h.hasCustomer.mockResolvedValue(true);
    await acknowledgeTranslationNoticeAction('/loyalty/dashboard');
    expect(h.cust).toHaveBeenCalledWith('/customer-translation-notice', { method: 'POST', body: JSON.stringify({ locale: 'de', noticeVersion: 'draft-1' }) }, '/loyalty/dashboard');
  });
  it('never fails the page when the API does', async () => {
    h.api.mockRejectedValue(new Error('down'));
    await expect(acknowledgeTranslationNoticeAction('/dashboard')).resolves.toBeUndefined();
  });
});

describe('02E correction actions', () => {
  it('do nothing while the control is off', async () => {
    process.env.TRANSLATION_GOVERNANCE_ENABLED = 'false';
    expect(await createTranslationCorrectionAction({}, fd({ locale: 'de', translationKey: 'a.b', proposedText: 'x' }))).toEqual({ error: 'unavailable' });
    expect(await transitionTranslationCorrectionAction({}, fd({ id: ID, to: 'VALIDATION' }))).toEqual({ error: 'unavailable' });
    expect(h.api).not.toHaveBeenCalled();
  });
  it('validate before calling the API', async () => {
    for (const bad of [{ locale: 'en', translationKey: 'a.b', proposedText: 'x' }, { locale: 'de', translationKey: 'nodots', proposedText: 'x' }, { locale: 'de', translationKey: 'a.b', proposedText: '' }]) {
      expect(await createTranslationCorrectionAction({}, fd(bad))).toEqual({ error: 'invalid' });
    }
    for (const bad of [{ id: 'nope', to: 'VALIDATION' }, { id: ID, to: 'REJECTED' }, { id: ID, to: 'RELEASED' }, { id: ID, to: 'CORRECTED', releaseReference: 'pr:12345' }]) {
      expect(await transitionTranslationCorrectionAction({}, fd(bad))).toEqual({ error: 'invalid' });
    }
    expect(h.api).not.toHaveBeenCalled();
  });
  it('send the closed body and map the API refusals', async () => {
    expect(await createTranslationCorrectionAction({}, fd({ locale: 'de', translationKey: 'common.a.b', proposedText: ' Hallo ' }))).toEqual({ ok: 'created' });
    expect(h.api).toHaveBeenCalledWith('/platform/translation-governance/corrections', { method: 'POST', body: JSON.stringify({ locale: 'de', translationKey: 'common.a.b', proposedText: 'Hallo' }) });
    for (const [code, error] of [['ADMIN_ONLY', 'admin'], ['APPROVER_MUST_DIFFER', 'approver'], ['REVISION_NOT_REGENERATED', 'revision'], ['ILLEGAL_TRANSITION', 'illegal']] as const) {
      h.api.mockRejectedValueOnce(new ApiError('x', 409, code));
      expect(await transitionTranslationCorrectionAction({}, fd({ id: ID, to: 'APPROVED' }))).toEqual({ error });
    }
    h.api.mockRejectedValueOnce(new Error('boom'));
    expect(await transitionTranslationCorrectionAction({}, fd({ id: ID, to: 'VALIDATION' }))).toEqual({ error: 'unavailable' });
    expect(await transitionTranslationCorrectionAction({}, fd({ id: ID, to: 'RELEASED', releaseReference: 'pr:governed-1' }))).toEqual({ ok: 'saved' });
  });
});
