import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { PartnerTermsView } from './partner-terms-view';

const data = {
  policyVersion: 'PC-ECON/1',
  terms: 'Echo Grid Partner Program PC-ECON/1: Partner Credits are noncash.',
  termsDigest: 'a'.repeat(64),
};

describe('PartnerTermsView (read-only)', () => {
  it('shows the version, the terms text and the digest exactly as served', () => {
    renderWithIntl(<PartnerTermsView result={{ status: 'ready', data }} />);
    expect(screen.getByTestId('policy-version')).toHaveTextContent('PC-ECON/1');
    expect(screen.getByTestId('terms-text')).toHaveTextContent(data.terms);
    expect(screen.getByTestId('terms-digest')).toHaveTextContent(data.termsDigest);
  });

  it('exposes no accept or enroll control and distinguishes unavailable from absence', () => {
    const { rerender } = renderWithIntl(<PartnerTermsView result={{ status: 'ready', data }} />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByTestId('partner-status')).toHaveAttribute('data-state', 'unavailable');
    rerender(<PartnerTermsView result={{ status: 'ready', data }} enrollment={{ status: 'ready', enrollment: null }} />);
    expect(screen.getByTestId('partner-status')).toHaveAttribute('data-state', 'absent');
    expect(screen.getByTestId('partner-status')).toHaveTextContent('Not a member');
  });

  it.each(['active', 'suspended', 'left'] as const)('shows only the actual recorded %s status', (status) => {
    renderWithIntl(<PartnerTermsView result={{ status: 'ready', data }}
      enrollment={{ status: 'ready', enrollment: {
        status, policyVersion: 'PC-ECON/1', acceptedAt: '2026-12-01T00:00:00Z',
        effectiveAt: '2026-12-02T00:00:00Z', suspendedAt: null,
      } }} />);
    expect(screen.getByTestId('partner-status')).toHaveAttribute('data-state', status);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('keeps digest collapsed and only exposes a settlement link with the existing permission', () => {
    const { rerender } = renderWithIntl(<PartnerTermsView result={{ status: 'ready', data }} />);
    expect(screen.getByTestId('terms-digest').closest('details')).not.toHaveAttribute('open');
    expect(screen.queryByRole('link', { name: 'Orphan settlement' })).not.toBeInTheDocument();
    rerender(<PartnerTermsView result={{ status: 'ready', data }} canViewSettlements />);
    expect(screen.getByRole('link', { name: 'Orphan settlement' })).toHaveAttribute('href', '/dashboard/settlements');
  });

  it('a forbidden read is an explicit denial with no retry and no terms', () => {
    renderWithIntl(<PartnerTermsView result={{ status: 'forbidden' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('business-wide billing management access');
    expect(screen.queryByTestId('terms-text')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('an outage is never shown as empty terms and offers a retry', () => {
    renderWithIntl(<PartnerTermsView result={{ status: 'unavailable' }} />);
    expect(screen.getByRole('status')).toHaveTextContent('could not be loaded');
    expect(screen.queryByTestId('terms-text')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/dashboard/billing/partner-terms');
  });
});
