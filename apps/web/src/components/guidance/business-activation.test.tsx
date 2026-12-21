// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { BranchDto, LoyaltyRewardDto } from '@echo-grid-feedback/shared-types';
import { renderWithIntl as render } from '@/test-utils';
import type { ProgrammesOverviewDto } from '@/lib/loyalty-programmes';

const m = vi.hoisted(() => ({ programme: vi.fn(), reward: vi.fn(), qr: vi.fn(), refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: m.refresh, push: vi.fn() }), useSearchParams: () => new URLSearchParams(''), usePathname: () => '/dashboard/loyalty' }));
vi.mock('@/lib/actions/loyalty-programmes', () => ({ programmeAction: m.programme }));
vi.mock('@/lib/actions/loyalty', () => ({ createRewardAction: m.reward }));
vi.mock('@/lib/actions/qr-codes', () => ({ getQrCodeAction: m.qr }));
vi.mock('@/components/loyalty-programmes/programme-form', () => ({
  ProgrammeForm: ({ type, rewards }: { type: string; rewards: { name: string }[] }) => <div data-testid="programme-form">{type}:{rewards.map((r) => r.name).join(',')}</div>,
}));
import { BusinessActivation, businessActivationStep } from './business-activation';
vi.mock('@/lib/actions/guidance-progress', () => ({ loadGuidanceProgressAction: vi.fn(async () => null), saveGuidanceProgressAction: vi.fn(async () => null) }));

const branch = { id: '11111111-1111-4111-8111-111111111111', name: 'Synthetic Branch', status: 'active' } as BranchDto;
const reward = (type: LoyaltyRewardDto['type'], status: LoyaltyRewardDto['status'] = 'active') => ({ id: `r-${type}`, name: `Synthetic ${type}`, type, status } as LoyaltyRewardDto);
const overview = (programmes: ProgrammesOverviewDto['programmes'] = []): ProgrammesOverviewDto => ({
  setupState: 'pending',
  registry: [{ type: 'LP-01', available: true }, { type: 'LP-02', available: true }, { type: 'LP-05', available: false, unavailableReason: 'IN_DEVELOPMENT' }],
  programmes,
});
const draft = (type: 'LP-01' | 'LP-02', status: 'draft' | 'validated' | 'active' = 'draft') => ({
  id: '22222222-2222-4222-8222-222222222222', type, status, currentVersion: 1, legacy: false, config: {}, activatedAt: null, deactivatedAt: null, createdAt: '2026-12-21T00:00:00Z',
});
const props = { scope: 's', businessId: 'b', currency: 'KWD' };

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  m.programme.mockResolvedValue({});
  m.reward.mockResolvedValue({});
});

describe('businessActivationStep', () => {
  it('derives the step from backend records, recognising work already done', () => {
    expect(businessActivationStep({ hasDraft: false, rewardsDone: false, qrReady: false })).toBe('programme');
    expect(businessActivationStep({ type: 'LP-02', hasDraft: false, rewardsDone: false, qrReady: false })).toBe('earning');
    expect(businessActivationStep({ type: 'LP-02', hasDraft: true, rewardsDone: false, qrReady: false })).toBe('rewards');
    expect(businessActivationStep({ type: 'LP-02', hasDraft: true, rewardsDone: true, qrReady: false })).toBe('enrollment');
    expect(businessActivationStep({ type: 'LP-02', hasDraft: true, rewardsDone: true, qrReady: true })).toBe('activation');
  });
});

