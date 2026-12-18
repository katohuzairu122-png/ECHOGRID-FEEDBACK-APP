import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  api: vi.fn(), user: vi.fn(), revalidate: vi.fn(),
  notFound: vi.fn(() => { throw Error('NOT_FOUND'); }),
}));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: mocks.api }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: mocks.user }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound, redirect: vi.fn() }));

import LegalLocalizationPage from './page';
import { decideTranslationReportAction, reportTranslationErrorAction } from './actions';

const admin = { id: 'u-admin', platformRole: 'admin', impersonatedBy: null };
const form = (fields: Record<string, string>) => { const d = new FormData(); for (const [k, v] of Object.entries(fields)) d.set(k, v); return d; };
const preview = (locale: string, direction: 'ltr' | 'rtl') => ({ status: 'internal_preview', locale, direction, provenance: locale === 'en' ? 'authoritative_source' : 'machine_assisted_draft', professionallyCertified: false, version: 'master-03-preview-1',
  documents: [{ slug: 'terms-of-service', title: 'TITLE', body: 'BODY TEXT' }] });
const overview = { previewLocales: [{ locale: 'en', available: true, provenance: 'authoritative_source' }, { locale: 'ar', available: true, provenance: 'machine_assisted_draft' }],
  documents: [{ slug: 'terms-of-service', versions: [], openTranslationReports: 1 }], acceptance: { businessAgreement: [], communityMembership: [], currentCommunityTerms: null } };

function route(locale: string, dir: 'ltr' | 'rtl') {
  mocks.api.mockImplementation(async (path: string) => {
    if (path.startsWith('/platform/legal/prelaunch-preview')) return preview(locale, dir);
    if (path === '/platform/legal/overview') return overview;
    if (path === '/platform/legal/translation-reports') return [];
    if (path === '/platform/legal/audit-history') return [];
    return {};
  });
}
beforeEach(() => { vi.clearAllMocks(); mocks.user.mockResolvedValue(admin); });

describe('legal localization console', () => {
  it('shows an Arabic draft right-to-left and states it is not certified', async () => {
    route('ar', 'rtl');
    render(await LegalLocalizationPage({ searchParams: Promise.resolve({ locale: 'ar' }) }));
    expect(screen.getByText('BODY TEXT').closest('div')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByText('BODY TEXT').closest('div')).toHaveAttribute('lang', 'ar');
    expect(screen.getByRole('note')).toHaveTextContent(/Not professionally certified/);
    expect(screen.getByRole('note')).toHaveTextContent(/Right-to-left/);
  });

  it('shows English as the authoritative source and ignores an unknown language', async () => {
    route('en', 'ltr');
    render(await LegalLocalizationPage({ searchParams: Promise.resolve({ locale: 'xx' }) }));
    expect(screen.getByRole('note')).toHaveTextContent(/Authoritative English source/);
    expect(mocks.api).toHaveBeenCalledWith('/platform/legal/prelaunch-preview?locale=en', expect.anything());
  });

  it('is not found for a non-administrator', async () => {
    mocks.user.mockResolvedValue({ id: 'u', platformRole: 'support', impersonatedBy: null });
    await expect(LegalLocalizationPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NOT_FOUND');
  });

  it('validates and forwards a translation-error report', async () => {
    expect(await reportTranslationErrorAction({}, form({ slug: 'nope', locale: 'fr', issue: 'wrong word here' }))).toEqual({ error: 'Choose a document and a language.' });
    expect((await reportTranslationErrorAction({}, form({ slug: 'terms-of-service', locale: 'fr', issue: 'bad' }))).error).toMatch(/5 to 1000/);
    mocks.api.mockResolvedValue({});
    const ok = await reportTranslationErrorAction({}, form({ slug: 'terms-of-service', locale: 'fr', issue: 'Wrong term used', sectionNo: '3' }));
    expect(ok.notice).toMatch(/Report recorded/);
    expect(mocks.api).toHaveBeenCalledWith('/platform/legal/translation-reports', expect.objectContaining({ method: 'POST' }));
  });

  it('refuses report actions for a non-administrator', async () => {
    mocks.user.mockResolvedValue({ id: 'u', platformRole: 'support', impersonatedBy: null });
    expect((await reportTranslationErrorAction({}, form({}))).error).toMatch(/administrator/);
    expect((await decideTranslationReportAction({}, form({}))).error).toMatch(/administrator/);
    expect(mocks.api).not.toHaveBeenCalled();
  });
});
