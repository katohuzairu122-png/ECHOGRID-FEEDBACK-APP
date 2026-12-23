import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';

vi.mock('@/lib/actions/unified-qr', () => ({ staffUnifiedQrAction: vi.fn(), productOffersAction: vi.fn(async () => ({ status: 'off' })), counterTicketsAction: vi.fn(async () => ({ status: 'off' })) }));
vi.mock('@/lib/qr-decode', () => ({ readPixels: vi.fn(), decodeImageData: vi.fn() }));
import type { staffUnifiedQrAction, StaffQrState } from '@/lib/actions/unified-qr';
import { StaffQrMenu } from './staff-qr-menu';
import { PurchaseFlow, amountDecimals, isValidAmount } from './purchase-flow';

const card = (currency: string) => ({
  displayName: 'Amina', points: 40, tier: null, visitCount: 3, lastVisitAt: null, currency, businessName: 'Harbor Coffee',
  rewards: [{ id: 'r1', name: 'Free cake', pointsCost: 100, enoughPoints: false, pointsNeeded: 60 }],
});
const memberState = (currency: string): StaffQrState => ({
  businessId: 'business', branchId: 'branch-7', token: 'signed.customer.qr', purchaseRequestKey: 'key-123456',
  result: { customerId: 'c', loyaltyAccountId: 'a', membershipStatus: 'active', actions: ['VIEW_ALLOWED_MEMBERSHIP_STATE', 'VALIDATE_PURCHASE', 'GRANT_LOYALTY_PROGRESS', 'REDEEM_REWARD'], card: card(currency) },
});
const phoneState = (currency: string): StaffQrState => ({
  businessId: 'business', branchId: 'branch-7', purchaseRequestKey: 'key-123456',
  lookup: { lookupToken: 'lookup.token', displayName: 'Amina', phoneMasked: '+•••••••4567', phoneVerified: true, membershipStatus: 'active', actions: ['VIEW_ALLOWED_MEMBERSHIP_STATE', 'VALIDATE_PURCHASE', 'GRANT_LOYALTY_PROGRESS'], card: card(currency) },
});
const counter = (state: StaffQrState) => {
  const serveAction = vi.fn<typeof staffUnifiedQrAction>().mockResolvedValue(state);
  render(<StaffQrMenu presentation="cashier" branchCountryCode="KW" contexts={[{ branchId: 'branch-7', branchName: 'Harbor' }]} serveAction={serveAction} />);
  return serveAction;
};
const identify = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText(/Find customer/i, { selector: 'input' }), 'signed.customer.qr{Enter}');
  await screen.findByTestId('customer-card');
};

describe('amount precision follows the business currency (CX-02G)', () => {
  it.each([['KWD', 3], ['USD', 2], ['UGX', 0]] as const)('%s allows %i decimals', (currency, decimals) => {
    expect(amountDecimals(currency)).toBe(decimals);
    const ok = decimals === 0 ? '1500' : `12.${'5'.repeat(decimals)}`;
    const tooPrecise = decimals === 0 ? '1500.5' : `12.${'5'.repeat(decimals + 1)}`;
    expect(isValidAmount(ok, decimals)).toBe(true);
    expect(isValidAmount(tooPrecise, decimals)).toBe(false);
  });
  it.each(['', '0', '0.00', '-5', 'abc', '1e3', '1,5', '12.', '.5', '99999999'])('rejects %j', (value) => {
    expect(isValidAmount(value, 3)).toBe(false);
  });
});

