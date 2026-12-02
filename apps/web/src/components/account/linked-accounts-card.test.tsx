import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { LinkedAccountsCard } from './linked-accounts-card';

vi.mock('@/lib/actions/identity-links', () => ({
  linkBusinessAccountAction: vi.fn(),
  linkCustomerAccountAction: vi.fn(),
  switchAccountAction: vi.fn(),
  unlinkFromBusinessAction: vi.fn(),
  unlinkFromCustomerAction: vi.fn(),
}));

describe('LinkedAccountsCard (CX-30)', () => {
  it('customer side, not linked: asks for the business account email and password and explains nothing is merged', () => {
    renderWithIntl(
      <LinkedAccountsCard side="customer" status={{ linked: false, otherLoginEmail: null }} />,
    );
    expect(screen.getByText('Linked accounts')).toBeInTheDocument();
    expect(screen.getByLabelText('Business account email')).toBeRequired();
    expect(screen.getByLabelText('Business account password')).toHaveAttribute('type', 'password');
    expect(screen.getByText(/never merges your accounts/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Link accounts' })).toBeInTheDocument();
  });

  it('business side, not linked: asks for the customer account details', () => {
    renderWithIntl(
      <LinkedAccountsCard side="business" status={{ linked: false, otherLoginEmail: null }} />,
    );
    expect(screen.getByLabelText('Customer account email')).toBeRequired();
    expect(screen.getByLabelText('Customer account password')).toBeRequired();
  });

  it('linked: shows the linked email, a switch form that re-asks the other password, and an unlink form that re-asks the own password', () => {
    const { container } = renderWithIntl(
      <LinkedAccountsCard
        side="customer"
        status={{ linked: true, otherLoginEmail: 'biz@example.com' }}
      />,
    );
    expect(screen.getByText('Linked to biz@example.com')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Switch to my business account' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Business account password')).toHaveAttribute('type', 'password');
    expect(container.querySelector('input[name="target"]')).toHaveValue('business');
    expect(screen.getByLabelText('Your current password')).toBeRequired();
    expect(screen.getByRole('button', { name: 'Unlink accounts' })).toBeInTheDocument();
    // The switch form carries no email field: the server uses its own link record.
    expect(container.querySelectorAll('input[type="email"]')).toHaveLength(0);
  });

  it('business side linked: the switch goes to the customer account', () => {
    const { container } = renderWithIntl(
      <LinkedAccountsCard
        side="business"
        status={{ linked: true, otherLoginEmail: 'c@example.com' }}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Switch to my customer account' }),
    ).toBeInTheDocument();
    expect(container.querySelector('input[name="target"]')).toHaveValue('customer');
  });
});
