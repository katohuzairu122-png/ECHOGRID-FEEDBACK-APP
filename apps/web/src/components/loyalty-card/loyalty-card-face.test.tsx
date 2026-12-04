import { fireEvent, screen } from '@testing-library/react';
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

  describe('custom stamp images (presentational only)', () => {
    const images = { earnedStamp: '/s/earned', unearnedStamp: '/s/unearned' };
    it('draws the earned picture for earned stamps and the unearned picture for the rest, without changing which are earned', () => {
      render(<LoyaltyCardFace design={design} state="in_progress" stamps={2} threshold={5} labels={labels} images={images} />);
      const items = [...screen.getByTestId('card-stamps').querySelectorAll('li')];
      expect(items).toHaveLength(5);
      expect(items.map((li) => li.getAttribute('data-filled'))).toEqual(['true', 'true', 'false', 'false', 'false']);
      expect(items.map((li) => li.querySelector('img')?.getAttribute('src'))).toEqual(['/s/earned', '/s/earned', '/s/unearned', '/s/unearned', '/s/unearned']);
      expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    });
    it('keeps the icon rendering when only one stamp image is available (pair or nothing)', () => {
      render(<LoyaltyCardFace design={design} state="in_progress" stamps={2} threshold={5} labels={labels} images={{ earnedStamp: '/s/earned' }} />);
      expect(screen.getByTestId('card-stamps').querySelector('img')).toBeNull();
      expect(screen.getByTestId('card-stamps').querySelectorAll('li[data-filled="true"]')).toHaveLength(2);
    });
    it('falls back to the icon and colour stamp when an image fails to load', () => {
      render(<LoyaltyCardFace design={design} state="in_progress" stamps={1} threshold={3} labels={labels} images={images} />);
      for (const img of screen.getAllByTestId('stamp-image')) fireEvent.error(img);
      expect(screen.queryByTestId('stamp-image')).toBeNull();
      expect(screen.getByTestId('card-stamps').querySelectorAll('li[data-filled="true"]')).toHaveLength(1);
      expect(screen.getByTestId('card-stamps').querySelectorAll('li svg').length).toBeGreaterThan(0);
    });
    it('uses the bar instead of stamp pictures above 20 stamps', () => {
      render(<LoyaltyCardFace design={design} state="in_progress" stamps={3} threshold={25} labels={labels} images={images} />);
      expect(screen.queryByTestId('card-stamps')).toBeNull();
    });
  });

  it('places the QR action beside the card, outside the progressbar, so it stays operable', () => {
    render(<LoyaltyCardFace design={design} state="new" stamps={0} threshold={5} labels={labels} qrAction={<button type="button">Show QR</button>} />);
    expect(screen.getByRole('button', { name: 'Show QR' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar').contains(screen.getByRole('button', { name: 'Show QR' }))).toBe(false);
  });

  describe('logo visibility (never alters the logo)', () => {
    const images = { logo: '/s/logo' };
    it('banner: the logo sits on the card colour, never on the accent banner it could blend into', () => {
      render(<LoyaltyCardFace design={{ ...design, layout: 'banner' }} state="new" stamps={0} threshold={5} labels={labels} images={images} />);
      const plate = screen.getByTestId('card-logo') as HTMLElement;
      expect(plate.style.backgroundColor).not.toBe('');
      expect(plate.style.backgroundColor).not.toBe(hexToRgb(design.accentColor));
      expect(plate.style.backgroundColor).toBe(hexToRgb(design.backgroundColor));
      expect(plate.querySelector('img')).toHaveAttribute('src', '/s/logo'); // the picture itself is untouched
    });
    it.each(['classic', 'centered', 'split', 'compact'] as const)('%s: the logo has its own tinted plate, so it does not vanish on a matching card colour', (layout) => {
      render(<LoyaltyCardFace design={{ ...design, layout }} state="new" stamps={0} threshold={5} labels={labels} images={images} />);
      expect(screen.getByTestId('card-logo')).toHaveAttribute('data-logo-plate');
    });
    it('omits the logo (keeping the name) when the image fails, and renders no logo when there is none', () => {
      const { unmount } = render(<LoyaltyCardFace design={design} state="new" stamps={0} threshold={5} labels={labels} images={images} />);
      fireEvent.error(screen.getByTestId('card-logo').querySelector('img')!);
      expect(screen.queryByTestId('card-logo')).toBeNull();
      expect(screen.getByTestId('card-name')).toHaveTextContent('Morning Brew');
      unmount();
      render(<LoyaltyCardFace design={design} state="new" stamps={0} threshold={5} labels={labels} />);
      expect(screen.queryByTestId('card-logo')).toBeNull();
    });
    it('a very long programme name wraps instead of pushing the logo or the card wider', () => {
      render(<LoyaltyCardFace design={{ ...design, programmeName: 'Supercalifragilisticexpialidocious-Neighbourhood-Coffee-Roasters-and-Bakery' }} state="new" stamps={0} threshold={5} labels={labels} images={images} />);
      expect(screen.getByTestId('card-name').className).toContain('break-words');
      expect(screen.getByTestId('card-name').className).toContain('min-w-0');
    });
  });
});

function hexToRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
