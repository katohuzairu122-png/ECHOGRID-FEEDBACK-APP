import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl as render } from '@/test-utils';
import type { JoinDisclosureDto } from '@echo-grid-feedback/shared-types';
import { JoinDisclosureCard } from './join-disclosure-card';

type Active = Extract<JoinDisclosureDto, { active: true }>;
const TERMS = { termsVersionId: '11111111-1111-4111-8111-111111111111', termsVersionNo: 3, privacyVersionId: '22222222-2222-4222-8222-222222222222', privacyVersionNo: 2 };
const base = (over: Partial<Active> = {}): Active => ({
  active: true, business: { id: 'b1', name: 'Synthetic Café' }, digest: 'a'.repeat(64), terms: TERMS,
  programme: { type: 'LP-01', version: 4, legacy: false, expiryDays: null, rewardNames: { r1: 'Free coffee' },
    view: { kind: 'stamps', stamps: 0, threshold: 8, rewardId: 'r1', completedCards: 0, expiresAt: null, expired: false, fraction: 0 } },
  ...over,
});

describe('JoinDisclosureCard (LEGAL-CENTER-01E)', () => {
  it('names the business and the programme, and links the exact Terms and Privacy versions', () => {
    render(<JoinDisclosureCard disclosure={base()} />);
    expect(screen.getByText('Synthetic Café')).toBeInTheDocument();
    expect(screen.getByText(/Free coffee/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Terms of Service, version 3' })).toHaveAttribute('href', `/legal/terms-of-service/versions/${TERMS.termsVersionId}`);
    expect(screen.getByRole('link', { name: 'Privacy Policy, version 2' })).toHaveAttribute('href', `/legal/privacy-policy/versions/${TERMS.privacyVersionId}`);
  });

  it('says plainly whether stamps expire, only for a stamp programme', () => {
    const { rerender } = render(<JoinDisclosureCard disclosure={base()} />);
    expect(screen.getByText('Stamps do not expire.')).toBeInTheDocument();
    rerender(<JoinDisclosureCard disclosure={base({ programme: { ...base().programme!, expiryDays: 90 } })} />);
    expect(screen.getByText('Stamps expire after 90 days.')).toBeInTheDocument();
    rerender(<JoinDisclosureCard disclosure={base({ programme: { type: 'LP-03', version: 1, legacy: false, expiryDays: null, rewardNames: {}, view: { kind: 'points', type: 'LP-03' } } })} />);
    expect(screen.queryByText(/Stamps (do not expire|expire after)/)).not.toBeInTheDocument();
  });

  it('is honest when the business has no active programme and when no terms are published (claims nothing)', () => {
    render(<JoinDisclosureCard disclosure={base({ programme: null, terms: null })} />);
    expect(screen.getByText('No active loyalty programme is set up yet.')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
