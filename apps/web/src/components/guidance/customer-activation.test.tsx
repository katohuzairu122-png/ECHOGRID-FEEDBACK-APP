// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';

const m = vi.hoisted(() => ({ resolve: vi.fn(), join: vi.fn(), list: vi.fn() }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(''), usePathname: () => '/loyalty/dashboard/loyalties', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock('@/lib/actions/guidance-customer', () => ({ resolveGuidedQrAction: m.resolve, listParticipatingBusinessesAction: m.list }));
vi.mock('@/lib/actions/loyalty-customer', () => ({ enrollFromQrAction: m.join }));
vi.mock('@/app/loyalty/dashboard/scan-business-card', () => ({
  ScanBusinessCard: ({ onTarget }: { onTarget: (target: string) => void }) => <button onClick={() => onTarget('/loyalty/abcdefgh.ijklmnop.qrstuvwx')}>Scan test code</button>,
}));
vi.mock('@/app/loyalty/dashboard/qr/customer-qr-display', () => ({
  CustomerQrDisplay: () => <div>Confirmed customer card</div>,
}));
import { CustomerActivation } from './customer-activation';
vi.mock('@/lib/actions/guidance-progress', () => ({ loadGuidanceProgressAction: vi.fn(async () => null), saveGuidanceProgressAction: vi.fn(async () => null) }));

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
    await user.click(screen.getByRole('button', { name: 'Continue getting started' }));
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
  it('searches participating businesses in the same window without creating a membership', async () => {
    const user = userEvent.setup();
    m.list.mockResolvedValueOnce({ status: 'ok', names: ['Synthetic Bakery', 'Synthetic Barber', 'Other Shop'] });
    render(<CustomerActivation scope="search" />);
    const modal = await screen.findByRole('dialog');
    expect(within(modal).getByText(/One account\. Every loyalty\./)).toBeInTheDocument();
    await user.click(within(modal).getByRole('button', { name: 'Search businesses' }));
    await user.type(within(modal).getByLabelText('Business name'), 'synthetic ba');
    await user.click(await within(modal).findByRole('button', { name: 'Synthetic Bakery' }));
    expect(within(modal).getByText(/To join Synthetic Bakery, scan its QR code/)).toBeInTheDocument();
    expect(m.join).not.toHaveBeenCalled();
    expect(m.resolve).not.toHaveBeenCalled();
    await user.clear(within(modal).getByLabelText('Business name'));
    await user.type(within(modal).getByLabelText('Business name'), 'nothing like it');
    expect(within(modal).getByText('No participating business matches that name.')).toBeInTheDocument();
  });
  it('lets the customer browse first and remembers it', async () => {
    const user = userEvent.setup();
    render(<CustomerActivation scope="browse" />);
    const modal = await screen.findByRole('dialog');
    await user.click(within(modal).getByRole('button', { name: 'Browse first' }));
    expect(JSON.parse(localStorage.getItem('tentaship:guidance:v2:browse')!).activation.paused).toBe(true);
  });
  it('opens from a business join link with that business found, even for a returning customer, and joins only after consent', async () => {
    m.resolve.mockResolvedValue({ ...base, status: 'join', disclosure: null });
    localStorage.setItem('tentaship:guidance:v2:link', JSON.stringify({ version: 1, activation: { paused: true, lastStep: 0, complete: false }, tutorials: {}, suggestions: true, offered: [] }));
    render(<CustomerActivation scope="link" automatic={false} joinToken={token} />);
    const modal = await screen.findByRole('dialog');
    expect(await within(modal).findByRole('checkbox')).not.toBeChecked();
    expect(m.resolve).toHaveBeenCalledTimes(1);
    expect(m.resolve).toHaveBeenCalledWith(token);
    expect(m.join).not.toHaveBeenCalled();
  });
});
