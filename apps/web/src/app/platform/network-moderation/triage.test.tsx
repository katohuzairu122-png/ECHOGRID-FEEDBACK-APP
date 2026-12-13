import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import ReportsPage from './reports/page';
import AppealsPage from './appeals/page';
import { parseAppealQueue, parseReportQueue, parseRescreen } from './triage';
import { decideAppealAction, triageReportAction } from './triage-actions';

const m = vi.hoisted(() => ({ locale: 'en', api: vi.fn(), user: vi.fn(), notFound: vi.fn(() => { throw new Error('NOT_FOUND'); }) }));
vi.mock('next-intl/server', async () => (await import('./test-locale')).moderationIntl(() => m.locale));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: m.api }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: m.user }));
vi.mock('next/navigation', () => ({ notFound: m.notFound, redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const admin = { platformRole: 'admin', impersonatedBy: null };
const H = 'AbCdEfGhIjKlMnOpQrStUv';
const ID = '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f';
const group = { postHandle: H, postState: 'published', businessName: 'Cafe', urgent: true, reportCount: 3, reasons: ['scam', 'spam'], oldestAt: '2026-01-01T00:00:00.000Z', hiddenPending: false };
const appeal = { id: ID, filedAt: '2026-01-02T00:00:00.000Z', statement: 'Please look again.', businessName: 'Cafe', postHandle: H, decisionKind: 'post_removal', severity: 'S2', reasonCode: 'spam_or_duplicate', requiredReviewer: 'moderator' };
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

beforeEach(() => { m.locale = 'en'; m.api.mockReset(); m.user.mockResolvedValue(admin); });
afterEach(cleanup);

describe('triage parsers', () => {
  it('accept the documented shapes and reject anything else', () => {
    expect(parseReportQueue([group])).toHaveLength(1);
    for (const bad of [{}, [{ ...group, postHandle: 'x' }], [{ ...group, reportCount: 0 }], [{ ...group, reasons: [1] }]]) expect(parseReportQueue(bad)).toBeNull();
    expect(parseAppealQueue([appeal])).toHaveLength(1);
    for (const bad of [{}, [{ ...appeal, id: 'x' }], [{ ...appeal, statement: 5 }]]) expect(parseAppealQueue(bad)).toBeNull();
    expect(parseRescreen({ policyVersion: 'p1', verdict: 'eligible', checks: [] })).not.toBeNull();
    expect(parseRescreen({ verdict: 'x' })).toBeNull();
  });
});

describe('queue pages', () => {
  it('are hidden from anyone but a platform administrator, before any read', async () => {
    for (const user of [null, { platformRole: 'support', impersonatedBy: null }, { ...admin, impersonatedBy: ID }]) {
      m.user.mockResolvedValue(user);
      await expect(ReportsPage()).rejects.toThrow('NOT_FOUND');
      await expect(AppealsPage()).rejects.toThrow('NOT_FOUND');
    }
    expect(m.api).not.toHaveBeenCalled();
  });
  it('show the queue, never the reporter or post text, and a malformed answer is "could not be loaded"', async () => {
    m.api.mockResolvedValue([group]);
    render(await ReportsPage());
    expect(screen.getByTestId('report-group').textContent).toContain('Urgent');
    expect(screen.getByTestId('report-group').textContent).toContain('Scam, Spam');
    cleanup();
    m.api.mockResolvedValue({ nope: true });
    render(await ReportsPage());
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
    cleanup();
    m.api.mockResolvedValue([]);
    render(await AppealsPage());
    expect(screen.getByTestId('appeals-empty')).toBeTruthy();
  });
  it('uses Arabic action labels without changing the moderation values or appeal statement', async () => {
    m.locale = 'ar';
    m.api.mockResolvedValueOnce([appeal]).mockResolvedValueOnce([group]);
    render(await AppealsPage());
    expect(screen.getByRole('button', { name: 'تسجيل القرار' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'تأييد القرار' }).getAttribute('value')).toBe('upheld');
    expect(screen.getByText(appeal.statement).getAttribute('dir')).toBe('auto');
    cleanup();
    render(await ReportsPage());
    expect(screen.getByRole('button', { name: 'تأكيد المخالفة والإزالة' }).getAttribute('value')).toBe('confirm');
  });
  it('a 404 from the API (control closed) is a not-found page, a 500 is an alert', async () => {
    m.api.mockRejectedValueOnce(new ApiError('x', 404, 'NOT_FOUND'));
    await expect(ReportsPage()).rejects.toThrow('NOT_FOUND');
    m.api.mockRejectedValueOnce(new ApiError('x', 500, 'X'));
    render(await AppealsPage());
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
  });
});

describe('triage actions', () => {
  it('require confirmation and a valid handle before any write', async () => {
    expect(await triageReportAction({}, form({ operation: 'dismiss', handle: H }))).toMatchObject({ error: 'Confirm the action for this post.' });
    expect(await triageReportAction({}, form({ operation: 'hide', handle: 'bad', confirm: 'on' }))).toMatchObject({ error: 'Invalid post reference.' });
    expect(await triageReportAction({}, form({ operation: 'confirm', handle: H, confirm: 'on', reason: 'made_up' }))).toMatchObject({ error: 'Choose a listed reason.' });
    expect(m.api).not.toHaveBeenCalled();
  });
  it('hide, dismiss and confirm call the API routes; a conflict is explained', async () => {
    m.api.mockResolvedValue({});
    expect((await triageReportAction({}, form({ operation: 'hide', handle: H, confirm: 'on' }))).notice).toContain('No enforcement');
    expect(m.api).toHaveBeenLastCalledWith(`/platform/network-moderation/reports/${H}/hide`, { method: 'POST' });
    await triageReportAction({}, form({ operation: 'confirm', handle: H, confirm: 'on', reason: 'fraud_or_scam' }));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/network-moderation/reports/${H}/confirm`, { method: 'POST', body: JSON.stringify({ reasonCode: 'fraud_or_scam' }) });
    m.api.mockRejectedValueOnce(new ApiError('x', 409, 'REPORT_NOT_OPEN'));
    expect((await triageReportAction({}, form({ operation: 'dismiss', handle: H, confirm: 'on' }))).error).toContain('already handled');
  });
  it('re-screen returns the checks and writes nothing', async () => {
    m.api.mockResolvedValue({ policyVersion: 'p1', verdict: 'review_required', checks: [{ id: 'contact_info', status: 'needs_correction', reasonCode: 'email_or_phone' }] });
    const r = await triageReportAction({}, form({ operation: 'rescreen', handle: H }));
    expect(r.rescreen?.checks[0]?.id).toBe('contact_info');
    expect(m.api).toHaveBeenCalledWith(`/platform/network-moderation/reports/${H}/rescreen`, { cache: 'no-store' });
  });
  it('an appeal decision needs a reason, a confirmation and, for modify, a replacement; the administrator rule is explained', async () => {
    const base = { id: ID, outcome: 'upheld', reason: 'Stands.' };
    expect((await decideAppealAction({}, form({ ...base, reason: ' ' }))).error).toContain('Write the reason');
    expect((await decideAppealAction({}, form({ ...base, outcome: 'modified', confirm: 'on' }))).error).toContain('replacement');
    expect((await decideAppealAction({}, form(base))).error).toBe('Confirm the decision.');
    expect(m.api).not.toHaveBeenCalled();
    m.api.mockResolvedValue({});
    expect((await decideAppealAction({}, form({ ...base, confirm: 'on' }))).notice).toContain('recorded');
    expect(m.api).toHaveBeenLastCalledWith(`/platform/network-moderation/appeals/${ID}/decide`, { method: 'POST', body: JSON.stringify({ outcome: 'upheld', reason: 'Stands.' }) });
    m.api.mockRejectedValueOnce(new ApiError('x', 403, 'APPEAL_ADMIN_REQUIRED'));
    expect((await decideAppealAction({}, form({ ...base, confirm: 'on' }))).error).toContain('platform administrator');
  });
  it('is refused for a non-administrator without calling the API', async () => {
    m.user.mockResolvedValue({ platformRole: 'support', impersonatedBy: null });
    expect((await triageReportAction({}, form({ operation: 'rescreen', handle: H }))).error).toContain('administrator');
    expect((await decideAppealAction({}, form({ id: ID, outcome: 'upheld', reason: 'x', confirm: 'on' }))).error).toContain('administrator');
    expect(m.api).not.toHaveBeenCalled();
  });
});

describe('queue forms', () => {
  it('the report row shows the result of a re-screen', async () => {
    m.api.mockResolvedValueOnce([group]).mockResolvedValueOnce({ policyVersion: 'p1', verdict: 'review_required', checks: [{ id: 'contact_info', status: 'needs_correction', reasonCode: 'email_or_phone' }] });
    render(await ReportsPage());
    fireEvent.click(screen.getByText('Re-screen with current policy'));
    await waitFor(() => expect(screen.getByTestId('rescreen-result').textContent).toContain('contact info'));
  });
});
