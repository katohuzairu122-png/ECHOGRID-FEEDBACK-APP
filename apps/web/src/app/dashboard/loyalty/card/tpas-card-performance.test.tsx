import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ business: vi.fn(), gate: vi.fn(), fetch: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/business', () => ({ getActiveBusiness: m.business }));
vi.mock('@/lib/workspace-guard', () => ({ programmeGate: m.gate }));
vi.mock('@/lib/api-client', () => ({ apiFetch: m.fetch }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }));
vi.mock('../loyalty-subnav', () => ({ LoyaltySubnav: () => null }));
vi.mock('@/components/card-designer/card-designer', () => ({ CardDesigner: () => null }));
import LoyaltyCardPage from './page';
import { ApiError } from '@/lib/api-error';

beforeEach(() => {
  vi.clearAllMocks();
  m.business.mockResolvedValue({ id: 'biz', name: 'Synthetic business' });
  m.gate.mockResolvedValue(null);
});
const programme = { programmes: [{ id: 'prog', status: 'active', type: 'LP-03' }] };
describe('TPAS frontend card request orchestration', () => {
  it('starts the independent asset read, and reaches design and starter reads even while assets are pending', async () => {
    let releaseAssets!: (value: unknown) => void;
    m.fetch.mockImplementation((path: string) => {
      if (path === '/business-assets') return new Promise((resolve) => { releaseAssets = resolve; });
      if (path === '/loyalty/programmes') return Promise.resolve(programme);
      if (path.includes('/programmes/prog')) return Promise.resolve([]);
      if (path.includes('/starters?')) return Promise.resolve({ starters: [] });
      throw new Error('Unexpected request ' + path);
    });
    const pending = LoyaltyCardPage();
    await vi.waitFor(() => {
      expect(m.fetch).toHaveBeenCalledWith('/business-assets', { businessId: 'biz' });
      expect(m.fetch).toHaveBeenCalledWith('/loyalty-card-designs/programmes/prog', { businessId: 'biz' });
      expect(m.fetch).toHaveBeenCalledWith('/loyalty-card-designs/starters?type=LP-03', { businessId: 'biz' });
    });
    releaseAssets([]);
    await expect(pending).resolves.toBeTruthy();
  });
  it('does not read starters if the design endpoint is disabled, and does not fetch any data when access is blocked', async () => {
    m.fetch.mockImplementation((path: string) => {
      if (path === '/business-assets') return Promise.resolve([]);
      if (path === '/loyalty/programmes') return Promise.resolve(programme);
      if (path.includes('/programmes/prog')) return Promise.reject(new ApiError( 'disabled', 404 ));
      throw new Error('Unexpected request ' + path);
    });
    await expect(LoyaltyCardPage()).resolves.toBeTruthy();
    expect(m.fetch.mock.calls.some(([route]) => String(route).includes('/starters?'))).toBe(false);
    m.fetch.mockClear();
    m.gate.mockResolvedValue('BLOCKED');
    await expect(LoyaltyCardPage()).resolves.toBe('BLOCKED');
    expect(m.fetch).not.toHaveBeenCalled();
  });
});
