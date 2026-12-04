import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { publicApiFetch } from '@/lib/public-api-client';
import { BusinessShowcase } from './business-showcase';
import { HeroEntry } from './hero-entry';
import { CommunityPresentation } from './community-presentation';
import { BusinessAcquisition } from './business-acquisition';

vi.mock('server-only', () => ({}));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
vi.mock('@/lib/public-api-client', () => ({ publicApiFetch: vi.fn() }));
vi.mock('./showcase-carousel', () => ({ ShowcaseCarousel: ({ businesses }: { businesses: unknown[] }) => <div data-testid="carousel">{businesses.length}</div> }));

describe('BusinessShowcase (LP-03/LP-04)', () => {
  beforeEach(() => {
    vi.mocked(publicApiFetch).mockReset();
  });
  it('shows category chips linking to the existing join route and the carousel', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue({
      businesses: [{ name: 'A', category: { key: 'cafe', name: 'Café' } }],
      categories: [{ key: 'cafe', name: 'Café' }],
    });
    render(await BusinessShowcase());
    expect(screen.getByRole('link', { name: 'Café' })).toHaveAttribute('href', '/loyalty/join?category=cafe');
    expect(screen.getByTestId('carousel')).toHaveTextContent('1');
  });
  it('shows an empty state, claiming no businesses', async () => {
    vi.mocked(publicApiFetch).mockResolvedValue({ businesses: [], categories: [] });
    render(await BusinessShowcase());
    expect(screen.getByText('empty')).toBeInTheDocument();
    expect(screen.queryByTestId('carousel')).not.toBeInTheDocument();
  });
  it('shows an error state when the API is unavailable', async () => {
    vi.mocked(publicApiFetch).mockImplementation(async () => {
      throw new Error('down');
    });
    render(await BusinessShowcase());
    expect(screen.getByRole('status')).toHaveTextContent('error');
  });
});

describe('HeroEntry (LP-02)', () => {
  it('links only to existing authorised routes', async () => {
    render(await HeroEntry());
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/loyalty/signup', '/loyalty/login', '/signup?role=business', '/login?role=business']);
  });
});

describe('CommunityPresentation (LP-08)', () => {
  it('marks only Points & Membership available; Feed, Badges, Shuffle, Drops are planned', async () => {
    render(await CommunityPresentation());
    expect(screen.getAllByText('available')).toHaveLength(1);
    expect(screen.getAllByText('planned')).toHaveLength(4);
  });
});

describe('BusinessAcquisition (LP-09)', () => {
  it('presents eight value cards with calls to action on existing business routes and no pricing', async () => {
    const { container } = render(await BusinessAcquisition());
    expect(container.querySelectorAll('li[data-testid^="acq-"]')).toHaveLength(8);
    expect(container.querySelectorAll('figure')).toHaveLength(8); // every feature has its own visual (LP-VISUAL-01)
    expect(container.querySelectorAll('img').length).toBeGreaterThanOrEqual(6); // real photographs, none hot-linked
    container.querySelectorAll('img').forEach((img) => expect(img.getAttribute('src')).toMatch(/^\/landing\/photo-[a-z]+\.webp$/));
    expect(screen.getByRole('link', { name: 'register' })).toHaveAttribute('href', '/signup?role=business');
    expect(screen.getByRole('link', { name: 'login' })).toHaveAttribute('href', '/login?role=business');
    expect(container.textContent).not.toMatch(/\$|price|pricing|plan|subscription/i);
  });
});
