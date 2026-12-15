import { renderWithIntl as render, screen } from '@/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  apiFetch: vi.fn(), readCookieLocale: vi.fn(), getLocale: vi.fn(),
}));

vi.mock('@/lib/api-client', () => ({ apiFetch: h.apiFetch, ApiError: Error }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => ({}) }));
vi.mock('@/lib/customer-language', () => ({ readCookieLocale: h.readCookieLocale }));
vi.mock('next-intl/server', () => ({ getLocale: h.getLocale }));
vi.mock('./actions', () => ({ publishingAction: vi.fn(), manageAction: vi.fn() }));
vi.mock('../moderation', () => ({
  canUsePlatform: () => true, moderationPath: '/platform/network-moderation',
  locales: ['en', 'fr', 'es', 'ar'],
}));

import OfficialPublishingPage from './page';

describe('official publishing route content language', () => {
  beforeEach(() => {
    h.apiFetch.mockReset().mockResolvedValueOnce({ permissions: ['network:author'] }).mockResolvedValueOnce({ items: [] });
    h.getLocale.mockReset().mockResolvedValue('fr');
    h.readCookieLocale.mockReset().mockResolvedValue(null);
  });

  it('prefers the publisher’s explicitly selected language over the resolved request language', async () => {
    h.readCookieLocale.mockResolvedValue('ar');
    render(await OfficialPublishingPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByLabelText('Language')).toHaveValue('ar');
  });

  it('uses the existing resolved preference if no explicit language is stored', async () => {
    render(await OfficialPublishingPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByLabelText('Language')).toHaveValue('fr');
  });

  it('does not make preview-only Urdu an eligible official content language', async () => {
    h.getLocale.mockResolvedValue('ur');
    render(await OfficialPublishingPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByLabelText('Language')).toHaveValue('en');
    expect(screen.queryByRole('option', { name: 'ur' })).toBeNull();
  });
});
