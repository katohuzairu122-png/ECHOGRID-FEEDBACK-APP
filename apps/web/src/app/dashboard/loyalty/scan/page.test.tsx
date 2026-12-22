import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl as render } from '@/test-utils';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/business', () => ({ getActiveBusiness: async () => ({ id: 'biz-1', name: 'Buddy Coffee' }) }));
vi.mock('@/lib/api-client', () => ({ apiFetch: async () => [{ branchId: null, branchName: null }] }));
vi.mock('@/lib/platform', () => ({ getCurrentUser: async () => ({ id: 'synthetic-staff', fullName: 'Ada Owner' }) }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => (key === 'cashierAppLink' ? 'Cashier app link' : key) }));
vi.mock('../loyalty-subnav', () => ({ LoyaltySubnav: () => <nav data-testid="loyalty-subnav" /> }));
vi.mock('@/lib/business-logo', () => ({ getBusinessLogoUrl: async () => 'https://media.example/logo' }));
vi.mock('./staff-qr-menu', () => ({ StaffQrMenu: () => <div data-testid="menu" /> }));

import StaffQrPage from './page';

describe('Serve customers page', () => {
  it('is the one counter tab: it leads to the Cashier app page (install, sessions, cashier accounts) instead of a second tab', async () => {
    render(await StaffQrPage());
    expect(screen.getByRole('link', { name: 'Cashier app link' })).toHaveAttribute('href', '/dashboard/cashier');
    expect(screen.getByTestId('menu')).toBeInTheDocument();
    // Serve customers sits inside Loyalty (sub-navigation) and shows the business's own logo.
    expect(screen.getByTestId('loyalty-subnav')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Buddy Coffee' })).toHaveAttribute('src', 'https://media.example/logo');
  });
});
