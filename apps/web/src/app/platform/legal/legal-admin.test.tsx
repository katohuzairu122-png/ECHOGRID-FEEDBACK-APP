import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@/lib/api-error';
import { renderWithIntl } from '@/test-utils';
import { NextIntlClientProvider } from 'next-intl';
import arPlatform from '../../../../messages/ar/platform.json';
import frPlatform from '../../../../messages/fr/platform.json';

const mocks = vi.hoisted(() => ({
  api: vi.fn(), user: vi.fn(), revalidate: vi.fn(),
  redirect: vi.fn((to: string) => { throw Object.assign(new Error('REDIRECT'), { digest: 'NEXT_REDIRECT', to }); }),
  notFound: vi.fn(() => { throw Error('NOT_FOUND'); }),
}));
vi.mock('@/lib/api-client', async () => ({ ...(await import('@/lib/api-error')), apiFetch: mocks.api }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: mocks.user }));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));
vi.mock('next/navigation', () => ({ notFound: mocks.notFound, redirect: mocks.redirect, useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('next-intl/server', async () => {
  const en = (await import('../../../../messages/en/legal.json')).default as { docs: Record<string, string> };
  const platform = (await import('../../../../messages/en/platform.json')).default;
  return { getTranslations: async (namespace: string) => (key: string) => (namespace === 'platform.legalAdmin' ? platform.legalAdmin[key as keyof typeof platform.legalAdmin] : en.docs[key] ?? key) };
});

import LegalAdministrationPage from './page';
import { approveAction, createDraftAction, publishAction, returnAction, saveDraftAction, submitAction, translationStatusAction } from './actions';
import { ApprovePanel, CreateDraftForm, DraftEditor, PublishPanel } from './legal-forms';

const ID = '12345678-1234-1234-1234-123456789abc';
const admin = { id: 'u-admin', platformRole: 'admin', impersonatedBy: null };
const form = (fields: Record<string, string>) => { const d = new FormData(); for (const [k, v] of Object.entries(fields)) d.set(k, v); return d; };
const version = (over: Record<string, unknown> = {}) => ({
  id: ID, documentId: 'd', slug: 'terms-of-service', locale: 'en', jurisdiction: 'GLOBAL', versionNo: 1, status: 'draft', translationStatus: 'not_applicable',
  title: 'SYNTHETIC', body: '# Heading\n\nTEST FIXTURE', contentDigest: 'abc', governingLocale: 'en', authorUserId: 'u-admin', legalReviewReference: null,
  approvedBy: null, approvedAt: null, publishedBy: null, publishedAt: null, submittedAt: null, supersededAt: null, supersededByVersionId: null,
  effectiveDate: null, createdAt: '2031-01-01T00:00:00Z', updatedAt: '2031-01-01T00:00:00Z', ...over,
}) as never;

beforeEach(() => { vi.clearAllMocks(); mocks.user.mockResolvedValue(admin); mocks.api.mockResolvedValue({}); });

describe('Legal administration access control', () => {
  it('hides the registry page from every non-admin and from an impersonating admin', async () => {
    for (const u of [null, { platformRole: 'support', impersonatedBy: null }, { platformRole: 'billing', impersonatedBy: null }, { platformRole: null, impersonatedBy: null }, { platformRole: 'admin', impersonatedBy: 'x' }]) {
      mocks.user.mockResolvedValue(u);
      await expect(LegalAdministrationPage()).rejects.toThrow('NOT_FOUND');
    }
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it('lists all fourteen documents with their status for an admin', async () => {
    mocks.api.mockResolvedValue([{ slug: 'terms-of-service', versions: [{ id: ID, locale: 'en', jurisdiction: 'GLOBAL', versionNo: 1, status: 'in_review' }] }]);
    render(await LegalAdministrationPage());
    expect(screen.getAllByRole('listitem').filter((li) => li.querySelector('a[href^="/platform/legal/"]') && li.parentElement?.getAttribute('aria-label') === 'Legal documents')).toHaveLength(14);
    expect(screen.getByText('In review')).toBeTruthy();
    expect(screen.getAllByText(/No version yet/)).toHaveLength(13);
  });
  it('every action refuses a non-admin before calling the API', async () => {
    mocks.user.mockResolvedValue({ id: 'u', platformRole: 'support', impersonatedBy: null });
    const results = await Promise.all([
      createDraftAction({}, form({ slug: 'terms-of-service', locale: 'en', title: 't', body: 'b' })), saveDraftAction({}, form({ id: ID, title: 't', body: 'b' })),
      submitAction({}, form({ id: ID })), returnAction({}, form({ id: ID, reason: 'r' })), approveAction({}, form({ id: ID, confirm: 'on' })),
      translationStatusAction({}, form({ id: ID, status: 'draft' })), publishAction({}, form({ id: ID, confirm: 'on', effectiveDate: '2031-01-01' })),
    ]);
    for (const r of results) expect(r.error).toMatch(/administrator access/i);
    expect(mocks.api).not.toHaveBeenCalled();
  });
});

describe('server actions validate, then defer to the API', () => {
  it('creates a draft and redirects to it', async () => {
    mocks.api.mockResolvedValue({ id: ID });
    await expect(createDraftAction({}, form({ slug: 'terms-of-service', locale: 'fr', jurisdiction: 'gb', title: ' T ', body: 'B', governingLocale: 'en' }))).rejects.toMatchObject({ digest: 'NEXT_REDIRECT', to: `/platform/legal/versions/${ID}` });
    expect(JSON.parse(mocks.api.mock.calls[0]![1].body)).toMatchObject({ slug: 'terms-of-service', locale: 'fr', jurisdiction: 'GB', title: 'T', governingLocale: 'en' });
  });
  it('rejects an unknown document, bad jurisdiction and empty text without calling the API', async () => {
    expect((await createDraftAction({}, form({ slug: 'nope', locale: 'en', title: 't', body: 'b' }))).error).toBeTruthy();
    expect((await createDraftAction({}, form({ slug: 'terms-of-service', locale: 'en', jurisdiction: 'bad code', title: 't', body: 'b' }))).error).toMatch(/GLOBAL/);
    expect((await createDraftAction({}, form({ slug: 'terms-of-service', locale: 'en', title: 't', body: ' ' }))).error).toBeTruthy();
    expect(mocks.api).not.toHaveBeenCalled();
  });
  it('requires a confirmation and a real date before publishing, and an acknowledgement when no reference exists', async () => {
    expect((await publishAction({}, form({ id: ID, effectiveDate: '2031-01-01' }))).error).toMatch(/confirmation/);
    expect((await publishAction({}, form({ id: ID, confirm: 'on', effectiveDate: '2031-02-31' }))).error).toMatch(/calendar date/);
    expect((await publishAction({}, form({ id: ID, confirm: 'on', effectiveDate: '2031-01-01', acknowledgeNoReference: 'required' }))).error).toMatch(/legal-review reference/);
    expect(mocks.api).not.toHaveBeenCalled();
    const ok = await publishAction({}, form({ id: ID, confirm: 'on', effectiveDate: '2031-01-01', acknowledgeNoReference: 'required', noReference: 'on' }));
    expect(ok.notice).toMatch(/Published/);
    expect(mocks.api).toHaveBeenCalledWith(`/platform/legal/versions/${ID}/publish`, { method: 'POST', body: JSON.stringify({ effectiveDate: '2031-01-01' }) });
  });
  it('records an internal approval with a composed reference and says it is not counsel review', async () => {
    expect((await approveAction({}, form({ id: ID }))).error).toMatch(/Confirm/);
    const r = await approveAction({}, form({ id: ID, confirm: 'on', versionNo: '3', jurisdictionReviewed: 'GB', reviewer: 'Example LLP', reference: 'R-1' }));
    expect(r.notice).toMatch(/not proof of independent legal-counsel review/);
    expect(JSON.parse(mocks.api.mock.calls[0]![1].body).legalReviewReference).toBe('Reviewer: Example LLP [unverified]; Ref: R-1; Jur: GB; v3');
  });
  it('shows the API reason when the server refuses (separation of duties, state conflicts)', async () => {
    mocks.api.mockRejectedValue(new ApiError('The author cannot approve their own version.', 403, 'LEGAL_SEPARATION_OF_DUTIES'));
    expect((await approveAction({}, form({ id: ID, confirm: 'on' }))).error).toMatch(/not authorized/);
    mocks.api.mockRejectedValue(new ApiError('Only an approved version can be published.', 409, 'LEGAL_STATE_CONFLICT'));
    expect((await publishAction({}, form({ id: ID, confirm: 'on', effectiveDate: '2031-01-01', acknowledgeNoReference: 'required', noReference: 'on' }))).error).toBe('Only an approved version can be published.');
  });
  it('rejects a malformed version id', async () => {
    expect((await submitAction({}, form({ id: '../x' }))).error).toMatch(/Invalid/);
  });
});

describe('editor, approval and publication panels', () => {
  it.each([['ar', arPlatform, 'اللغة', 'إنشاء مسودة'], ['fr', frPlatform, 'Langue', 'Créer un brouillon']] as const)(
    'localizes administrative draft controls in %s without changing document languages',
    (locale, platform, languageLabel, createLabel) => {
      render(<NextIntlClientProvider locale={locale} messages={{ platform }} timeZone="UTC">
        <CreateDraftForm slug="terms-of-service" documentTitle="Fixture" />
      </NextIntlClientProvider>);
      const language = screen.getByLabelText(languageLabel) as HTMLSelectElement;
      expect(Array.from(language.options, (o) => o.value)).toEqual(['en', 'fr', 'es', 'ar']);
      expect(language.value).toBe('en');
      expect(screen.getByRole('button', { name: createLabel })).toBeTruthy();
    },
  );

  it('previews the draft as unpublished, as plain text, with validation and unsaved-change protection', async () => {
    const user = userEvent.setup();
    renderWithIntl(<DraftEditor version={version()} />);
    expect(screen.getByText(/UNPUBLISHED DRAFT/)).toBeTruthy();
    const body = screen.getByLabelText(/Legal text/);
    await user.clear(body);
    await user.type(body, '# H\n\n<script>alert(1)</script>');
    const preview = screen.getByRole('region', { name: 'Draft preview' });
    expect(preview.querySelector('script')).toBeNull();
    expect(within(preview).getByText('<script>alert(1)</script>')).toBeTruthy();
    expect(screen.getByText(/unsaved changes/i)).toBeTruthy();
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    await user.clear(body);
    expect(screen.getByRole('alert').textContent).toMatch(/Enter the legal text/);
    expect((screen.getByRole('button', { name: 'Save draft' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('does not warn about unload when nothing changed', () => {
    renderWithIntl(<DraftEditor version={version()} />);
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
  });
  it('approval panel states internal approval is not independent legal review and previews the recorded reference', async () => {
    const user = userEvent.setup();
    renderWithIntl(<ApprovePanel version={version({ status: 'in_review', versionNo: 4, jurisdiction: 'GB' })} />);
    expect(screen.getByText(/not proof of independent legal-counsel review/i)).toBeTruthy();
    expect(screen.getByText(/Recorded reference: none/)).toBeTruthy();
    await user.type(screen.getByLabelText(/Reviewing lawyer or firm/), 'Example LLP');
    expect(screen.getByText(/Reviewer: Example LLP \[unverified\]; Jur: GB; v4/)).toBeTruthy();
  });
  it('publish needs a date, the confirmation and (without a reference) an acknowledgement; it names the exact version', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PublishPanel version={version({ status: 'approved', locale: 'fr', versionNo: 7, jurisdiction: 'GB', translationStatus: 'approved' })} documentTitle="Global Terms of Service" blockers={[]} />);
    expect(screen.getByText('Global Terms of Service')).toBeTruthy();
    expect(screen.getByText('GB')).toBeTruthy(); expect(screen.getByText('7')).toBeTruthy();
    expect(screen.getByText('none recorded')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Publish version' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Effective date'), { target: { value: '2031-05-01' } });
    await user.click(screen.getByLabelText(/I confirm I am publishing version 7/));
    expect(button.disabled).toBe(true);
    await user.click(screen.getByLabelText(/no external legal-review reference is recorded/));
    expect(button.disabled).toBe(false);
  });
  it('publish stays disabled while a translation lacks its approval', async () => {
    renderWithIntl(<PublishPanel version={version({ status: 'approved', locale: 'fr', translationStatus: 'in_review', legalReviewReference: 'R' })} documentTitle="T" blockers={['This translation needs its own translation approval before it can be published.']} />);
    expect(screen.getByRole('alert').textContent).toMatch(/translation approval/);
    fireEvent.change(screen.getByLabelText('Effective date'), { target: { value: '2031-05-01' } });
    await userEvent.click(screen.getByLabelText(/I confirm/));
    expect((screen.getByRole('button', { name: 'Publish version' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
