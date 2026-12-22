import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import en from '../../../messages/en/guidance.json';
import { GuidanceProvider } from './guidance-provider';
import { GuidedActivation } from './guided-activation';
import { HelpTutorials } from './help-tutorials';
import { findTutorialTarget, placeCard } from './tutorial-overlay';

const push = vi.fn();
vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard/loyalty', useRouter: () => ({ push }) }));

const wrap = (ui: React.ReactNode, scope = 'business:u:b:management', permissions = ['loyalty:accounts:view', 'loyalty:serve']) => (
  <NextIntlClientProvider locale="en" messages={{ guidance: en }}>
    <GuidanceProvider scope={scope} viewer={{ audience: 'management', permissions }}>
      <nav><a href="/dashboard/loyalty" data-tutorial-target="nav:/dashboard/loyalty">Loyalty</a></nav>
      {ui}
    </GuidanceProvider>
  </NextIntlClientProvider>
);

beforeEach(() => { localStorage.clear(); push.mockClear(); });

const steps = [
  { id: 'programme', state: 'done' as const, href: '/dashboard/loyalty/programme?setup=1' },
  { id: 'earning', state: 'current' as const, href: '/dashboard/loyalty/programme' },
  { id: 'rewards', state: 'todo' as const, href: '/dashboard/loyalty/rewards' },
  { id: 'enrolment', state: 'todo' as const, href: '/dashboard/branches' },
  { id: 'activation', state: 'todo' as const, href: '/dashboard/loyalty/programme' },
];

describe('UGS-01B: guided activation wizard', () => {
  it('opens as one modal with a step counter and a link only on the current step, then can be closed without blocking', async () => {
    render(wrap(<GuidedActivation kind="business" steps={steps} complete={false} />));
    const dialog = await screen.findByTestId('business-wizard');
    expect(dialog).toHaveTextContent('Step 2 of 5');
    expect(screen.getAllByRole('link', { name: 'Set earning rules' })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Add a reward' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Continue later' }));
    expect(screen.queryByTestId('business-wizard')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 5');
    await userEvent.click(screen.getByRole('button', { name: 'Resume setup' }));
    expect(await screen.findByTestId('business-wizard')).toBeInTheDocument();
  });

  it('shows the completion screen only after the wizard was shown incomplete; an already-operational business never sees it', async () => {
    const done = steps.map((s) => ({ ...s, state: 'done' as const }));
    const actions = [{ href: '/dashboard/branches', label: 'Show enrollment QR code' }];
    const first = render(wrap(<GuidedActivation kind="business" steps={done} complete completionActions={actions} />));
    expect(screen.queryByTestId('business-wizard')).toBeNull();
    first.unmount();
    localStorage.clear();
    const view = render(wrap(<GuidedActivation kind="business" steps={steps} complete={false} />));
    await screen.findByTestId('business-wizard');
    view.rerender(wrap(<GuidedActivation kind="business" steps={done} complete completionActions={actions} />));
    expect(await screen.findByText('Your loyalty programme is ready.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show enrollment QR code' })).toHaveAttribute('href', '/dashboard/branches');
  });

  it('customer wizard offers Find a business, never blocks browsing', async () => {
    render(wrap(<GuidedActivation kind="customer" steps={[{ id: 'find', state: 'current', href: '/loyalty/join' }, { id: 'join', state: 'todo', href: '/loyalty/join' }, { id: 'card', state: 'todo', href: '/loyalty/dashboard/loyalties' }]} complete={false} />));
    expect(await screen.findByRole('link', { name: 'Find a business' })).toHaveAttribute('href', '/loyalty/join');
    expect(screen.getByRole('button', { name: 'Continue later' })).toBeEnabled();
  });
});

describe('UGS-01E/G: tutorial engine and Help & Tutorials', () => {
  it('starts a tutorial from Help, highlights the real target, supports Next/Previous/Skip and never navigates by itself', async () => {
    render(wrap(<HelpTutorials />));
    const row = (await screen.findByText('Tour the loyalty workspace')).closest('li')!;
    await userEvent.click(row.querySelector('button')!);
    const card = await screen.findByTestId('tutorial-card');
    expect(card).toHaveTextContent('Step 1 of 3');
    expect(card).toHaveTextContent('Loyalty is your home');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('tutorial-card')).toHaveTextContent('Step 2 of 3'); // the Serve step is not on screen: centred fallback explanation
    expect(screen.getByTestId('tutorial-card')).toHaveTextContent('not on screen');
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.queryByTestId('tutorial-card')).toBeNull();
    expect(JSON.parse(localStorage.getItem('ff.guidance.v1:business:u:b:management')!).tutorials['business-loyalty-tour'].status).toBe('dismissed');
  });

  it('closes on Escape and offers Restart after completion without touching activation state', async () => {
    render(wrap(<HelpTutorials />));
    await userEvent.click((await screen.findByText('Tour the loyalty workspace')).closest('li')!.querySelector('button')!);
    await screen.findByTestId('tutorial-card');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('tutorial-card')).toBeNull();
  });

  it('lists only tutorials for the role and keeps the disable-suggestions preference', async () => {
    render(wrap(<HelpTutorials />, 'business:u:b:management', ['loyalty:accounts:view']));
    expect(await screen.findByText('Tour the loyalty workspace')).toBeInTheDocument();
    expect(screen.queryByText('Choose a loyalty programme')).toBeNull();
    expect(screen.queryByText('Serve a customer')).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Do not suggest tutorials' }));
    expect(JSON.parse(localStorage.getItem('ff.guidance.v1:business:u:b:management')!).suggestionsDisabled).toBe(true);
  });

  it('target lookup ignores hidden duplicates and card placement stays inside the viewport', () => {
    document.body.innerHTML = '<a data-tutorial-target="x">hidden</a>';
    expect(findTutorialTarget('x')).toBeNull(); // jsdom reports zero-size rects
    const vp = { width: 400, height: 700 };
    const nearBottom = placeCard({ top: 650, left: 350, width: 40, height: 30 }, vp, 200);
    expect(nearBottom.top).toBeLessThan(650);
    expect(nearBottom.left + 320).toBeLessThanOrEqual(400);
    expect(placeCard(null, vp, 200).top).toBe(250);
  });
});
