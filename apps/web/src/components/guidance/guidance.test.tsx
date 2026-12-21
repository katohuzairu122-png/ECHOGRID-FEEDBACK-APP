// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';
import { ActivationDialog } from './activation-dialog';
import { PageTutorial } from './page-tutorial';

beforeEach(() => localStorage.clear());

describe('UGS guidance presentation', () => {
  it('opens one modal, pauses, and reopens without changing verified progress', async () => {
    const user = userEvent.setup();
    render(<ActivationDialog scope="one" title="Activation" step={2} total={4}><p>Server-confirmed draft</p></ActivationDialog>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(localStorage.getItem('tentaship:ugs:v1:paused:one')).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '50');
  });
  it('does not share a dismissed activation between scopes', async () => {
    localStorage.setItem('tentaship:ugs:v1:paused:one', '1');
    render(<ActivationDialog scope="two" title="Activation" step={1} total={4}><p>Choose</p></ActivationDialog>);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
  it('completes and restarts a tutorial independently of activation', async () => {
    const user = userEvent.setup();
    render(<PageTutorial topic="customerLoyalty" scope="one" />);
    await user.click(screen.getByRole('button', { name: 'See it in motion' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(localStorage.getItem('tentaship:ugs:v1:tutorial:one:customerLoyalty')).toBe('complete');
    expect(localStorage.getItem('tentaship:ugs:v1:paused:one')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'See it in motion' }));
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '33.33333333333333');
  });
});
