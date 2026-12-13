import { createTranslator } from 'next-intl';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import en from '../../../messages/en/legal.json';
import { publicApiFetch } from '@/lib/public-api-client';
import { ApiError } from '@/lib/api-error';
import LegalCenterPage from './page';
import { redirectToPublishedLegalDocument } from '@/lib/legal/legacy-legal-route';
import { loadPublishedSelection } from '@/lib/legal/legal-center-api';
import LegalDocumentPage from './[slug]/page';
import LegalHistoryPage from './[slug]/history/page';
import LegalVersionPage from './[slug]/versions/[id]/page';
import { GET as download } from './[slug]/versions/[id]/download/route';

const locale = vi.hoisted(() => ({ current: 'en' }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/public-api-client', () => ({ publicApiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); }, redirect: (href: string) => { throw new Error(`NEXT_REDIRECT:${href}`); } }));
vi.mock('next-intl/server', () => ({
  getLocale: async () => locale.current,
  getTranslations: async (namespace: string) => createTranslator({ locale: 'en', messages: { legal: en }, namespace: namespace as never }),
}));

const ID1 = '11111111-1111-4111-8111-111111111111';
const ID2 = '22222222-2222-4222-8222-222222222222';
const version = (over: Record<string, unknown> = {}) => ({
  slug: 'terms-of-service', versionId: ID2, versionNo: 2, locale: 'en', jurisdiction: 'GLOBAL', status: 'published', title: 'Global Terms',
  contentDigest: 'b'.repeat(64), effectiveDate: '2027-06-01', publishedAt: '2027-05-20T10:00:00.000Z', supersededAt: null,
  translationStatus: 'not_applicable', governingLocale: null, body: '# Scope\nThis is the approved text.\n\n## Use\n- one\n- two', ...over,
});
const old = version({ versionId: ID1, versionNo: 1, status: 'superseded', effectiveDate: '2027-01-01', supersededAt: '2027-05-20T10:00:00.000Z', body: 'OLD APPROVED TEXT' });

/** Routes the mocked public API by path, like the real one. */
function api(routes: Record<string, unknown | Error>) {
  vi.mocked(publicApiFetch).mockImplementation(async (path: string) => {
    const hit = Object.entries(routes).find(([prefix]) => path.startsWith(prefix));
    if (!hit) throw new ApiError('Not found.', 404);
    if (hit[1] instanceof Error) throw hit[1];
    return hit[1] as never;
  });
}
const slugPage = async (slug = 'terms-of-service', sp: Record<string, string> = {}) =>
  renderWithIntl(await LegalDocumentPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(sp) }));

