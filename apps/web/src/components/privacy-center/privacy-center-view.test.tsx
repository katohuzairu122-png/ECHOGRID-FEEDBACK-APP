import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import type { HistoryEntry, PrivacyCenterData } from '@/lib/privacy-center';

const h = vi.hoisted(() => ({ marketing: vi.fn(), disc: vi.fn(), loyalty: vi.fn(), biz: vi.fn(), file: vi.fn(), cancel: vi.fn() }));
vi.mock('@/lib/actions/privacy-center', () => ({
  setPlatformMarketingAction: h.marketing, withdrawDiscoverabilityAction: h.disc, withdrawLoyaltyAction: h.loyalty,
  withdrawBusinessMarketingAction: h.biz, fileRequestAction: h.file, cancelRequestAction: h.cancel,
}));
import { PrivacyCenterUnavailable, PrivacyCenterView } from './privacy-center-view';

const ID = '11111111-1111-4111-8111-111111111111';
const entry = (over: Partial<HistoryEntry> = {}): HistoryEntry => ({ id: ID, category: 'required', purpose: 'terms_acceptance', channel: null, businessName: null, status: 'active', documentTitle: 'T', versionNo: 2, versionLabel: 'v2', decidedAt: '2027-01-02T00:00:00.000Z', endedAt: null, action: 'none', ...over });
const base = (over: Partial<PrivacyCenterData> = {}): PrivacyCenterData => ({
  required: { terms: entry(), privacy: null }, optional: { platformMarketing: { state: 'none', since: null } },
  communication: { businessMarketingAvailable: false, businessMarketing: [] }, community: { membershipActive: false, discoverable: null },
  loyalty: [], requests: [], history: [entry()], ...over,
});
beforeEach(() => { vi.clearAllMocks(); for (const m of Object.values(h)) m.mockResolvedValue({}); });

