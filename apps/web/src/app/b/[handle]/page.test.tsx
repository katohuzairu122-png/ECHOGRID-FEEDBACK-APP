import { createTranslator } from 'next-intl';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import en from '../../../../messages/en/landing.json';
import es from '../../../../messages/es/landing.json';
import fr from '../../../../messages/fr/landing.json';
import ar from '../../../../messages/ar/landing.json';
import { ApiError } from '@/lib/api-error';
import { publicApiFetch } from '@/lib/public-api-client';
import PublicBusinessProfilePage from './page';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/public-api-client', () => ({ publicApiFetch: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async (namespace: string) => createTranslator({ locale: 'en', messages: { landing: en }, namespace: namespace as never }),
}));

const HANDLE = 'AbCdEfGhIjKlMnOpQrStUv';
const profile = {
  handle: HANDLE,
  name: 'Blue Cafe',
  summary: 'Coffee and cake',
  description: 'Family run since 2010.',
  category: { key: 'cafe', name: 'Cafe' },
  websiteUrl: 'https://example.com',
  city: 'Leeds',
  countryCode: 'GB',
  joinable: true,
  locations: [{ kind: 'place', label: 'Main shop', countryCode: 'GB', city: 'Leeds', region: null, streetAddress: '1 High St' }],
};
const render = async (handle = HANDLE) => renderWithIntl(await PublicBusinessProfilePage({ params: Promise.resolve({ handle }) }));

describe('/b/[handle] (A11-WEB-2)', () => {
  beforeEach(() => {
    vi.mocked(publicApiFetch).mockReset();
  });

  it('shows the public profile and a join path that still goes through the QR flow', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue(profile);
    await render();
    expect(publicApiFetch).toHaveBeenCalledWith(`/public/businesses/${HANDLE}?locale=en`);
    expect(screen.getByRole('heading', { name: 'Blue Cafe' })).toBeInTheDocument();
    expect(screen.getByText('1 High St, Leeds, GB')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Visit website' })).toHaveAttribute('rel', 'noopener noreferrer nofollow');
    expect(screen.getByRole('link', { name: 'How to join' })).toHaveAttribute('href', '/loyalty/join?q=Blue%20Cafe');
  });

  it('offers no join link when the business has no active QR code', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue({ ...profile, joinable: false });
    await render();
    expect(screen.queryByRole('link', { name: 'How to join' })).toBeNull();
  });

  it('never renders a non-http website link', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue({ ...profile, websiteUrl: 'javascript:void(0)' });
    await render();
    expect(screen.queryByRole('link', { name: 'Visit website' })).toBeNull();
  });

  it('is a 404 for an unknown or malformed handle (the latter without calling the API)', async () => {
    vi.mocked(publicApiFetch).mockRejectedValue(new ApiError('Not found.', 404, 'PROFILE_NOT_FOUND'));
    await expect(render()).rejects.toThrow('NEXT_NOT_FOUND');
    vi.mocked(publicApiFetch).mockClear();
    await expect(render('bad handle')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(publicApiFetch).not.toHaveBeenCalled();
  });

  it('shows an unavailable state when the API fails', async () => {
    vi.mocked(publicApiFetch).mockRejectedValue(new Error('boom'));
    await render();
    expect(screen.getByRole('status')).toHaveTextContent('unavailable');
  });

  it('has every profile-page string in all four languages', () => {
    const page = (m: unknown) => (m as { lp: { profilePage: Record<string, string> } }).lp.profilePage;
    const keys = Object.keys(page(en)).sort();
    for (const locale of [es, fr, ar]) {
      expect(Object.keys(page(locale)).sort()).toEqual(keys);
      for (const v of Object.values(page(locale))) expect(v.trim().length).toBeGreaterThan(0);
    }
  });
});
