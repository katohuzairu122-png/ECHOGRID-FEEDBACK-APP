import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl as render, screen } from '@/test-utils';
import { NextIntlClientProvider } from 'next-intl';
import { render as renderRaw } from '@testing-library/react';
import esLoyalty from '../../../../messages/es/loyalty.json';
import { BusinessSettlementForm } from './business-settlement-form';

vi.mock('@/lib/actions/settlements', () => ({ businessSettlementAction: vi.fn() }));

describe('BusinessSettlementForm layout', () => {
  it('localizes business-wide access without altering the branch scope', () => {
    renderRaw(<NextIntlClientProvider locale="es" timeZone="UTC" messages={{ loyalty: esLoyalty }}><BusinessSettlementForm contexts={[{ branchId: null, branchName: null }, { branchId: 'branch-1', branchName: 'Fixture branch' }]} /></NextIntlClientProvider>);
    expect(screen.getByRole('option', { name: esLoyalty.staff.serve.businessWide })).toHaveValue('');
    expect(screen.getByRole('option', { name: 'Fixture branch' })).toHaveValue('branch-1');
  });
  it('keeps every field and operation, with each label stacked above its own control', () => {
    render(<BusinessSettlementForm contexts={[{ branchId: null, branchName: null }]} />);
    for (const name of [
      'Customer-provided settlement reference',
      'Customer-provided access authorization reference',
    ]) {
      const input = screen.getByLabelText(name);
      // The label and its control share one stacked group; the list button is not in that group.
      expect(input.parentElement?.querySelector('button')).toBeNull();
    }
    expect(
      screen.getByRole('button', { name: 'Load authorized settlement queue' }),
    ).toHaveAttribute('value', 'list');
    expect(
      screen.getByRole('button', { name: 'Inspect consented reward information' }),
    ).toHaveAttribute('value', 'inspect');
    expect(screen.getByLabelText('Authorized business or branch')).toHaveAttribute(
      'name',
      'branchId',
    );
  });
});
