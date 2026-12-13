import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BranchDto } from '@echo-grid-feedback/shared-types';
import { renderWithIntl } from '@/test-utils';
import { BranchDirectory } from './branch-directory';

vi.mock('./qr-code-dialog', () => ({ QrCodeDialog: ({ trigger }: { trigger: React.ReactNode }) => trigger }));
vi.mock('@/lib/actions/branch-access', () => ({ loadBranchAccessAction: vi.fn(), branchAccessReauthAction: vi.fn(), branchSetCashierPasswordAction: vi.fn() }));
const north = { id: 'north', businessId: 'company', name: 'Central', slug: 'central', addressLine1: 'Main Street', addressLine2: null, city: 'Kampala', stateProvince: null, postalCode: null, countryCode: 'UG', timezone: 'Africa/Kampala', latitude: null, longitude: null, status: 'active', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' } satisfies BranchDto;
const south = { ...north, id: 'south', name: 'Market office', slug: 'market', addressLine1: null, city: 'Kuwait City', countryCode: 'KW', status: 'inactive' } satisfies BranchDto;

describe('professional branch directory', () => {
  it('offers branch management and filters without exposing edit/delete in the directory', async () => {
    const user = userEvent.setup();
    renderWithIntl(<BranchDirectory branches={[north, south]} businessName="Test business" complete canManage canSeeAnalytics />);
    expect(screen.getByRole('link', { name: 'Manage branch: Central' })).toHaveAttribute('href', '/dashboard/branches/north');
    expect(screen.queryByRole('button', { name: /delete|edit/i })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Administrative status'), 'inactive');
    expect(screen.getByRole('link', { name: 'Manage branch: Market office' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Manage branch: Central' })).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Search branches'), 'No such location');
    expect(screen.getByText('No branches match these filters.')).toBeInTheDocument();
  });

  it('renders only the projected management and creator labels for that card', () => {
    renderWithIntl(<BranchDirectory branches={[north, south]} businessName="Test business" complete canManage canSeeAnalytics={false} assignments={{
      north: { managers: ['North manager'], creator: 'Recorded creator', creatorRecorded: true, people: 1, cashiers: 0 },
      south: { managers: [], creator: null, creatorRecorded: false, people: 0, cashiers: 0 },
    }} />);
    expect(screen.getAllByText('North manager')).toHaveLength(1);
    expect(screen.getAllByText('Recorded creator')).toHaveLength(1);
    expect(screen.getByText('Not assigned')).toBeInTheDocument();
    expect(screen.getByText('Not recorded')).toBeInTheDocument();
  });

  it('labels bounded totals and only offers analytics if authorized', () => {
    renderWithIntl(<BranchDirectory branches={[north]} businessName="Test business" complete={false} canManage={false} canSeeAnalytics={false} />);
    expect(screen.getByText(/filters below cover these results only/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Branch feedback analytics' })).not.toBeInTheDocument();
  });

  it('BRANCH-PRO-03: Access Details appears on each card only for people allowed to manage cashiers', () => {
    const { unmount } = renderWithIntl(<BranchDirectory branches={[north, south]} businessName="Company" complete canManage canSeeAnalytics={false} canManageCashiers />);
    expect(screen.getAllByTestId('access-details')).toHaveLength(2);
    unmount();
    renderWithIntl(<BranchDirectory branches={[north, south]} businessName="Company" complete canManage canSeeAnalytics={false} />);
    expect(screen.queryByTestId('access-details')).toBeNull();
  });
});