describe('business activation guide', () => {
  it('opens for a new business at step 1 of 5 with only the available programme types and the business currency', async () => {
    const user = userEvent.setup();
    render(<BusinessActivation {...props} overview={overview()} rewards={[]} branches={[branch]} />);
    const dialog = await screen.findByTestId('ugs-activation-dialog');
    expect(within(dialog).getByText('Step 1 of 5')).toBeInTheDocument();
    expect(within(dialog).getByText(/KWD/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /LP-05|Visits/ })).toBeNull();
    const types = within(dialog).getAllByRole('button').filter((b) => b.className.includes('justify-start'));
    expect(types).toHaveLength(2);
    await user.click(types[1]!);
    expect(within(dialog).getByText('Step 2 of 5')).toBeInTheDocument();
    expect(within(dialog).getByTestId('programme-form')).toHaveTextContent('LP-02');
  });

  it('asks for the prize reward first when the chosen programme awards one', async () => {
    const user = userEvent.setup();
    render(<BusinessActivation {...props} overview={overview()} rewards={[reward('points')]} branches={[branch]} />);
    const dialog = await screen.findByTestId('ugs-activation-dialog');
    await user.click(within(dialog).getAllByRole('button').filter((b) => b.className.includes('justify-start'))[0]!);
    expect(within(dialog).getByText(/create that reward first/)).toBeInTheDocument();
    expect(within(dialog).queryByTestId('programme-form')).toBeNull();
    const type = within(dialog).getByLabelText('Reward type');
    expect(within(type).getAllByRole('option').map((o) => o.getAttribute('value'))).toEqual(['free_item']);
  });

  it('resumes a saved draft at the rewards step and lets an optional reward be skipped', async () => {
    const user = userEvent.setup();
    render(<BusinessActivation {...props} overview={overview([draft('LP-02')])} rewards={[]} branches={[branch]} />);
    const dialog = await screen.findByTestId('ugs-activation-dialog');
    expect(within(dialog).getByText('Step 3 of 5')).toBeInTheDocument();
    expect(within(dialog).getByText(/Rewards are optional for this programme/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Continue without a reward' }));
    expect(within(dialog).getByText('Step 4 of 5')).toBeInTheDocument();
  });

  it('shows the join code, then requires explicit confirmation before the existing activation action', async () => {
    const user = userEvent.setup();
    m.qr.mockResolvedValueOnce({ status: 'active', token: 'synthetic.qr.token' });
    m.programme.mockResolvedValueOnce({ saved: 'activated', programmeId: 'p' });
    render(<BusinessActivation {...props} overview={overview([draft('LP-01', 'validated')])} rewards={[reward('free_item')]} branches={[branch]} />);
    const dialog = await screen.findByTestId('ugs-activation-dialog');
    expect(within(dialog).getByText('Step 4 of 5')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Show join code' }));
    expect(await within(dialog).findByText('Step 5 of 5')).toBeInTheDocument();
    expect(m.qr).toHaveBeenCalledWith(branch.id);
    const confirm = within(dialog).getByRole('checkbox');
    expect(confirm).not.toBeChecked();
    await user.click(confirm);
    await user.click(within(dialog).getByRole('button', { name: /activate/i }));
    await waitFor(() => expect(m.programme).toHaveBeenCalledTimes(1));
    const data = m.programme.mock.calls[0]![1] as FormData;
    expect(data.get('intent')).toBe('activate-guided');
    expect(data.get('confirm')).toBe('yes');
    expect(data.get('branchId')).toBe(branch.id);
    expect(await within(dialog).findByTestId('ugs-business-complete')).toHaveTextContent('Your loyalty programme is ready.');
    expect(within(dialog).getByRole('link', { name: 'Serve your first customer' })).toHaveAttribute('href', '/dashboard/loyalty/scan');
    expect(within(dialog).getByRole('link', { name: 'Open loyalty workspace' })).toHaveAttribute('href', '/dashboard/loyalty');
  });

  it('reports an unavailable join code and never advances', async () => {
    const user = userEvent.setup();
    m.qr.mockResolvedValueOnce({ status: 'inactive', token: null });
    render(<BusinessActivation {...props} overview={overview([draft('LP-01')])} rewards={[reward('free_item')]} branches={[branch]} />);
    const dialog = await screen.findByTestId('ugs-activation-dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Show join code' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/isn't available/);
    expect(within(dialog).getByText('Step 4 of 5')).toBeInTheDocument();
  });

  it('sends a business with no branch to add one', async () => {
    render(<BusinessActivation {...props} overview={overview([draft('LP-01')])} rewards={[reward('free_item')]} branches={[]} />);
    const dialog = await screen.findByTestId('ugs-activation-dialog');
    expect(within(dialog).getByRole('link', { name: 'Add a branch' })).toHaveAttribute('href', '/dashboard/branches');
  });

  it('shows nothing for an operational business with an active programme', async () => {
    render(<BusinessActivation {...props} overview={overview([draft('LP-02', 'active')])} rewards={[]} branches={[branch]} />);
    await act(async () => {});
    expect(screen.queryByTestId('ugs-activation-dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue getting started' })).toBeNull();
  });

  it('disables server steps while offline and says nothing is confirmed', async () => {
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    render(<BusinessActivation {...props} overview={overview([draft('LP-01')])} rewards={[reward('free_item')]} branches={[branch]} />);
    const dialog = await screen.findByTestId('ugs-activation-dialog');
    expect(within(dialog).getByText(/You're offline/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Show join code' })).toBeDisabled();
    online.mockRestore();
  });
});
