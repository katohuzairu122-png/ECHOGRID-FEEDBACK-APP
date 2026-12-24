import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import Page from './page';
import { decideRevisionAction, removePostAction, resolveReportAction } from './actions';
import { listQuery, pageNumber, parsePending, parsePublished, parseReports, PAGE_SIZE } from './model';

const m = vi.hoisted(() => ({ locale: 'en', api: vi.fn(), user: vi.fn(), notFound: vi.fn(() => { throw new Error('NOT_FOUND'); }) }));
vi.mock('next-intl/server', async () => (await import('../test-locale')).moderationIntl(() => m.locale));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: m.api }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: m.user }));
vi.mock('next/navigation', () => ({ notFound: m.notFound, redirect: vi.fn(), useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const admin = { platformRole: 'admin', impersonatedBy: null };
const H = 'AbCdEfGhIjKlMnOpQrStUv';
const REV = '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e6f';
const REP = '4a2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e70';
const pending = { revision_id: REV, handle: H, kind: 'post', author_customer_id: REV, revision_no: 2, body: 'Great coffee at the corner', content_locale: 'en', created_at: '2026-01-02T03:04:05.000Z' };
const published = { handle: H, kind: 'post', author_customer_id: REV, body: 'Live text', content_locale: 'ar', published_at: '2026-01-03T00:00:00.000Z' };
const report = { report_id: REP, reason_code: 'spam_or_duplicate', note: 'looks like an ad', created_at: '2026-01-04T00:00:00.000Z', kind: 'comment', handle: H, body: 'buy now', author_id: REV, open_reports: 2 };
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const search = (o: { tab?: string; page?: string; locale?: string; kind?: string } = {}) => ({ searchParams: Promise.resolve(o) });

beforeEach(() => { m.locale = 'en'; m.api.mockReset(); m.user.mockResolvedValue(admin); });
afterEach(cleanup);

describe('customer-post moderation parsers and paging', () => {
  it('accept the documented rows and reject anything else (never an empty queue)', () => {
    expect(parsePending([pending])?.rows).toHaveLength(1);
    expect(parsePublished([published])?.rows[0]?.locale).toBe('ar');
    expect(parseReports([report])?.rows[0]).toMatchObject({ kind: 'comment', openReports: 2 });
    for (const bad of [{}, [{ ...pending, handle: 'x' }], [{ ...pending, revision_id: 'x' }], [{ ...pending, revision_no: 'a' }]]) expect(parsePending(bad)).toBeNull();
    for (const bad of [{}, [{ ...published, content_locale: 'EN_us' }]]) expect(parsePublished(bad)).toBeNull();
    for (const bad of [{}, [{ ...report, kind: 'other' }], [{ ...report, open_reports: 0 }], [{ ...report, report_id: 'x' }]]) expect(parseReports(bad)).toBeNull();
  });
  it('requests one extra row to know whether a next page exists, and bounds the query', () => {
    expect(listQuery({ page: 3, locale: 'ar' })).toBe(`limit=${PAGE_SIZE + 1}&offset=${2 * PAGE_SIZE}&locale=ar`);
    expect(listQuery({ page: 0, locale: 'EN_us;x', kind: 'nope' })).toBe(`limit=${PAGE_SIZE + 1}&offset=0`);
    expect(listQuery({ page: 1, kind: 'review' })).toContain('kind=review');
    const rows = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({ ...pending, revision_id: `3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e${String(10 + i).padStart(2, '0')}` }));
    const p = parsePending(rows);
    expect(p?.rows).toHaveLength(PAGE_SIZE);
    expect(p?.hasNext).toBe(true);
    expect([pageNumber('abc'), pageNumber('0'), pageNumber('7'), pageNumber('99999')]).toEqual([1, 1, 7, 1]);
  });
});

describe('customer-post moderation page', () => {
  it('is hidden from anyone but a platform administrator, before any read', async () => {
    for (const user of [null, { platformRole: 'support', impersonatedBy: null }, { ...admin, impersonatedBy: REV }]) {
      m.user.mockResolvedValue(user);
      await expect(Page(search())).rejects.toThrow('NOT_FOUND');
    }
    expect(m.api).not.toHaveBeenCalled();
  });
  it('shows the pending review with inspection, approve, reject-with-reason, appeals and audit links', async () => {
    m.api.mockResolvedValue([pending]);
    render(await Page(search()));
    expect(m.api).toHaveBeenCalledWith(`/platform/community-posts/queue?limit=${PAGE_SIZE + 1}&offset=0`, { cache: 'no-store' });
    expect(screen.getByTestId('post-body').textContent).toBe('Great coffee at the corner');
    expect(screen.getByTestId('pending-post').textContent).toContain('Revision 2');
    expect(screen.getByRole('button', { name: 'Approve and publish' }).getAttribute('value')).toBe('approve');
    expect(screen.getByRole('button', { name: 'Reject' }).getAttribute('value')).toBe('reject');
    expect(screen.getByRole('link', { name: 'Appeals' }).getAttribute('href')).toBe('/platform/network-moderation/appeals');
    expect(screen.getByRole('link', { name: 'Audit history' }).getAttribute('href')).toBe('/platform/audit-log?entityType=community_customer_post');
  });
  it('lists published posts and open reports with filters and paging, never the reporter', async () => {
    m.api.mockResolvedValue([published]);
    render(await Page(search({ tab: 'published', page: '2', locale: 'ar' })));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/community-posts/posts?limit=${PAGE_SIZE + 1}&offset=${PAGE_SIZE}&locale=ar`, { cache: 'no-store' });
    expect(screen.getByTestId('published-post').textContent).toContain('Live text');
    expect(screen.getByRole('link', { name: 'Previous page' }).getAttribute('href')).toContain('tab=published');
    cleanup();
    m.api.mockResolvedValue([report]);
    render(await Page(search({ tab: 'reports', kind: 'comment' })));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/community-posts/reports?limit=${PAGE_SIZE + 1}&offset=0&kind=comment`, { cache: 'no-store' });
    const row = screen.getByTestId('report').textContent ?? '';
    expect(row).toContain('Spam or duplicate'); expect(row).toContain('looks like an ad'); expect(row).toContain('Open reports on this content: 2');
    expect(row).not.toContain(REV);
  });
  it('states a failed or malformed read, and treats a closed control as not found', async () => {
    m.api.mockRejectedValueOnce(new ApiError('x', 500, 'X'));
    render(await Page(search()));
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
    cleanup();
    m.api.mockResolvedValueOnce({ nope: true });
    render(await Page(search({ tab: 'reports' })));
    expect(screen.getByRole('alert').textContent).toContain('could not be loaded');
    cleanup();
    m.api.mockRejectedValueOnce(new ApiError('x', 404, 'NOT_FOUND'));
    await expect(Page(search())).rejects.toThrow('NOT_FOUND');
  });
  it('shows an empty list as empty only when the API said so', async () => {
    m.api.mockResolvedValue([]);
    render(await Page(search()));
    expect(screen.getByTestId('list-empty').textContent).toContain('No customer posts are waiting');
  });
  it('renders under an Arabic locale with isolated bidirectional text and the unchanged action values', async () => {
    m.locale = 'ar'; m.api.mockResolvedValue([pending]);
    render(await Page(search()));
    expect(screen.getByRole('button', { name: 'Approve and publish' }).getAttribute('value')).toBe('approve');
    expect(screen.getByTestId('post-body').getAttribute('dir')).toBe('auto');
    expect(screen.getByRole('link', { name: 'الطعون' })).toBeTruthy();
  });
  it('a row submits the decision and shows the result', async () => {
    m.api.mockResolvedValueOnce([pending]).mockResolvedValueOnce({ decided: true });
    render(await Page(search()));
    fireEvent.click(screen.getByRole('button', { name: 'Approve and publish' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toContain('approved'));
  });
});

describe('customer-post moderation actions', () => {
  it('validate before any write: reference, reason, confirmation', async () => {
    expect((await decideRevisionAction({}, form({ operation: 'approve', revisionId: 'x' }))).error).toBe('Invalid revision reference.');
    expect((await decideRevisionAction({}, form({ operation: 'reject', revisionId: REV, reason: 'made_up' }))).error).toBe('Choose an approved reason.');
    expect((await decideRevisionAction({}, form({ operation: 'wat', revisionId: REV }))).error).toBe('Choose a supported action.');
    expect((await removePostAction({}, form({ handle: H }))).error).toBe('Confirm the action for this post.');
    expect((await removePostAction({}, form({ handle: 'bad', confirm: 'on' }))).error).toBe('Invalid post reference.');
    expect((await resolveReportAction({}, form({ operation: 'remove', reportId: REP }))).error).toContain('Confirm');
    expect((await resolveReportAction({}, form({ operation: 'burn', reportId: REP }))).error).toBe('Choose a supported action.');
    expect(m.api).not.toHaveBeenCalled();
  });
  it('send exactly the API contract: approve, reject with one reason, remove, dismiss, remove content', async () => {
    m.api.mockResolvedValue({});
    await decideRevisionAction({}, form({ operation: 'approve', revisionId: REV }));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/community-posts/revisions/${REV}/decision`, { method: 'POST', body: JSON.stringify({ approve: true }) });
    await decideRevisionAction({}, form({ operation: 'reject', revisionId: REV, reason: 'fraud_or_scam' }));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/community-posts/revisions/${REV}/decision`, { method: 'POST', body: JSON.stringify({ approve: false, reasonCode: 'fraud_or_scam' }) });
    await removePostAction({}, form({ handle: H, confirm: 'on' }));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/community-posts/posts/${H}/remove`, { method: 'POST' });
    await resolveReportAction({}, form({ operation: 'dismiss', reportId: REP }));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/community-posts/reports/${REP}/resolution`, { method: 'POST', body: JSON.stringify({ action: 'dismiss' }) });
    await resolveReportAction({}, form({ operation: 'remove', reportId: REP, confirm: 'on' }));
    expect(m.api).toHaveBeenLastCalledWith(`/platform/community-posts/reports/${REP}/resolution`, { method: 'POST', body: JSON.stringify({ action: 'remove' }) });
  });
  it('explain 403, 404 and 409 from the API', async () => {
    for (const [status, text] of [[403, 'not authorized'], [404, 'unavailable'], [409, 'already handled']] as const) {
      m.api.mockRejectedValueOnce(new ApiError('x', status, 'X'));
      expect((await decideRevisionAction({}, form({ operation: 'approve', revisionId: REV }))).error).toContain(text);
    }
  });
  it('are refused for a non-administrator without calling the API', async () => {
    m.user.mockResolvedValue({ platformRole: 'support', impersonatedBy: null });
    expect((await decideRevisionAction({}, form({ operation: 'approve', revisionId: REV }))).error).toContain('administrator');
    expect((await removePostAction({}, form({ handle: H, confirm: 'on' }))).error).toContain('administrator');
    expect((await resolveReportAction({}, form({ operation: 'dismiss', reportId: REP }))).error).toContain('administrator');
    expect(m.api).not.toHaveBeenCalled();
  });
});
