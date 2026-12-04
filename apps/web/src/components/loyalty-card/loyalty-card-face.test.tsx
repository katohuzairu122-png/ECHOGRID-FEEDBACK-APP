import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { stampCardState, type CardFaceDesign } from '@echo-grid-feedback/shared-types';
import { renderWithIntl as render } from '@/test-utils';
import { LoyaltyCardFace } from './loyalty-card-face';

const design: CardFaceDesign = { programmeName: 'Morning Brew', backgroundColor: '#1f3d36', textColor: '#ffffff', accentColor: '#f5c542', stampIcon: 'coffee', progressStyle: 'stamps_grid', layout: 'classic', typography: 'sans', showRewardAvailability: true, showQr: true, termsText: 'Terms apply.' };
const labels = { count: '3 of 5 stamps', reward: 'Free coffee', state: 'Collecting', poweredBy: 'Powered by Tentaship' };

describe('stampCardState (derived from authoritative data only)', () => {
  it('maps counters to the four states', () => {
    expect(stampCardState({ stamps: 0, threshold: 5, completedCards: 0 }, false)).toBe('new');
    expect(stampCardState({ stamps: 2, threshold: 5, completedCards: 0 }, false)).toBe('in_progress');
    expect(stampCardState({ stamps: 5, threshold: 5, completedCards: 0 }, false)).toBe('reward_ready');
    expect(stampCardState({ stamps: 0, threshold: 5, completedCards: 1 }, true)).toBe('reward_ready');
    expect(stampCardState({ stamps: 0, threshold: 5, completedCards: 1 }, false)).toBe('redeemed');
  });
});

describe('LoyaltyCardFace (OD-37)', () => {
  it('renders the given progress and exposes it as a progressbar, with no editing controls', () => {
    render(<LoyaltyCardFace design={design} state="in_progress" stamps={3} threshold={5} labels={labels} />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    expect(screen.getByTestId('card-stamps').querySelectorAll('li[data-filled="true"]')).toHaveLength(3);
    expect(screen.getByTestId('card-stamps').querySelectorAll('li')).toHaveLength(5);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  it.each(['classic', 'banner', 'centered', 'split', 'compact'] as const)('supports the %s layout', (layout) => {
    render(<LoyaltyCardFace design={{ ...design, layout }} state="new" stamps={0} threshold={5} labels={labels} />);
    expect(screen.getByTestId('loyalty-card-face')).toHaveAttribute('data-layout', layout);
    expect(screen.getByTestId('card-name')).toHaveTextContent('Morning Brew');
  });
  it('shows the official mark and powered-by line, and a QR tile only when a credential is supplied', () => {
    const { rerender } = render(<LoyaltyCardFace design={design} state="new" stamps={0} threshold={5} labels={labels} />);
    expect(screen.getByText('Powered by Tentaship')).toBeInTheDocument();
    expect(screen.queryByTestId('card-qr')).toBeNull(); // never fabricated
    rerender(<LoyaltyCardFace design={design} state="new" stamps={0} threshold={5} labels={labels} qr={<span>CRED</span>} />);
    expect(screen.getByTestId('card-qr')).toHaveTextContent('CRED');
  });
  it('marks reward-ready and redeemed states', () => {
    const { rerender } = render(<LoyaltyCardFace design={design} state="reward_ready" stamps={5} threshold={5} labels={{ ...labels, state: 'Reward ready' }} />);
    expect(screen.getByTestId('loyalty-card-face')).toHaveAttribute('data-state', 'reward_ready');
    expect(screen.getByTestId('card-stamps').querySelectorAll('li[data-filled="true"]')).toHaveLength(5);
    rerender(<LoyaltyCardFace design={design} state="redeemed" stamps={0} threshold={5} labels={{ ...labels, state: 'Reward received' }} />);
    expect(screen.getByTestId('card-state')).toHaveTextContent('Reward received');
    expect(screen.getByTestId('card-stamps').querySelectorAll('li[data-filled="true"]')).toHaveLength(0);
  });
  it('supports ring and bar progress styles', () => {
    const { rerender } = render(<LoyaltyCardFace design={{ ...design, progressStyle: 'ring' }} state="in_progress" stamps={3} threshold={5} labels={labels} />);
    expect(screen.getByTestId('card-ring')).toBeInTheDocument();
    rerender(<LoyaltyCardFace design={{ ...design, progressStyle: 'progress_bar' }} state="in_progress" stamps={3} threshold={5} labels={labels} />);
    expect(screen.getByTestId('card-bar')).toBeInTheDocument();
  });
});
