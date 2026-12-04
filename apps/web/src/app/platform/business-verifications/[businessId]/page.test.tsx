import { createTranslator } from 'next-intl';
import { cleanup, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import en from '../../../../../messages/en/platform.json';
import es from '../../../../../messages/es/platform.json';
import fr from '../../../../../messages/fr/platform.json';
import ar from '../../../../../messages/ar/platform.json';
import { apiFetch } from '@/lib/api-client';
import { getCurrentUser } from '@/lib/platform';
import BusinessVerificationReviewPage from './page';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/api-client', () => ({ apiFetch: vi.fn(), ApiError: class ApiError extends Error { status = 500; } }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: vi.fn() }));
vi.mock('@/lib/actions/business-verification', () => ({ decideBusinessVerificationAction: vi.fn() }));
vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => createTranslator({ locale: 'en', messages: { platform: en }, namespace: namespace as never }),
}));

const detail = (state: string) => ({
  business: { id: 'b1', name: 'Blue Cafe', legalName: null },
  status: { state, version: 3, expiresAt: null, reviewDueAt: null },
  declared: { entityType: 'registered_company', countryCode: 'GB' },
  requiredDocuments: ['registration_certificate', 'operating_location_proof', 'representative_authorisation'],
  evidence: [{ id: 'e1', documentType: 'registration_certificate', status: 'ready', contentType: 'application/pdf', byteSize: 20480, createdAt: '2026-12-01T00:00:00Z' }],
  events: [{ id: 'v1', decision: 'submit', previousState: 'unverified', newState: 'pending', actorKind: 'business', reasonCode: null, reasonNote: null, createdAt: '2026-12-01T10:00:00Z' }],
});
const render = async (state: string, role = 'admin') => {
  vi.mocked(getCurrentUser).mockResolvedValue({ platformRole: role } as never);
  vi.mocked(apiFetch).mockResolvedValue(detail(state) as never);
  return renderWithIntl(await BusinessVerificationReviewPage({ params: Promise.resolve({ businessId: 'b1' }), searchParams: Promise.resolve({}) }), { locale: 'en', messages: { platform: en } } as never);
};

describe('platform business verification review page', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('offers only the decisions the lifecycle allows from the current state', async () => {
    await render('under_review');
    const options = [...(screen.getByRole('combobox', { name: 'Decision' }) as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(['request_more_information', 'verify', 'reject', 'revoke']);
  });

  it('offers nothing that would skip review from a lost state, and says so', async () => {
    await render('restricted');
    const options = [...(screen.getByRole('combobox', { name: 'Decision' }) as HTMLSelectElement).options].map((o) => o.value);
    expect(options).toEqual(['revoke', 'reopen']);
    expect(options).not.toContain('verify');
    cleanup();
    await render('rejected');
    expect(screen.getByText('No decision is available from this state.')).toBeInTheDocument();
  });

  it('shows document metadata and history but never a storage key or link', async () => {
    const { container } = await render('pending');
    expect(screen.getByText(/application\/pdf · 20 KB/)).toBeInTheDocument();
    expect(screen.getByTestId('verification-history')).toHaveTextContent('Submitted · Unverified → Pending verification');
    expect(container.querySelector('a[href*="storage"], a[href*="verification/"]')).toBeNull();
  });

  it('is hidden from anyone who is not a platform admin', async () => {
    await expect(render('pending', 'support')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('has complete translations in every language', () => {
    const keys = (o: unknown, p = ''): string[] => Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    const base = keys(en.verification).sort();
    for (const l of [es, fr, ar]) expect(keys(l.verification).sort()).toEqual(base);
  });
});
