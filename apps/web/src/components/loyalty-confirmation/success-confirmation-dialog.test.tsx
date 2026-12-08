import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';
import { SuccessConfirmationDialog } from './success-confirmation-dialog';

describe('SuccessConfirmationDialog (REWARD-NOTIFY-01)', () => {
  it('confirms a reward issuance with one short line and a single Done button', () => {
    render(<SuccessConfirmationDialog kind="rewarded" outcome={{}} />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Rewarded successfully')).toBeInTheDocument();
    expect(screen.getByText('Customer card updated.')).toBeInTheDocument();
    expect(within(screen.getByRole('dialog')).getAllByRole('button', { name: /./ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
  });

  it('confirms a redemption', () => {
    render(<SuccessConfirmationDialog kind="redeemed" outcome={{}} />);
    expect(screen.getByText('Redeemed successfully')).toBeInTheDocument();
    expect(screen.getByText('Customer card updated.')).toBeInTheDocument();
  });

  it('says the card will be updated soon, and never "updated", when the refresh is genuinely pending', () => {
    render(<SuccessConfirmationDialog kind="redeemed" cardPending outcome={{}} />);
    expect(screen.getByText('Customer card will be updated soon.')).toBeInTheDocument();
    expect(screen.queryByText('Customer card updated.')).toBeNull();
  });

  it('closes on Done for that result only, calls onDone, and reopens for the next server result', async () => {
    const onDone = vi.fn();
    const first = {};
    const { rerender } = render(<SuccessConfirmationDialog kind="rewarded" outcome={first} onDone={onDone} />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<SuccessConfirmationDialog kind="rewarded" outcome={first} onDone={onDone} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    rerender(<SuccessConfirmationDialog kind="redeemed" outcome={{}} onDone={onDone} />);
    expect(screen.getByText('Redeemed successfully')).toBeInTheDocument();
  });

  it('has no transaction summary, ids or amounts: concise by construction', () => {
    render(<SuccessConfirmationDialog kind="rewarded" outcome={{}} />);
    const text = screen.getByRole('dialog').textContent ?? '';
    expect(text.length).toBeLessThan(80);
  });
});
