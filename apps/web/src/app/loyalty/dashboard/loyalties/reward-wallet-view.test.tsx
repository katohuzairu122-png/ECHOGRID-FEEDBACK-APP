import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import type {
  CustomerRewardWalletDto, RewardWalletBusiness, RewardWalletOffer, RewardWalletRecord,
} from '@echo-grid-feedback/shared-types';
import { RewardWalletView, walletHref, walletMatches, walletTab } from './reward-wallet-view';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/public-media', () => ({ publicMediaUrl: () => null }));
vi.mock('@/components/loyalty-card/card-qr-action', () => ({ CardQrAction: () => <button>Existing customer QR</button> }));

const places = { scope: 'restricted' as const, branches: [{ name: 'Central Branch', address: ['10 North Street'] }] };
const offer = (name: string, state: RewardWalletOffer['state'], pointsCost: number): RewardWalletOffer => ({
  id: name, name, state, pointsCost, description: null, startsAt: null, expiresAt: null, places,
});
const record = (name: string, state: RewardWalletRecord['state'], canVisit = false): RewardWalletRecord => ({
  source: 'programme', state, name, description: null, programmeType: 'LP-01',
  earnedAt: '2026-11-01T00:00:00Z', issuedAt: null, redeemedAt: null, expiresAt: null,
  pointsUsed: null, places, canVisit,
});
const business = (name: string, points: number, over: Partial<RewardWalletBusiness> = {}): RewardWalletBusiness => ({
  name, businessId: name, logoAssetId: null, points, businessAvailable: true, canRedeem: true,
  programme: null, previousProgrammes: [], tiers: null, offers: [], records: [], moreHistory: false,
  ...over,
});
const wallet: CustomerRewardWalletDto = {
  hasMore: false,
  businesses: [
    business('First Cafe', 40, {
      offers: [offer('Tea', 'ready', 40), offer('Toast', 'affordable', 20), offer('Lunch', 'locked', 80)],
      records: [record('Earned cake', 'available', true), record('Old cake', 'redeemed'), record('Reversed drink', 'reversed')],
      previousProgrammes: [{ id: 'old', type: 'LP-01', name: 'Earlier card' }],
    }),
    business('Second Shop', 120, { records: [record('Expired tea', 'expired')], canRedeem: false }),
  ],
};

describe('customer Cards reward wallet', () => {
  it('keeps each business balance, identifies progress and shares one balance across offers', () => {
    renderWithIntl(<RewardWalletView wallet={wallet} tab="all" offset={0} />);
    expect(screen.getByText('Balance: 40 points')).toBeInTheDocument();
    expect(screen.getByText('Balance: 120 points')).toBeInTheDocument();
    expect(screen.queryByText('Balance: 160 points')).not.toBeInTheDocument();
    expect(screen.getByText('40 / 40 · 0 to go')).toBeInTheDocument();
    expect(screen.getByText('40 / 80 · 40 to go')).toBeInTheDocument();
    expect(screen.getByText(/same balance at this business/)).toBeInTheDocument();
    expect(screen.getByText('Next points target: Lunch')).toBeInTheDocument();
    expect(screen.getByText('Earlier card')).toBeInTheDocument();
  });

  it('only shows eligible offers and coupons in the Ready filter, with branch address and no redemption form', () => {
    renderWithIntl(<RewardWalletView wallet={wallet} tab="ready" offset={0} />);
    expect(screen.getByRole('link', { name: 'Ready to redeem' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { name: 'Tea' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Toast' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Lunch' })).not.toBeInTheDocument();
    expect(screen.queryByText('Second Shop')).not.toBeInTheDocument();
    const tea = screen.getByRole('heading', { name: 'Tea' }).closest('li')!;
    expect(within(tea).getByText('Central Branch')).toBeInTheDocument();
    expect(within(tea).getByText('10 North Street')).toBeInTheDocument();
    expect(within(tea).getByRole('link', { name: 'Open this reward', hidden: true })).toHaveAttribute('href', '/loyalty/dashboard/First%20Cafe#loyalty-reward-Tea');
    expect(screen.getByText('Earned cake')).toBeInTheDocument();
    expect(document.querySelector('form input[name=rewardId]')).toBeNull();
  });

  it('shows only actual recorded redemptions, expiries, and reversals in history', () => {
    renderWithIntl(<RewardWalletView wallet={wallet} tab="history" offset={0} />);
    expect(screen.getByText('Old cake')).toBeInTheDocument();
    expect(screen.getByText('Expired tea')).toBeInTheDocument();
    expect(screen.getByText('Reversed drink')).toBeInTheDocument();
    expect(screen.queryByText('Earned cake')).not.toBeInTheDocument();
    expect(screen.queryByText('View redemption options')).not.toBeInTheDocument();
  });

  it('preserves the scanner, identity QR and settlements, and has a meaningful zero-membership state', () => {
    renderWithIntl(<RewardWalletView wallet={{ businesses: [], hasMore: false }} tab="all" offset={0} />);
    expect(screen.getByText(/haven’t joined a loyalty program yet/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /scan a business qr code/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show my customer QR' })).toHaveAttribute('href', '/loyalty/dashboard/qr');
    expect(screen.getByRole('link', { name: 'Orphan settlements' })).toHaveAttribute('href', '/loyalty/dashboard/settlements');
  });

  it('normalizes route filters and handles bounded pagination without returning a ready match for affordability alone', () => {
    expect(walletTab(['ready'])).toBe('all');
    expect(walletHref('coupons', 12)).toBe('/loyalty/dashboard/loyalties?filter=coupons&offset=12');
    expect(walletMatches(business('A', 10, { offers: [offer('Tea', 'affordable', 10)] }), 'ready')).toBe(false);
  });
});
