import { describe, expect, it, vi } from 'vitest';
import { renderWithIntl as render, screen, waitFor, within } from '@/test-utils';
import userEvent from '@testing-library/user-event';
import { SUPPORTED_LOCALES, type LoyaltyTransactionDto } from '@echo-grid-feedback/shared-types';
import { render as renderRaw } from '@testing-library/react';
import { NextIntlClientProvider, createTranslator } from 'next-intl';
import { loadMessages } from '@/i18n/load-messages';
import type enLoyalty from '../../../../../messages/en/loyalty.json';
import type enCashier from '../../../../../messages/en/cashier.json';

type RedemptionMessages = { loyalty: typeof enLoyalty; cashier: typeof enCashier };

vi.mock('@/lib/actions/loyalty', () => ({
  lookupRedemptionAction: vi.fn(),
  confirmRedemptionAction: vi.fn(),
}));
vi.mock('@/components/qr-camera-scanner', () => ({
  QrCameraScanner: ({ onDetect, disabled }: { onDetect: (code: string) => void; disabled?: boolean }) => (
    <div>
      <button type="button" disabled={disabled} onClick={() => onDetect('abcd2345')}>Fixture reward scan</button>
      <button type="button" disabled={disabled} onClick={() => onDetect('synthetic.customer.qr')}>Fixture unrelated QR</button>
    </div>
  ),
}));

import { RedeemLookupForm } from './redeem-lookup-form';

function transaction(id: string, code: string, redeemedAt: string | null = null): LoyaltyTransactionDto {
  return {
    id, loyaltyAccountId: 'fixture-account', type: 'redemption', points: -20, relatedRewardId: null,
    visitSessionId: null, feedbackId: null, purchaseAmount: null, purchaseEventId: null,
    redemptionCode: code, redemptionConfirmedAt: redeemedAt, notes: null, createdAt: '2026-12-06T00:00:00.000Z',
  };
}