describe('CASHIER-CX-02 cashier card flow', () => {
  it('QR: shows the card with ADD and REDEEM and no amount field until ADD; collapses scanner and phone; Back restores them', async () => {
    counter(memberState('KWD'));
    const user = userEvent.setup();
    expect(screen.getByTestId('cashier-viewfinder')).toBeInTheDocument();
    await identify(user);
    expect(screen.getByText('Harbor Coffee')).toBeVisible();
    expect(screen.getByTestId('card-next-reward')).toHaveTextContent('60 more points to reach Free cake');
    expect(screen.getByRole('button', { name: 'Add' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Redeem' })).toBeEnabled();
    expect(screen.queryByLabelText(/Purchase amount/)).toBeNull();
    expect(screen.queryByTestId('cashier-viewfinder')).toBeNull();
    expect(screen.queryByLabelText(/Find customer/i)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByLabelText(/Purchase amount/)).toBeVisible();
    await user.click(screen.getByTestId('back-to-identify'));
    expect(screen.queryByTestId('customer-card')).toBeNull();
    expect(screen.getByTestId('cashier-viewfinder')).toBeInTheDocument();
    expect(screen.getByLabelText(/Find customer/i, { selector: 'input' })).toHaveValue('');
  });

  it('phone: the same card first, amount only after ADD, and redemption never offered by phone', async () => {
    counter(phoneState('USD'));
    const user = userEvent.setup();
    await identify(user);
    expect(screen.getByText('+•••••••4567', { exact: false })).toBeVisible();
    expect(screen.queryByLabelText(/Purchase amount/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Redeem' }));
    expect(screen.getByText(/needs the customer’s QR code/)).toBeVisible();
    expect(screen.queryByLabelText(/Customer’s reward code/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(screen.getByLabelText(/Purchase amount/)).toBeVisible();
  });

  it('a registered customer who has not joined this business sees only the enrolment notice', async () => {
    counter({ businessId: 'business', branchId: 'branch-7', lookup: { lookupToken: null, displayName: '', phoneMasked: '+•••••••4567', phoneVerified: true, membershipStatus: 'none', actions: [] } });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Find customer/i, { selector: 'input' }), '+96598765432{Enter}');
    expect(await screen.findByTestId('not-a-member')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(screen.queryByLabelText(/Purchase amount/)).toBeNull();
  });

  it('after completion the cashier gets Serve next customer, which clears the previous customer', async () => {
    counter({ ...memberState('KWD'), success: true, purchaseCompleted: true, completed: 'rewarded' });
    const user = userEvent.setup();
    await identify(user);
    await user.click(await screen.findByTestId('serve-next'));
    expect(screen.queryByTestId('customer-card')).toBeNull();
    expect(screen.getByLabelText(/Find customer/i, { selector: 'input' })).toBeVisible();
  });
});

describe('PurchaseFlow review and confirmation (CX-02C/E)', () => {
  const base = { cashierPresentation: true, customerName: 'Amina', hidden: <input type="hidden" name="token" value="t" />, previewOperation: 'preview', confirmOperation: 'purchase' };
  const preview = { currency: 'KWD', pointsBefore: 40, pointsAfter: 163, pointsEarned: 123, stampsBefore: 2, stampsAfter: 3, stampThreshold: 8, newRewards: 1 };

  it('refuses an amount the currency cannot hold before asking the server', async () => {
    const action = vi.fn();
    render(<PurchaseFlow {...base} state={{ purchaseRequestKey: 'k' }} action={action} pending={false} currency="UGX" />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Purchase amount/), '1500.5');
    await user.click(screen.getByRole('button', { name: 'Review purchase' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('UGX');
    expect(action).not.toHaveBeenCalled();
  });

  it('shows the server preview with Confirm and Cancel; only Confirm carries the idempotency key and the previewed amount', async () => {
    const action = vi.fn();
    const state: StaffQrState = { purchaseRequestKey: 'key-123456', preview, previewAmount: '12.345' };
    const { rerender } = render(<PurchaseFlow {...base} state={{ purchaseRequestKey: 'key-123456' }} action={action} pending={false} currency="KWD" />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Purchase amount/), '12.345');
    expect(screen.queryByTestId('purchase-confirmation')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Review purchase' }));
    expect(action).toHaveBeenCalledTimes(1);
    expect(Object.fromEntries(action.mock.calls[0]![0])).toMatchObject({ operation: 'preview', purchaseAmount: '12.345' });
    rerender(<PurchaseFlow {...base} state={state} action={action} pending={false} currency="KWD" />);
    const box = await screen.findByTestId('purchase-confirmation');
    expect(box).toHaveTextContent('123');
    expect(box).toHaveTextContent('163');
    expect(box).toHaveTextContent('2 → 3 of 8');
    expect(box).toHaveTextContent('1 new reward earned');
    expect((box.querySelector('input[name="idempotencyKey"]') as HTMLInputElement).value).toBe('key-123456');
    expect((box.querySelector('input[name="operation"]') as HTMLInputElement).value).toBe('purchase');
    expect((box.querySelector('input[name="purchaseAmount"]') as HTMLInputElement).value).toBe('12.345');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('purchase-confirmation')).toBeNull();
  });

  it('editing the amount after a preview withdraws the confirmation', async () => {
    const action = vi.fn();
    const state: StaffQrState = { purchaseRequestKey: 'key-123456', preview, previewAmount: '5.5' };
    const { rerender } = render(<PurchaseFlow {...base} state={{ purchaseRequestKey: 'key-123456' }} action={action} pending={false} currency="KWD" />);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Purchase amount/), '5.5');
    await user.click(screen.getByRole('button', { name: 'Review purchase' }));
    rerender(<PurchaseFlow {...base} state={state} action={action} pending={false} currency="KWD" />);
    expect(await screen.findByTestId('purchase-confirmation')).toBeVisible();
    await user.type(screen.getByLabelText(/Purchase amount/), '9');
    expect(screen.queryByTestId('purchase-confirmation')).toBeNull();
  });

  it('does not allow a second confirmation once the purchase completed', async () => {
    const action = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<PurchaseFlow {...base} state={{ purchaseRequestKey: 'k' }} action={action} pending={false} currency="KWD" />);
    await user.type(screen.getByLabelText(/Purchase amount/), '5.5');
    await user.click(screen.getByRole('button', { name: 'Review purchase' }));
    rerender(<PurchaseFlow {...base} state={{ purchaseRequestKey: 'k', preview, previewAmount: '5.5', purchaseCompleted: true }} action={action} pending={false} currency="KWD" />);
    expect(screen.getByRole('button', { name: 'Confirm verified purchase' })).toBeDisabled();
  });
});