describe('PrivacyCenterView', () => {
  it('separates required acknowledgments (no controls) from optional choices', () => {
    renderWithIntl(<PrivacyCenterView data={base()} translated={false} />);
    const required = screen.getByRole('heading', { name: 'Required acknowledgments' }).closest('div')!.parentElement!;
    expect(within(required).queryByRole('button')).toBeNull();
    expect(within(required).queryByRole('checkbox')).toBeNull();
    expect(within(required).getByText(/Version 2, recorded 2027-01-02/)).toBeInTheDocument();
    expect(within(required).getByText('No record yet.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Optional choices' })).toBeInTheDocument();
  });

  it('sends the displayed state as a precondition and the opposite as the request', () => {
    const { container, unmount } = renderWithIntl(<PrivacyCenterView data={base()} translated={false} />);
    expect(container.querySelector('input[name="expected"][value="none"]')).not.toBeNull();
    expect(container.querySelector('input[name="desired"]')).toHaveValue('granted');
    expect(screen.getByTestId('platform-marketing-state')).toHaveTextContent('No choice recorded.');
    unmount();
    const granted = renderWithIntl(<PrivacyCenterView data={base({ optional: { platformMarketing: { state: 'granted', since: '2027-02-03T00:00:00.000Z' } } })} translated={false} />);
    expect(granted.container.querySelector('input[name="expected"][value="granted"]')).not.toBeNull();
    expect(granted.container.querySelector('input[name="desired"]')).toHaveValue('withdrawn');
    expect(screen.getByRole('button', { name: 'Withdraw' })).toBeInTheDocument();
    expect(screen.getByTestId('platform-marketing-state')).toHaveTextContent('You agreed on 2027-02-03.');
  });

  it('says plainly that business marketing is unavailable instead of showing controls', () => {
    renderWithIntl(<PrivacyCenterView data={base()} translated={false} />);
    expect(screen.getByText(/not available yet/i)).toBeInTheDocument();
  });

  it('offers withdrawal (not agreement) for business marketing and only for an active choice', () => {
    renderWithIntl(<PrivacyCenterView data={base({ communication: { businessMarketingAvailable: true, businessMarketing: [
      { businessId: ID, name: 'Cafe', channel: 'email', state: 'granted', since: '2027-01-01T00:00:00Z' }, { businessId: ID, name: 'Cafe', channel: 'sms', state: 'withdrawn', since: '2027-01-01T00:00:00Z' }] } })} translated={false} />);
    expect(screen.getAllByRole('button', { name: 'Withdraw' })).toHaveLength(1); // only the active channel; platform marketing has no choice yet (Agree)
    expect(screen.getByText(/Cafe · SMS · Withdrawn/)).toBeInTheDocument();
  });

  it('asks for confirmation before a loyalty withdrawal and says it ends the membership', async () => {
    const user = userEvent.setup();
    renderWithIntl(<PrivacyCenterView data={base({ loyalty: [{ id: ID, businessName: 'Cafe', since: '2027-01-01T00:00:00Z' }] })} translated={false} />);
    expect(screen.getByText(/ends your loyalty membership/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Withdraw and leave' }));
    expect(h.loyalty).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Confirm: leave Cafe' })).toBeInTheDocument();
  });

  it('shows the hide control only while the profile is discoverable, and never a "make visible" control', () => {
    const { unmount } = renderWithIntl(<PrivacyCenterView data={base({ community: { membershipActive: true, discoverable: true } })} translated={false} />);
    expect(screen.getByRole('button', { name: 'Hide my profile' })).toBeInTheDocument();
    unmount();
    renderWithIntl(<PrivacyCenterView data={base({ community: { membershipActive: true, discoverable: false } })} translated={false} />);
    expect(screen.queryByRole('button', { name: 'Hide my profile' })).toBeNull();
    expect(screen.getByTestId('discoverability-state')).toHaveTextContent('hidden');
  });

  it('is honest about cookies: essential only, no fake toggles', () => {
    renderWithIntl(<PrivacyCenterView data={base()} translated={false} />);
    const tracking = screen.getByRole('heading', { name: 'Cookies and tracking' }).closest('div')!.parentElement!;
    expect(within(tracking).getByText(/only essential cookies/i)).toBeInTheDocument();
    expect(within(tracking).queryByRole('checkbox')).toBeNull();
    expect(within(tracking).queryByRole('switch')).toBeNull();
  });

  it('lists request pathways, shows request status as recorded, and cancels only a received request', () => {
    renderWithIntl(<PrivacyCenterView data={base({ requests: [
      { ref: 'PRV-AAAAAAAAAAAA', kind: 'access', state: 'received', createdAt: '2027-01-01T00:00:00Z', closedAt: null },
      { ref: 'PRV-BBBBBBBBBBBB', kind: 'portability', state: 'in_progress', createdAt: '2027-01-01T00:00:00Z', closedAt: null }] })} translated={false} />);
    for (const label of ['Access to my information', 'Correct my information', 'Export my information', 'Object to processing', 'Restrict processing']) {
      expect(screen.getByRole('option', { name: label })).toBeInTheDocument();
    }
    expect(screen.getAllByRole('button', { name: 'Cancel request' })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Delete my account' })).toHaveAttribute('href', '/loyalty/dashboard/profile/manage');
    expect(screen.queryByText('Completed')).toBeNull();
  });

  it('shows history without internal metadata', () => {
    renderWithIntl(<PrivacyCenterView data={base({ history: [entry({ purpose: 'marketing', channel: 'sms', businessName: 'Cafe', status: 'withdrawn', endedAt: '2027-03-04T00:00:00Z', versionNo: null, versionLabel: 'v1' })] })} translated={false} />);
    const row = screen.getByText(/Business marketing \(sms\) · Cafe/).closest('tr')!;
    expect(within(row).getByText('Withdrawn')).toBeInTheDocument();
    expect(row).toHaveTextContent('ended 2027-03-04');
  });

  it('shows the translation notice only for a non-English page', () => {
    const { unmount } = renderWithIntl(<PrivacyCenterView data={base()} translated={false} />);
    expect(screen.queryByRole('note')).toBeNull();
    unmount();
    renderWithIntl(<PrivacyCenterView data={base()} translated />);
    expect(screen.getByRole('note')).toHaveTextContent(/English text governs/);
  });

  it('says it is unavailable and offers nothing to change', () => {
    renderWithIntl(<PrivacyCenterUnavailable />);
    expect(screen.getByRole('status')).toHaveTextContent(/Nothing was changed/);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
