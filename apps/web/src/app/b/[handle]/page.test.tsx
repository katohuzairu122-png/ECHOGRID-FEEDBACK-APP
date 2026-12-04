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
  logoAssetId: null,
  coverAssetId: null,
  hours: [{ day: 'mon', closed: false, intervals: [{ open: '09:00', close: '17:00' }] }, { day: 'sun', closed: true, intervals: [] }],
  social: [{ platform: 'instagram', url: 'https://instagram.com/blue' }],
  contact: { email: 'hello@blue.example', phone: '+441134960000' },
  programme: {
    type: 'LP-01',
    view: { kind: 'stamps', stamps: 0, threshold: 5, rewardId: 'r1', completedCards: 0, expiresAt: null, expired: false, fraction: 0 },
    rewardNames: { r1: 'a free coffee' },
    look: { backgroundColor: '#111827', textColor: '#ffffff', accentColor: '#f97316', stampIcon: 'star', progressStyle: 'stamps_grid', termsText: 'Terms apply.', programmeName: 'Blue stamps' },
  },
  verification: null,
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
    expect(screen.getAllByRole('link', { name: 'Join this business' })[0]).toHaveAttribute('href', '/loyalty/join?q=Blue%20Cafe');
    expect(screen.getByTestId('profile-cover')).toBeInTheDocument();
    expect(screen.getByTestId('profile-logo')).toHaveTextContent('B'); // fallback badge: no image storage bound
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByTestId('profile-hours')).toHaveTextContent('09:00–17:00');
    expect(screen.getByTestId('profile-hours')).toHaveTextContent('Closed');
    expect(screen.getByRole('link', { name: 'Instagram' })).toHaveAttribute('href', 'https://instagram.com/blue');
    expect(screen.getByRole('link', { name: /Call/ })).toHaveAttribute('href', 'tel:+441134960000');
    expect(screen.getByRole('link', { name: /hello@blue.example/ })).toHaveAttribute('href', 'mailto:hello@blue.example');
    expect(screen.getByTestId('profile-programme-card')).toHaveTextContent('Collect 5 stamps to earn a free coffee.');
    expect(screen.getByTestId('profile-programme-card')).toHaveTextContent('Blue stamps');
    expect(screen.getByTestId('profile-programme-card')).toHaveTextContent('Your own progress appears after you join.');
    expect(screen.queryByText(/verified/i)).toBeNull();
  });

  it('shows the verified badge only while the API reports a current verification', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue({ ...profile, verification: { status: 'verified', verifiedAt: '2026-12-01T00:00:00.000Z' } });
    await render();
    expect(screen.getByTestId('verified-badge')).toHaveTextContent('Verified business');
  });

  it('offers no join link when the business has no active QR code', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue({ ...profile, joinable: false });
    await render();
    expect(screen.queryByRole('link', { name: 'Join this business' })).toBeNull();
    expect(screen.queryByTestId('join-bar')).toBeNull();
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
      expect(Object.keys((page(locale) as unknown as { programme: object }).programme).sort()).toEqual(Object.keys((page(en) as unknown as { programme: object }).programme).sort());
      for (const v of Object.values(page(locale))) if (typeof v === 'string') expect(v.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('public media seam', () => {
  it('returns no image until a storage origin is configured, and only for a UUID over https', async () => {
    const { publicMediaUrl } = await import('@/lib/public-media');
    const id = '3f0c1b2a-8d4e-4f6a-9b1c-2d3e4f5a6b7c';
    expect(publicMediaUrl(id, undefined)).toBeNull();
    expect(publicMediaUrl(id, 'http://media.example')).toBeNull();
    expect(publicMediaUrl('../etc/passwd', 'https://media.example')).toBeNull();
    expect(publicMediaUrl(id, 'https://media.example/public/')).toBe(`https://media.example/public/${id}`);
  });
});
