import { isValidElement } from 'react';
import { render, screen } from '@testing-library/react';
import { createTranslator } from 'next-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import dashboard from '../../../../../../messages/es/dashboard.json';
import b2b from '../../../../../../messages/es/b2b.json';
import BusinessNetworkProfilePage from './page';
import { BusinessNetworkRoleDenied } from '../../role-denied';
import { apiFetch } from '@/lib/api-client';
import { getMyAccess } from '@/lib/permissions';

vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: 'es', namespace: namespace as never, messages: { dashboard, b2b } }),
}));
vi.mock('@/lib/business', () => ({ getActiveBusiness: vi.fn(async () => ({ id: 'business-a' })) }));
vi.mock('@/lib/api-client', () => ({ apiFetch: vi.fn() }));
vi.mock('@/lib/permissions', () => ({ getMyAccess: vi.fn() }));
vi.mock('@/lib/workspace-guard', () => ({ managementGate: vi.fn(async () => null) }));
vi.mock('@/lib/actions/b2b', () => ({ createB2bRequestAction: vi.fn(), reportB2bItemAction: vi.fn() }));
vi.mock('../../commercial-contact', () => ({ CommercialContactCard: () => null }));
vi.mock('../../inquiry-form', () => ({ InquiryForm: () => null }));

describe('Business Network profile localized copy', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('uses the denied presentation and does not issue a commercial read without b2b:view', async () => {
    vi.mocked(getMyAccess).mockResolvedValue({ known: true, permissions: new Set() });
    const view = await BusinessNetworkProfilePage({ params: Promise.resolve({ handle: 'sample-profile' }) });
    expect(isValidElement(view) && view.type).toBe(BusinessNetworkRoleDenied);
    expect(apiFetch).not.toHaveBeenCalled();
    render(await BusinessNetworkRoleDenied());
    expect(screen.getByRole('alert')).toHaveTextContent(dashboard.restricted.forbiddenTitle);
  });

  it('uses existing labels without changing the report reason codes or business-authored locations', async () => {
    vi.mocked(getMyAccess).mockResolvedValue({ known: true, permissions: new Set(['b2b:view']) });
    vi.mocked(apiFetch).mockImplementation(async (path) => {
      if (path.startsWith('/b2b/directory/')) return {
        businessId: 'business-b',
        handle: 'sample-profile',
        displayName: 'Fixture business',
        locations: [{ label: 'Owner-authored place', city: 'Kuwait', region: null, countryCode: 'KW' }],
      } as never;
      if (path === '/b2b/commercial-access') return { allowed: false } as never;
      return null as never;
    });
    render(await BusinessNetworkProfilePage({ params: Promise.resolve({ handle: 'sample-profile' }) }));
    expect(screen.getByRole('heading', { name: dashboard.publicProfile.locationsTitle })).toBeInTheDocument();
    expect(screen.getByText(/Owner-authored place/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: b2b.catalogue.back })).toHaveAttribute('href', '/dashboard/network');
    expect(screen.getByRole('option', { name: b2b.engagement.reportReason.unauthorized_content })).toHaveValue('unauthorized_content');
    expect(screen.getByRole('combobox')).toHaveValue('other');
  });
});