describe('/legal (LEGAL-CENTER-01B)', () => {
  beforeEach(() => { vi.mocked(publicApiFetch).mockReset(); locale.current = 'en'; });

  it('lists all fourteen documents without any login and marks availability from the API only', async () => {
    api({ '/public/legal': [{ slug: 'terms-of-service', published: [{ locale: 'en', jurisdiction: 'GLOBAL', versionNo: 1, effectiveDate: '2027-01-01', publishedAt: null }] }] });
    renderWithIntl(await LegalCenterPage());
    expect(screen.getByRole('heading', { level: 1, name: 'Legal Center' })).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(within(main).getAllByRole('link', { name: /Terms of Service|Privacy Policy|Cookie and Tracking Notice|Customer Loyalty|Community Participation|Community Standards|Business Services|B2B Network|Survey and Research|Messaging and Communications|Data Processing|Moderation and Appeals|International Legal|Legal Contact and Notices/ }).length).toBeGreaterThanOrEqual(14);
    expect(screen.getAllByText('Published')).toHaveLength(1);
    expect(screen.getAllByText('Not yet available')).toHaveLength(13);
    expect(vi.mocked(publicApiFetch).mock.calls.every(([path]) => String(path).startsWith('/public/legal'))).toBe(true);
  });

  it('renders the published version with version, effective date, language, TOC, headings, download and history links', async () => {
    api({ '/public/legal/terms-of-service?': { slug: 'terms-of-service', published: version() }, '/public/legal': [] });
    await slugPage();
    expect(screen.getByRole('heading', { level: 1, name: 'Global Terms' })).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument(); // version number
    expect(screen.getByText('June 1, 2027')).toBeInTheDocument(); // effective date
    expect(screen.getByRole('navigation', { name: 'Contents' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Scope' })).toHaveAttribute('id', 'section-1');
    expect(screen.getByRole('heading', { level: 3, name: 'Use' })).toBeInTheDocument();
    expect(screen.getByText('This is the approved text.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Download this version/ })).toHaveAttribute('href', `/legal/terms-of-service/versions/${ID2}/download`);
    expect(screen.getByRole('link', { name: 'View earlier versions' })).toHaveAttribute('href', '/legal/terms-of-service/history');
  });

  it('shows the exact unavailable message, never a draft, and keeps the existing page reachable', async () => {
    api({ '/public/legal/terms-of-service?': { slug: 'terms-of-service', published: null }, '/public/legal': [] });
    await slugPage();
    expect(screen.getByRole('status')).toHaveTextContent('This legal document is not yet available. Tentaship is preparing the approved version.');
    expect(screen.queryByRole('link', { name: /Download/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Existing interim page (not part of the approved legal set)' })).toBeInTheDocument();
  });

  it('answers not-found for an unknown document and never calls the API', async () => {
    api({});
    await expect(LegalDocumentPage({ params: Promise.resolve({ slug: 'draft-secret' }), searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(publicApiFetch).not.toHaveBeenCalled();
  });

  it('shows the governing English version with a clear notice when the requested translation is not approved', async () => {
    locale.current = 'fr';
    api({
      '/public/legal/terms-of-service?locale=fr': { slug: 'terms-of-service', published: null },
      '/public/legal/terms-of-service?locale=en': { slug: 'terms-of-service', published: version() },
      '/public/legal': [],
    });
    await slugPage();
    expect(screen.getByRole('note')).toHaveTextContent(/translation of this document is not available/);
    expect(screen.getByText('This is the approved text.').closest('[lang]')).toHaveAttribute('lang', 'en');
  });

  it('presents an approved Arabic version right-to-left in its own language scope', async () => {
    locale.current = 'ar';
    api({
      '/public/legal/terms-of-service?locale=ar': { slug: 'terms-of-service', published: version({ locale: 'ar', translationStatus: 'approved', governingLocale: 'en', body: 'نص معتمد.' }) },
      '/public/legal/terms-of-service?locale=en': { slug: 'terms-of-service', published: version() },
      '/public/legal': [],
    });
    await slugPage();
    const scope = screen.getByText('نص معتمد.').closest('[lang]');
    expect(scope).toHaveAttribute('lang', 'ar');
    expect(scope).toHaveAttribute('dir', 'rtl');
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('reports a load failure honestly instead of claiming the document does not exist', async () => {
    api({ '/public/legal/terms-of-service?': new Error('network down') });
    await slugPage();
    expect(screen.getByRole('status')).toHaveTextContent('We could not load this document right now');
  });

  it('lists the version history with the period each version was effective', async () => {
    api({ '/public/legal/terms-of-service/history': [version(), old] });
    renderWithIntl(await LegalHistoryPage({ params: Promise.resolve({ slug: 'terms-of-service' }) }));
    const ol = screen.getAllByRole('list').find((l) => l.tagName === 'OL')!;
    const items = within(ol).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Version 2');
    expect(items[0]).toHaveTextContent('Effective from June 1, 2027');
    expect(items[0]).toHaveTextContent('and still current');
    expect(items[1]).toHaveTextContent('Version 1');
    expect(items[1]).toHaveTextContent('until June 1, 2027');
    const downloads = within(ol).getAllByRole('link', { name: /Download this version/ }).map((a) => a.getAttribute('href'));
    expect(downloads).toEqual([`/legal/terms-of-service/versions/${ID2}/download`, `/legal/terms-of-service/versions/${ID1}/download`]);
  });

  it('opens a historical version with its own text, a superseded note and a link to the current one', async () => {
    api({ [`/public/legal/terms-of-service/versions/${ID1}`]: old });
    renderWithIntl(await LegalVersionPage({ params: Promise.resolve({ slug: 'terms-of-service', id: ID1 }) }));
    expect(screen.getByText('OLD APPROVED TEXT')).toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('version 1, which has been superseded');
    expect(screen.getByRole('link', { name: 'View the current version' })).toHaveAttribute('href', '/legal/terms-of-service');
  });

  it('treats an unknown or unpublished version id as not found', async () => {
    api({});
    await expect(LegalVersionPage({ params: Promise.resolve({ slug: 'terms-of-service', id: ID1 }) })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(LegalVersionPage({ params: Promise.resolve({ slug: 'terms-of-service', id: 'not-a-uuid' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('downloads exactly the selected version (old text for an old version) as an attachment', async () => {
    api({ [`/public/legal/terms-of-service/versions/${ID1}`]: old });
    const res = await download(new Request('http://x'), { params: Promise.resolve({ slug: 'terms-of-service', id: ID1 }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="tentaship-terms-of-service-v1-en-global.txt"');
    const text = await res.text();
    expect(text).toContain('OLD APPROVED TEXT');
    expect(text).not.toContain('This is the approved text.');
  });

  it('download answers 404 for a draft/unknown id without leaking anything', async () => {
    api({});
    const res = await download(new Request('http://x'), { params: Promise.resolve({ slug: 'terms-of-service', id: ID1 }) });
    expect(res.status).toBe(404);
    expect(await res.text()).toBe('Not found.');
  });

  it('never renders internal governance metadata', async () => {
    api({
      '/public/legal/terms-of-service?': { slug: 'terms-of-service', published: version({ authorUserId: 'u-author', approvedBy: 'u-approver', legalReviewReference: 'INTERNAL-REF-9' }) },
      '/public/legal': [],
    });
    const { container } = await slugPage();
    expect(container.innerHTML).not.toMatch(/u-author|u-approver|INTERNAL-REF-9|legalReview|approvedBy|authorUserId/);
  });

  it('shows the configured legal contact only when it is configured, never an invented one', async () => {
    api({ '/public/legal/terms-of-service?': { slug: 'terms-of-service', published: version() }, '/public/legal': [] });
    const { unmount } = await slugPage();
    expect(screen.getByText(/Legal contact details are provided in the Legal Contact and Notices document/)).toBeInTheDocument();
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
    unmount();
    vi.stubEnv('LEGAL_CONTACT_EMAIL', 'legal@example.test');
    await slugPage();
    expect(document.querySelector('a[href="mailto:legal@example.test"]')).not.toBeNull();
    vi.unstubAllEnvs();
  });

  it('puts the footer links on every Legal Center page', async () => {
    api({ '/public/legal': [] });
    renderWithIntl(await LegalCenterPage());
    const footer = screen.getByRole('navigation', { name: 'Legal' });
    for (const [name, href] of [
      ['Legal Center', '/legal'], ['Terms of Service', '/terms'], ['Privacy Policy', '/privacy'], ['Cookie Notice', '/cookies'],
      ['Community Standards', '/legal/community-standards'], ['Business Terms', '/legal/business-services-agreement'], ['Legal Contact', '/legal/legal-contact-notices'],
    ] as const) {
      expect(within(footer).getByRole('link', { name })).toHaveAttribute('href', href);
    }
  });

  it('marks the page a themed scope so Night mode applies, with logical (RTL-safe) layout classes', async () => {
    api({ '/public/legal': [] });
    const { container } = renderWithIntl(await LegalCenterPage());
    expect(container.querySelector('main')).toHaveAttribute('data-ws-root', '');
    expect(container.innerHTML).not.toMatch(/\b(?:pl|pr|ml|mr|text-left|text-right)-/);
  });
});

describe('I18N-LEGAL-01: legacy routing and separate locale domains', () => {
  beforeEach(() => { vi.mocked(publicApiFetch).mockReset(); locale.current = 'en'; });

  it('redirects the old terms URL when a published replacement is available', async () => {
    locale.current = 'ar';
    api({
      '/public/legal/terms-of-service?locale=ar': { published: version({ locale: 'ar', translationStatus: 'approved', governingLocale: 'en' }) },
      '/public/legal/terms-of-service?locale=en': { published: version() },
    });
    await expect(redirectToPublishedLegalDocument('terms-of-service')).rejects.toThrow('NEXT_REDIRECT:/legal/terms-of-service');
  });

  it('keeps the interim privacy page reachable when no replacement is published', async () => {
    api({ '/public/legal/privacy-policy?': { published: null } });
    await expect(redirectToPublishedLegalDocument('privacy-policy')).resolves.toBeUndefined();
  });

  it('keeps the interim cookie page reachable on an API failure', async () => {
    api({ '/public/legal/cookie-notice?': new Error('network unavailable') });
    await expect(redirectToPublishedLegalDocument('cookie-notice')).resolves.toBeUndefined();
  });

  it('does not send an unapproved interface preview locale to the legal API', async () => {
    api({ '/public/legal/terms-of-service?locale=en': { published: version() } });
    const selected = await loadPublishedSelection('terms-of-service', 'lg', 'GLOBAL');
    expect(selected).toMatchObject({ state: 'ok', value: { state: 'published', translationUnavailableFor: 'lg', version: { locale: 'en' } } });
    expect(vi.mocked(publicApiFetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(publicApiFetch)).toHaveBeenCalledWith('/public/legal/terms-of-service?locale=en&jurisdiction=GLOBAL');
  });
});