describe('cashier redemption presentation', () => {
  it.each(SUPPORTED_LOCALES)('renders the released %s redemption controls with an invariant machine code', async (locale) => {
    const messages = await loadMessages(locale) as RedemptionMessages;
    const t = createTranslator({ locale, messages });
    renderRaw(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><RedeemLookupForm presentation="cashier" /></NextIntlClientProvider>);
    const code = screen.getByRole('textbox', { name: t('loyalty.staff.redeemForm.codeLabel') });
    expect(code).toHaveAttribute('dir', 'ltr');
    expect(code).toHaveAttribute('name', 'code');
    expect(screen.getByRole('heading', { name: t('cashier.redeem.entryTitle') })).toBeVisible();
    expect(screen.getByRole('button', { name: t('loyalty.staff.redeemForm.lookUp') })).toBeEnabled();
  });

  it('formats the reviewed points in Urdu while preserving the exact code and separate confirmation', async () => {
    const locale = 'ur';
    const messages = await loadMessages(locale) as RedemptionMessages;
    const t = createTranslator({ locale, messages });
    const lookup = vi.fn().mockResolvedValue({ transaction: { ...transaction('first', 'ABCD2345'), points: -12345 } });
    const confirm = vi.fn();
    const user = userEvent.setup();
    renderRaw(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><RedeemLookupForm presentation="cashier" lookupAction={lookup} confirmAction={confirm} /></NextIntlClientProvider>);
    await user.type(screen.getByRole('textbox', { name: t('loyalty.staff.redeemForm.codeLabel') }), 'ABCD2345{Enter}');
    expect(await screen.findByText(t('cashier.redeem.reviewPoints', { points: new Intl.NumberFormat(locale).format(12345) }))).toBeVisible();
    expect(lookup.mock.calls[0]?.[1].get('code')).toBe('ABCD2345');
    expect(screen.getByRole('button', { name: t('loyalty.staff.redeemForm.confirmHandoff') })).toBeVisible();
    expect(confirm).not.toHaveBeenCalled();
  });
  it('prefills a scan but only reviews and confirms on two explicit actions', async () => {
    const reward = transaction('first', 'ABCD2345');
    const lookup = vi.fn().mockResolvedValue({ transaction: reward });
    const confirm = vi.fn().mockResolvedValue(reward);
    const user = userEvent.setup();
    render(<RedeemLookupForm presentation="cashier" lookupAction={lookup} confirmAction={confirm} />);
    const code = screen.getByRole('textbox', { name: 'Redemption code' });

    await user.click(screen.getByRole('button', { name: 'Fixture reward scan' }));
    expect(code).toHaveValue('ABCD2345');
    expect(code).toHaveAttribute('dir', 'ltr');
    expect(code).toHaveFocus();
    expect(lookup).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();

    await user.keyboard('{Enter}');
    const handoff = await screen.findByRole('button', { name: 'Confirm handoff' });
    expect(lookup.mock.calls[0]?.[1].get('code')).toBe('ABCD2345');
    expect(screen.getByText('Points used for this reward: 20.')).toBeVisible();
    expect(confirm).not.toHaveBeenCalled();

    await user.click(handoff);
    expect(await screen.findByText('Confirmed')).toBeVisible();
    expect(confirm).toHaveBeenCalledExactlyOnceWith('ABCD2345');
    expect(screen.queryByRole('button', { name: 'Confirm handoff' })).not.toBeInTheDocument();
  });

  it('clears the prior reviewed result when the next QR scan is not a reward', async () => {
    const lookup = vi.fn().mockResolvedValue({ transaction: transaction('first', 'ABCD2345') });
    const confirm = vi.fn();
    const user = userEvent.setup();
    render(<RedeemLookupForm presentation="cashier" lookupAction={lookup} confirmAction={confirm} />);
    await user.click(screen.getByRole('button', { name: 'Fixture reward scan' }));
    await user.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByRole('button', { name: 'Confirm handoff' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Fixture unrelated QR' }));
    expect(screen.getByRole('alert')).toHaveTextContent('This is not a reward code.');
    expect(screen.getByRole('textbox', { name: 'Redemption code' })).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Confirm handoff' })).not.toBeInTheDocument();
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('does not carry a confirmed result to a different code or reconfirm a server-confirmed result', async () => {
    const first = transaction('first', 'ABCD2345');
    const second = transaction('second', 'LMNP2345');
    const lookup = vi.fn<(previous: unknown, data: FormData) => Promise<{ transaction: LoyaltyTransactionDto }>>()
      .mockResolvedValueOnce({ transaction: first })
      .mockResolvedValueOnce({ transaction: second })
      .mockResolvedValueOnce({ transaction: transaction('third', 'QWER2345', '2026-12-06T00:00:01.000Z') });
    const confirm = vi.fn().mockResolvedValue(first);
    const user = userEvent.setup();
    render(<RedeemLookupForm presentation="cashier" lookupAction={lookup} confirmAction={confirm} />);
    const code = screen.getByRole('textbox', { name: 'Redemption code' });

    await user.type(code, 'ABCD2345{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Confirm handoff' }));
    expect(await screen.findByText('Confirmed')).toBeVisible();
    const success = await screen.findByRole('dialog', { name: 'Redeemed successfully' });
    await user.click(within(success).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Redeemed successfully' })).not.toBeInTheDocument());

    await user.clear(code);
    expect(screen.queryByText('Confirmed')).not.toBeInTheDocument();
    await user.type(code, 'LMNP2345{Enter}');
    expect(await screen.findByRole('button', { name: 'Confirm handoff' })).toBeVisible();
    expect(confirm).toHaveBeenCalledTimes(1);

    await user.clear(code);
    await user.type(code, 'QWER2345{Enter}');
    expect(await screen.findByText('Confirmed')).toBeVisible();
    expect(lookup.mock.calls.map((args) => args[1].get('code'))).toEqual(['ABCD2345', 'LMNP2345', 'QWER2345']);
    expect(screen.queryByRole('button', { name: 'Confirm handoff' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Redeemed successfully' })).not.toBeInTheDocument();
    expect(confirm).toHaveBeenCalledExactlyOnceWith('ABCD2345');
  });

  it('REWARD-NOTIFY-01: shows "Redeemed successfully" only after the server confirmed, and never on failure', async () => {
    const reward = transaction('first', 'ABCD2345');
    const lookup = vi.fn().mockResolvedValue({ transaction: reward });
    const confirm = vi.fn().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(reward);
    const user = userEvent.setup();
    render(<RedeemLookupForm presentation="cashier" lookupAction={lookup} confirmAction={confirm} />);
    await user.click(screen.getByRole('button', { name: 'Fixture reward scan' }));
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Confirm handoff' }));
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('Redeemed successfully')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm handoff' }));
    expect(await screen.findByText('Redeemed successfully')).toBeVisible();
    expect(screen.getByText('Customer card updated.')).toBeVisible();
    expect(confirm).toHaveBeenCalledTimes(2);
  });
});
