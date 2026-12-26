// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';

const nav = vi.hoisted(() => ({ path: { value: '/dashboard/loyalty/rewards' }, push: vi.fn(), search: { value: '' } }));
vi.mock('next/navigation', () => ({
  usePathname: () => nav.path.value,
  useRouter: () => ({ push: nav.push, refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.search.value),
}));

import { ActivationDialog } from './activation-dialog';
import { useOperationalBusy } from '@/lib/guidance/operational-busy';
import { GuidanceProvider, useGuidance } from './guidance-provider';
import { GuidanceLauncher } from './guidance-launcher';
import { clipBox } from './guided-tour';
import { HelpCenter } from './help-center';
import { readGuidance } from '@/lib/guidance/store';
vi.mock('@/lib/actions/guidance-progress', () => ({ loadGuidanceProgressAction: vi.fn(async () => null), saveGuidanceProgressAction: vi.fn(async () => null) }));

beforeEach(() => {
  localStorage.clear();
  nav.path.value = '/dashboard/loyalty/rewards';
  nav.search.value = '';
  nav.push.mockReset();
});

function Page({ withTarget = true }: { withTarget?: boolean }) {
  return (
    <div>
      <p data-guide="page-title">Rewards</p>
      {withTarget ? <button type="button" data-guide="rewards-new">New reward</button> : null}
      <button type="button">Outside</button>
    </div>
  );
}

function Starter({ id }: { id: string }) {
  const guidance = useGuidance();
  return <button type="button" onClick={() => guidance?.start(id)}>Start {id}</button>;
}

describe('UGS-01 activation window', () => {
  it('opens one modal, pauses on close and reopens without changing verified progress', async () => {
    const user = userEvent.setup();
    render(<ActivationDialog scope="one" title="Activation" step={2} total={5}><p>Server-confirmed draft</p></ActivationDialog>);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Step 2 of 5')).toBeInTheDocument();
    expect(within(dialog).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    await user.click(within(dialog).getByRole('button', { name: 'Finish later' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(readGuidance('one').activation.paused).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Continue getting started' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(readGuidance('one').activation.paused).toBe(false);
  });

  it('stays closed after a pause, including after a remount (refresh)', async () => {
    localStorage.setItem('tentaship:guidance:v2:one', JSON.stringify({ activation: { paused: true, lastStep: 2, complete: false } }));
    render(<ActivationDialog scope="one" title="Activation" step={2} total={5}><p>Draft</p></ActivationDialog>);
    await act(async () => {});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('honours the older paused preference written by the first slice', async () => {
    localStorage.setItem('tentaship:ugs:v1:paused:one', '1');
    render(<ActivationDialog scope="one" title="Activation" step={1} total={5}><p>Choose</p></ActivationDialog>);
    await act(async () => {});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reopens a paused guide when the resume link is followed', async () => {
    localStorage.setItem('tentaship:guidance:v2:one', JSON.stringify({ activation: { paused: true, lastStep: 1, complete: false } }));
    nav.search.value = 'guide=activation';
    render(<ActivationDialog scope="one" title="Activation" step={1} total={5}><p>Choose</p></ActivationDialog>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('never shares a pause between scopes (accounts or businesses)', async () => {
    localStorage.setItem('tentaship:guidance:v2:one', JSON.stringify({ activation: { paused: true, lastStep: 1, complete: false } }));
    render(<ActivationDialog scope="two" title="Activation" step={1} total={5}><p>Choose</p></ActivationDialog>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('does not open by itself for an account that needs nothing', async () => {
    render(<ActivationDialog scope="one" automatic={false} title="Activation" step={1} total={3}><p>Choose</p></ActivationDialog>);
    await act(async () => {});
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('UGS-01 interactive tutorials', () => {
  it('steps with the arrow keys (reading direction aware) while focus is inside the card', async () => {
    const user = userEvent.setup();
    localStorage.setItem('tentaship:guidance:v2:s', JSON.stringify({ suggestions: false }));
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Page /><Starter id="rewards" /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Start rewards' }));
    const tour = await screen.findByRole('dialog', { name: 'Rewards' });
    await user.click(within(tour).getByRole('button', { name: 'Next' }));
    const inside = () => waitFor(() => expect(tour.contains(document.activeElement)).toBe(true));
    await within(tour).findByText('Step 2 of 2');
    await inside();
    await user.keyboard('{ArrowLeft}');
    expect(await within(tour).findByText('Step 1 of 2')).toBeInTheDocument();
    await inside();
    await user.keyboard('{ArrowRight}');
    expect(await within(tour).findByText('Step 2 of 2')).toBeInTheDocument();
    await inside();
    document.documentElement.setAttribute('dir', 'rtl');
    await user.keyboard('{ArrowRight}');
    expect(await within(tour).findByText('Step 1 of 2')).toBeInTheDocument();
    document.documentElement.removeAttribute('dir');
  });

  it('highlights the real target, moves with Next and Back, and completes without touching activation', async () => {
    const user = userEvent.setup();
    localStorage.setItem('tentaship:guidance:v2:s', JSON.stringify({ activation: { paused: true, lastStep: 3, complete: false }, suggestions: false }));
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Page /><Starter id="rewards" /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Start rewards' }));
    const tour = await screen.findByRole('dialog', { name: 'Rewards' });
    expect(within(tour).getByText('Step 1 of 2')).toBeInTheDocument();
    expect(within(tour).getByRole('button', { name: 'Back' })).toBeDisabled();
    await user.click(within(tour).getByRole('button', { name: 'Next' }));
    expect(await within(tour).findByText('Step 2 of 2')).toBeInTheDocument();
    expect(within(tour).getByText(/Create a reward/)).toBeInTheDocument();
    await user.click(within(tour).getByRole('button', { name: 'Back' }));
    expect(await within(tour).findByText('Step 1 of 2')).toBeInTheDocument();
    await user.click(within(tour).getByRole('button', { name: 'Next' }));
    await user.click(within(tour).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByTestId('guided-tour')).not.toBeInTheDocument());
    const state = readGuidance('s');
    expect(state.tutorials.rewards?.status).toBe('completed');
    expect(state.activation).toEqual({ paused: true, lastStep: 3, complete: false });
    expect(nav.push).not.toHaveBeenCalled();
  });

  it.each(['cashier', 'unavailable'] as const)('HFR-09B: never interrupts with an automatic offer for a %s audience, yet explicit help still works', async (audience) => {
    const user = userEvent.setup();
    render(<GuidanceProvider scope="s" workspace="business" audience={audience} eligible={['rewards']}><Page /><Starter id="rewards" /></GuidanceProvider>);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('guidance-offer')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start rewards' }));
    expect(await screen.findByTestId('guided-tour')).toBeInTheDocument();
  });

  it('HFR-09B: an operational surface (scan, service, modal) holds automatic offers until it closes', async () => {
    function Operation({ open }: { open: boolean }) { useOperationalBusy(open); return null; }
    const view = render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Page /><Operation open /></GuidanceProvider>);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('guidance-offer')).not.toBeInTheDocument();
    view.rerender(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Page /><Operation open={false} /></GuidanceProvider>);
    expect(await screen.findByTestId('guidance-offer')).toBeInTheDocument();
  });

  it('records a skip as dismissed and Escape as paused, and never repeats a dismissed suggestion', async () => {
    const user = userEvent.setup();
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Page /><Starter id="rewards" /></GuidanceProvider>);
    const offer = await screen.findByTestId('guidance-offer');
    await user.click(within(offer).getByRole('button', { name: 'Show me' }));
    let tour = await screen.findByTestId('guided-tour');
    await user.click(within(tour).getByRole('button', { name: 'Skip tutorial' }));
    await waitFor(() => expect(screen.queryByTestId('guided-tour')).not.toBeInTheDocument());
    expect(readGuidance('s').tutorials.rewards?.status).toBe('dismissed');
    expect(screen.queryByTestId('guidance-offer')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Start rewards' }));
    tour = await screen.findByTestId('guided-tour');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('guided-tour')).not.toBeInTheDocument());
    expect(readGuidance('s').tutorials.rewards?.status).toBe('in_progress');
  });

  it('falls back to a centred explanation when the target is missing', async () => {
    const user = userEvent.setup();
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Page withTarget={false} /><Starter id="rewards" /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Start rewards' }));
    const tour = await screen.findByTestId('guided-tour');
    await user.click(within(tour).getByRole('button', { name: 'Next' }));
    expect(await within(tour).findByText(/isn't showing right now/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(within(tour).getByRole('button', { name: 'Done' })).toBeEnabled();
  });

  it('refuses a tutorial the account is not eligible for', async () => {
    const user = userEvent.setup();
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={[]}><Page /><Starter id="rewards" /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Start rewards' }));
    await act(async () => {});
    expect(screen.queryByTestId('guided-tour')).not.toBeInTheDocument();
    expect(screen.queryByTestId('guidance-offer')).not.toBeInTheDocument();
  });

  it('opens the starting page of a tutorial launched elsewhere (cross-page)', async () => {
    const user = userEvent.setup();
    nav.path.value = '/dashboard/help';
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Starter id="rewards" /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Start rewards' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/dashboard/loyalty/rewards'));
  });

  it('does not suggest a tutorial while the activation guide is open', async () => {
    render(
      <GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}>
        <Page />
        <ActivationDialog scope="s" title="Activation" step={1} total={5}><p>Choose</p></ActivationDialog>
      </GuidanceProvider>,
    );
    expect(await screen.findByTestId('ugs-activation-dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('guidance-offer')).not.toBeInTheDocument();
  });

  it('respects the switched-off suggestion preference', async () => {
    localStorage.setItem('tentaship:guidance:v2:s', JSON.stringify({ suggestions: false }));
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><Page /></GuidanceProvider>);
    await act(async () => {});
    expect(screen.queryByTestId('guidance-offer')).not.toBeInTheDocument();
  });
});

describe('UGS-01G help launcher and Help & Tutorials', () => {
  it('offers Learn this page, Continue getting started and the help centre', async () => {
    const user = userEvent.setup();
    localStorage.setItem('tentaship:guidance:v2:s', JSON.stringify({ suggestions: false }));
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']} gettingStarted={{ href: '/dashboard/loyalty' }}><Page /><GuidanceLauncher /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Help and tutorials' }));
    expect(screen.getByRole('link', { name: 'Continue getting started' })).toHaveAttribute('href', '/dashboard/loyalty?guide=activation');
    expect(screen.getByRole('link', { name: 'Help & Tutorials' })).toHaveAttribute('href', '/dashboard/help');
    await user.click(screen.getByRole('button', { name: 'Learn this page' }));
    expect(await screen.findByTestId('guided-tour')).toHaveAttribute('data-tutorial', 'rewards');
  });

  it('offers Report an issue in the help menu only where the panel is mounted, and asks it to open', async () => {
    const user = userEvent.setup();
    localStorage.setItem('tentaship:guidance:v2:s', JSON.stringify({ suggestions: false }));
    const asked = vi.fn();
    window.addEventListener('tentaship:open-report-issue', asked);
    const { unmount } = render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><GuidanceLauncher /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Help and tutorials' }));
    expect(screen.queryByRole('button', { name: 'Report an issue' })).not.toBeInTheDocument();
    unmount();
    const mount = document.body.appendChild(document.createElement('div'));
    mount.setAttribute('data-testid', 'report-issue');
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><GuidanceLauncher /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Help and tutorials' }));
    await user.click(await screen.findByRole('button', { name: 'Report an issue' }));
    expect(asked).toHaveBeenCalledTimes(1);
    window.removeEventListener('tentaship:open-report-issue', asked);
    mount.remove();
  });

  it('is one circular floating help button (question mark, no label) whose menu can be cancelled, and the Report an issue button steps aside for it', async () => {
    const user = userEvent.setup();
    localStorage.setItem('tentaship:guidance:v2:s', JSON.stringify({ suggestions: false }));
    const { container } = render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><GuidanceLauncher /></GuidanceProvider>);
    expect(container.querySelector('[data-guide="guidance-launcher"]')).toBeNull(); // portalled to the page, not left in the header
    const trigger = await screen.findByRole('button', { name: 'Help and tutorials' });
    expect(trigger).toHaveTextContent('?'); // GCLAP-01 page 08: a circular question mark that expands on demand
    expect(trigger).not.toHaveTextContent('Get help');
    expect(document.body.dataset.helpLauncher).toBe('1');
    await user.click(trigger);
    expect(screen.getByRole('link', { name: 'Help & Tutorials' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact support' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('link', { name: 'Help & Tutorials' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('says so when the page has no tutorial', async () => {
    const user = userEvent.setup();
    nav.path.value = '/dashboard/unknown';
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards']}><GuidanceLauncher /></GuidanceProvider>);
    await user.click(screen.getByRole('button', { name: 'Help and tutorials' }));
    expect(screen.getByText("There's no tutorial for this page yet.")).toBeInTheDocument();
  });

  it('lists only eligible tutorials, restarts completed ones without resetting activation, and saves the suggestion preference', async () => {
    const user = userEvent.setup();
    nav.path.value = '/dashboard/help';
    localStorage.setItem('tentaship:guidance:v2:s', JSON.stringify({
      activation: { paused: false, lastStep: 5, complete: true },
      tutorials: { rewards: { status: 'completed', step: 1, revision: '2.1' } },
    }));
    render(<GuidanceProvider scope="s" workspace="business" audience="management" eligible={['rewards', 'tiers']} gettingStarted={{ href: '/dashboard/loyalty' }}><HelpCenter supportHref="/support" reportHref={null} /></GuidanceProvider>);
    const list = await screen.findByTestId('help-tutorials');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).queryByText('Analytics')).not.toBeInTheDocument();
    expect(await screen.findByText('Getting started is complete.')).toBeInTheDocument();
    const rewards = within(list).getByText('Rewards').closest('li')!;
    expect(within(rewards).getByText('Completed')).toBeInTheDocument();
    await user.click(within(rewards).getByRole('button', { name: 'Restart' }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/dashboard/loyalty/rewards'));
    expect(readGuidance('s').activation).toEqual({ paused: false, lastStep: 5, complete: true });
    expect(readGuidance('s').tutorials.rewards?.status).toBe('completed');
    await user.click(screen.getByRole('checkbox', { name: 'Suggest a tutorial the first time I open a page' }));
    expect(readGuidance('s').suggestions).toBe(false);
    expect(screen.queryByRole('link', { name: 'Report an issue' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Contact support' })).toHaveAttribute('href', '/support');
  });
});

describe('tutorial highlight boundaries', () => {
  const view = { width: 400, height: 800, top: 56, bottom: 64 };
  it('keeps a tall section outline inside the visible area between the fixed header and bottom bar', () => {
    expect(clipBox({ top: 20, left: -10, width: 500, height: 3000 }, view)).toEqual({ top: 56, left: 0, width: 400, height: 680 });
  });
  it('leaves a section that fits unchanged, and has nothing to outline when it is off screen', () => {
    expect(clipBox({ top: 100, left: 16, width: 300, height: 120 }, view)).toEqual({ top: 100, left: 16, width: 300, height: 120 });
    expect(clipBox({ top: 900, left: 16, width: 300, height: 120 }, view)).toBeNull();
  });
});
