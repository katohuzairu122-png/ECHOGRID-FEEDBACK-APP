import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('server-only', () => ({}));
const m = vi.hoisted(() => ({
  business: vi.fn(), access: vi.fn(), gate: vi.fn(), api: vi.fn(),
  notFound: vi.fn(() => { throw new Error('NOT_FOUND'); }),
  redirect: vi.fn((path: string) => { throw new Error('REDIRECT:' + path); }),
}));
vi.mock('next/navigation', () => ({ notFound: m.notFound, redirect: m.redirect }));
vi.mock('next-intl/server', () => ({
  getTranslations: async () => (key: string) => key,
  getFormatter: async () => ({ number: (n: number) => String(n), dateTime: () => 'DATE' }),
}));
vi.mock('@/lib/business', () => ({ getActiveBusiness: m.business }));
vi.mock('@/lib/permissions', () => ({ getMyAccess: m.access }));
vi.mock('@/lib/workspace-guard', () => ({ managementGate: m.gate }));
vi.mock('@/lib/api-client', () => ({
  apiFetch: m.api,
  ApiError: class ApiError extends Error {
    constructor(message: string, public status: number) { super(message); }
  },
}));
vi.mock('@/components/workspace/restricted-panel', () => ({ RestrictedPanel: () => <p>unavailable</p> }));
vi.mock('./account-operations', () => ({
  AccountOperations: ({ canPurchase, canAdjust }: { canPurchase: boolean; canAdjust: boolean }) =>
    <p>operations:{String(canPurchase)}:{String(canAdjust)}</p>,
}));

import { ApiError } from '@/lib/api-client';
import CustomerAccountWorkspace from './page';

const id = 'aaaaaaaa-1111-4111-8111-111111111111';
const workspace = {
  account: { id, businessId: 'business-1', customerId: 'customer-1', points: 42, visitCount: 2, lastVisitAt: null, status: 'active' },
  membershipStatus: 'active', customerName: 'Test customer',
  membershipDates: { joined: '2026-12-01T00:00:00Z', left: null, suspended: null, business_exited: null, closed: null },
};
const transaction = { id: 'tx-1', loyaltyAccountId: id, type: 'adjustment', points: 5, notes: 'Correction', purchaseAmount: null, createdAt: '2026-12-01T00:00:00Z' };
const access = (...permissions: string[]) => m.access.mockResolvedValue({ known: true, permissions: new Set(permissions) });
const page = (offset?: string, accountId = id) => CustomerAccountWorkspace({
  params: Promise.resolve({ accountId }),
  searchParams: Promise.resolve(offset === undefined ? {} : { offset }),
});

beforeEach(() => {
  vi.clearAllMocks();
  m.business.mockResolvedValue({ id: 'business-1', name: 'Test business' });
  m.gate.mockResolvedValue(null);
  access('loyalty:accounts:view', 'loyalty:serve', 'loyalty:adjust');
  m.api.mockImplementation(async (path: string) => path.endsWith('/workspace') ? workspace : [transaction]);
});

describe('LOY-CAM-01A customer workspace', () => {
  it('renders authorized account, membership, operations and recorded history', async () => {
    render(await page());
    expect(screen.getByRole('heading', { name: 'Test customer', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'customer.rewardWallet.businessRewards' })).toHaveAttribute('href', '/dashboard/loyalty/accounts/' + id + '/rewards');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('directory.status.active')).toBeInTheDocument();
    expect(screen.getByText('operations:true:true')).toBeInTheDocument();
    expect(screen.getByText('Correction')).toBeInTheDocument();
    expect(m.api).toHaveBeenCalledWith('/loyalty/accounts/' + id + '/workspace', { businessId: 'business-1', cache: 'no-store' });
  });

  it('hides operations without their individual grants', async () => {
    access('loyalty:accounts:view');
    render(await page());
    expect(screen.queryByText(/operations:/)).not.toBeInTheDocument();
  });

  it('does not show manual adjustments for a serve-only management grant', async () => {
    access('loyalty:accounts:view', 'loyalty:serve');
    render(await page());
    expect(screen.getByText('operations:true:false')).toBeInTheDocument();
  });

  it('denies missing directory permission before reading customer data', async () => {
    access('loyalty:serve');
    await expect(page()).rejects.toThrow('NOT_FOUND');
    expect(m.api).not.toHaveBeenCalled();
  });

  it('denies malformed account IDs before calling the API', async () => {
    await expect(page(undefined, '../other')).rejects.toThrow('NOT_FOUND');
    expect(m.api).not.toHaveBeenCalled();
  });

  it('rejects a mismatched business and does not fetch transaction history', async () => {
    m.api.mockResolvedValue({ ...workspace, account: { ...workspace.account, businessId: 'foreign' } });
    await expect(page()).rejects.toThrow('NOT_FOUND');
    expect(m.api).toHaveBeenCalledTimes(1);
  });

  it('fails closed when the server denies the scoped read', async () => {
    m.api.mockRejectedValue(new ApiError('denied', 403));
    await expect(page()).rejects.toThrow('NOT_FOUND');
    expect(m.api).toHaveBeenCalledTimes(1);
  });

  it('rejects transaction records for another account', async () => {
    m.api.mockImplementation(async (path: string) => path.endsWith('/workspace') ? workspace : [{ ...transaction, loyaltyAccountId: 'foreign' }]);
    await expect(page()).rejects.toThrow('NOT_FOUND');
  });

  it('renders persisted suspension date and suppresses purchases without removing adjustment authority', async () => {
    m.api.mockImplementation(async (path: string) => path.endsWith('/workspace')
      ? { ...workspace, membershipStatus: 'suspended', membershipDates: { ...workspace.membershipDates, suspended: '2026-12-02T00:00:00Z' } }
      : [transaction]);
    render(await page());
    expect(screen.getByText('operations:false:true')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('customer.rewardWallet.membershipUnavailable');
    expect(screen.getByText('directory.columns.joined')).toBeInTheDocument();
    expect(screen.getAllByText('directory.status.suspended')).toHaveLength(2);
    expect(screen.getByText('Correction')).toBeInTheDocument();
  });

  it('bounds pagination and uses a lookahead row', async () => {
    await page('40');
    expect(m.api).toHaveBeenLastCalledWith(expect.stringContaining('limit=21&offset=40'), expect.anything());
    await page('-1');
    expect(m.api).toHaveBeenLastCalledWith(expect.stringContaining('limit=21&offset=0'), expect.anything());
  });
});
