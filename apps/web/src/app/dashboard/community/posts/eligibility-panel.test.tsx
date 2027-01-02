// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import bc from '../../../../../messages/en/businessCommunity.json';
import loyalty from '../../../../../messages/en/loyalty.json';
import dashboard from '../../../../../messages/en/dashboard.json';
import { deriveEligibilityView, type PostEligibility } from '@/lib/business-posts';

vi.mock('server-only', () => ({}));
const resolve = (namespace: string, key: string) => {
  const v = [...namespace.split('.'), ...key.split('.')].reduce<unknown>((n, part) => (n as Record<string, unknown> | undefined)?.[part], { businessCommunity: bc, loyalty, dashboard });
  if (typeof v !== 'string') throw new Error(`missing message ${namespace}.${key}`);
  return v;
};
vi.mock('next-intl', () => ({ useTranslations: (ns: string) => (key: string) => resolve(ns, key) }));
import { EligibilityPanel } from './eligibility-panel';

const base: PostEligibility = { businessActive: true, publicationState: 'published', profilePublished: true, canPrepareDrafts: true, canSubmit: true, missing: [], state: 'eligible' };

describe('MEDIA-FINAL-01C publishing eligibility', () => {
  afterEach(cleanup);
  it('the page never grants permission: an unknown or missing server state resolves to unavailable, never eligible', () => {
    expect(deriveEligibilityView(null, true)).toBe('unavailable');
    expect(deriveEligibilityView((({ state: _state, ...rest }) => rest)(base), true)).toBe('unavailable');
    expect(deriveEligibilityView(base, true)).toBe('eligible');
    expect(deriveEligibilityView(base, false)).toBe('unavailable');
    expect(deriveEligibilityView({ ...base, state: 'restricted' }, false)).toBe('restricted');
    expect(deriveEligibilityView({ ...base, state: 'pending_review', canSubmit: false, profilePublished: false }, true)).toBe('pending_review');
  });
  it('explains each of the five states without revealing enforcement detail', () => {
    for (const view of ['eligible', 'missing_requirements', 'pending_review', 'restricted', 'unavailable'] as const) {
      render(<EligibilityPanel view={view} eligibility={{ ...base, state: view === 'unavailable' ? 'eligible' : view, canSubmit: view === 'eligible', profilePublished: view === 'eligible', publicationState: 'unpublished', missing: view === 'missing_requirements' ? ['profile_published'] : [] }} />);
      const panel = screen.getByTestId('eligibility-state');
      expect(panel.dataset.state).toBe(view);
      expect(panel.textContent).not.toMatch(/score|threshold|risk|strike|automated/i);
      cleanup();
    }
  });
  it('lists what is missing and links to the profile, and points a restricted business to its notices', () => {
    render(<EligibilityPanel view="missing_requirements" eligibility={{ ...base, state: 'missing_requirements', canSubmit: false, profilePublished: false, publicationState: 'unpublished', missing: ['profile_published'] }} />);
    expect(screen.getByText(/not published yet/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /profile/i }).getAttribute('href')).toBe('/dashboard/profile/public');
    cleanup();
    render(<EligibilityPanel view="restricted" eligibility={{ ...base, state: 'restricted' }} />);
    expect(screen.getByRole('link', { name: 'Open moderation notices' }).getAttribute('href')).toBe('/dashboard/community/notices');
  });
  it('TSL-COMMUNITY-ACCESS-R01: a missing paid plan is named, links to billing, and does not ask for a profile when none is missing', () => {
    render(<EligibilityPanel view="missing_requirements" eligibility={{ ...base, state: 'missing_requirements', canSubmit: false, planRequired: true, missing: ['paid_plan'] }} />);
    expect(screen.getByText('No active plan')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See plans' }).getAttribute('href')).toBe('/dashboard/billing');
    expect(screen.queryByRole('link', { name: /profile/i })).toBeNull();
  });
});
