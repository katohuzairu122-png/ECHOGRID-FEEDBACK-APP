// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';

const m = vi.hoisted(() => ({ resolve: vi.fn(), join: vi.fn() }));
vi.mock('@/lib/actions/guidance-customer', () => ({ resolveGuidedQrAction: m.resolve }));
vi.mock('@/lib/actions/loyalty-customer', () => ({ enrollFromQrAction: m.join }));
vi.mock('@/app/loyalty/dashboard/scan-business-card', () => ({
  ScanBusinessCard: ({ onTarget }: { onTarget: (target: string) => void }) => <button onClick={() => onTarget('/loyalty/abcdefgh.ijklmnop.qrstuvwx')}>Scan test code</button>,
}));
vi.mock('@/app/loyalty/dashboard/qr/customer-qr-display', () => ({
  CustomerQrDisplay: () => <div>Confirmed customer card</div>,
}));
import { CustomerActivation } from './customer-activation';

const token = 'abcdefgh.ijklmnop.qrstuvwx';
const base = { token, businessName: 'Synthetic business', branchName: 'Synthetic branch' };
beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
});

describe('customer activation single modal', () => {
  it('requires explicit consent, then fresh membership and card verification in the same dialog', async () => {
    const user = userEvent.setup();
    m.resolve.mockResolvedValueOnce({ ...base, status: 'join', disclosure: null })
      .mockResolvedValueOnce({ ...base, status: 'member', points: 10, rewards: [], card: { token: 'card', expiresAt: '2026-12-22T00:00:00Z' } });
    m.join.mockResolvedValueOnce({ joined: true });
    render(<CustomerActivation scope="synthetic" />);
    const modal = await screen.findByRole('dialog');
    await user.click(within(modal).getByRole('button', { name: 'Scan test code' }));
    const consent = await within(modal).findByRole('checkbox');
    expect(consent).not.toBeChecked();
    const join = within(modal).getByRole('button', { name: /join loyalty/i });
    expect(join).toBeDisabled();
    await user.click(consent);
    await user.click(join);
    expect(await within(modal).findByText('Confirmed customer card')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBe(modal);
    expect(m.join).toHaveBeenCalledWith(token, true, undefined);
    expect(m.resolve).toHaveBeenCalledTimes(2);
  });
  it('never prompts an existing member automatically; manual join recognizes membership without another consent', async () => {
    const user = userEvent.setup();
    m.resolve.mockResolvedValueOnce({ ...base, status: 'member', points: 10, rewards: [], card: { token: 'card', expiresAt: '2026-12-22T00:00:00Z' } });
    render(<CustomerActivation scope="returning" automatic={false} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    await user.click(await screen.findByRole('button', { name: 'Scan test code' }));
    expect(await screen.findByText('Confirmed customer card')).toBeInTheDocument();
    expect(m.join).not.toHaveBeenCalled();
  });
  it('does not show completion when the verified card is unavailable', async () => {
    const user = userEvent.setup();
    m.resolve.mockResolvedValueOnce({ ...base, status: 'join', disclosure: null }).mockResolvedValueOnce({ status: 'unavailable' });
    m.join.mockResolvedValueOnce({ joined: true });
    render(<CustomerActivation scope="synthetic" />);
    await user.click(await screen.findByRole('button', { name: 'Scan test code' }));
    await user.click(await screen.findByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /join loyalty/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText('Confirmed customer card')).not.toBeInTheDocument();
  });
});
