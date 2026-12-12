import { createTranslator } from 'next-intl';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import en from '../../../messages/en/landing.json';
import { publicApiFetch } from '@/lib/public-api-client';
import BusinessDirectoryPage, { generateMetadata } from './page';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/public-api-client', () => ({ publicApiFetch: vi.fn() }));
vi.mock('next-intl/server', () => ({
  getLocale: async () => 'en',
  getTranslations: async (namespace: string) => createTranslator({ locale: 'en', messages: { landing: en }, namespace: namespace as never }),
}));

const HANDLE_A = 'AbCdEfGhIjKlMnOpQrStUv';
const result = {
  businesses: [
    { handle: HANDLE_A, name: 'Blue Cafe', summary: 'Coffee and pastries', category: { key: 'food', name: 'Food' }, city: 'London', countryCode: 'GB', joinable: true, verified: true },
    { handle: 'ZyXwVuTsRqPoNmLkJiHgFe', name: 'Zed Gym', summary: null, category: null, city: null, countryCode: null, joinable: false },
  ],
  categories: [{ key: 'food', name: 'Food' }],
  places: [{ countryCode: 'GB', cities: ['London'] }],
};

describe('/businesses public directory (BP-02)', () => {
  beforeEach(() => { vi.mocked(publicApiFetch).mockReset(); });

  it('lists published businesses with links to their public profiles and flags only public facts', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue(result);
    renderWithIntl(await BusinessDirectoryPage({ searchParams: Promise.resolve({}) }));
    expect(publicApiFetch).toHaveBeenCalledWith('/public/businesses?locale=en');
    expect(screen.getByRole('heading', { level: 1, name: 'Find a business on Tentaship' })).toBeInTheDocument();
    const list = screen.getByTestId('directory-results');
    expect(within(list).getByRole('link', { name: 'Blue Cafe' })).toHaveAttribute('href', `/b/${HANDLE_A}`);
    expect(within(list).getByText('Verified')).toBeInTheDocument();
    expect(within(list).getAllByText('Loyalty programme')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: '2 businesses' })).toBeInTheDocument();
    // BP-04: listing never enrols; the only paths are the business's own QR + consent and the existing wallet.
    expect(screen.getByText(/Listing never enrols you/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Already a member? Open your wallet' })).toHaveAttribute('href', '/loyalty/dashboard');
    expect(document.querySelector('a[href^="/loyalty/join"], form[action*="join"]')).toBeNull();
  });

  it('forwards only validated filters to the API and offers a way to clear them', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue({ ...result, businesses: [] });
    renderWithIntl(await BusinessDirectoryPage({ searchParams: Promise.resolve({ q: 'cafe', country: 'gb', category: "x'; drop", city: 'London' }) }));
    expect(publicApiFetch).toHaveBeenCalledWith('/public/businesses?locale=en&q=cafe&country=GB&city=London');
    expect(screen.getByText('No listed businesses match your search.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/businesses');
  });

  it('shows a plain unavailable message when the directory cannot be loaded', async () => {
    vi.mocked(publicApiFetch).mockImplementation(() => { throw new Error('down'); });
    renderWithIntl(await BusinessDirectoryPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole('alert')).toHaveTextContent('The directory is unavailable right now. Please try again later.');
  });

  it('indexes only the plain directory and canonicalises to /businesses', async () => {
    const plain = await generateMetadata({ searchParams: Promise.resolve({}) });
    expect(plain.alternates?.canonical).toBe('/businesses');
    expect(plain.robots).toEqual({ index: true, follow: true });
    const filtered = await generateMetadata({ searchParams: Promise.resolve({ q: 'cafe' }) });
    expect(filtered.robots).toEqual({ index: false, follow: true });
    expect(plain.title).toEqual({ absolute: 'Business directory | Tentaship' });
  });
});
