import { render, screen, within, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ purchase: vi.fn(), adjust: vi.fn() }));
vi.mock('@/lib/actions/loyalty', () => ({ recordPurchaseAction: m.purchase, adjustPointsAction: m.adjust }));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

import { AccountOperations } from './account-operations';

beforeEach(() => { vi.clearAllMocks(); });

describe('business customer account inline operations', () => {
  it('exposes both direct operations without opening a dialog or making a mutation', async () => {
    render(<AccountOperations accountId="a" canPurchase canAdjust />);
    const purchase = screen.getByRole('form', { name: 'purchaseTab' });
    const adjustment = screen.getByRole('form', { name: 'adjustTab' });
    expect(within(purchase).getByLabelText('purchaseAmountLabel')).toHaveAttribute('type', 'number');
    expect(within(adjustment).getByLabelText('pointsLabel')).toHaveAttribute('step', '1');
    expect(within(adjustment).getByLabelText('reasonLabel')).toBeInTheDocument();
    await waitFor(() => expect(within(purchase).getByRole('button', { name: 'recordPurchase' })).toBeEnabled());
    expect(purchase.querySelector<HTMLInputElement>('[name="idempotencyKey"]')?.value).toMatch(/^[0-9a-f-]{36}$/i);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(m.purchase).not.toHaveBeenCalled();
    expect(m.adjust).not.toHaveBeenCalled();
  });

  it('shows only the actions individually authorized by the server', () => {
    const { rerender } = render(<AccountOperations accountId="a" canPurchase canAdjust={false} />);
    expect(screen.getByRole('form', { name: 'purchaseTab' })).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: 'adjustTab' })).not.toBeInTheDocument();
    rerender(<AccountOperations accountId="a" canPurchase={false} canAdjust />);
    expect(screen.queryByRole('form', { name: 'purchaseTab' })).not.toBeInTheDocument();
    expect(screen.getByRole('form', { name: 'adjustTab' })).toBeInTheDocument();
    rerender(<AccountOperations accountId="a" canPurchase={false} canAdjust={false} />);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });
});
