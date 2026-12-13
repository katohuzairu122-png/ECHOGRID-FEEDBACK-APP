import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { GlobalAvatarForm } from './avatar-form';

const save = vi.hoisted(() => vi.fn());
vi.mock('@/lib/actions/global-profile', () => ({ updateGlobalAvatarAction: save }));

describe('My profile avatar', () => {
  beforeEach(() => save.mockReset());

  const mount = () => renderWithIntl(<GlobalAvatarForm avatarKey="leaf" name="Mina" maskedLogin="m***@example.com" />);
  const toggle = () => screen.getByRole('button', { name: 'Change avatar' });
  const open = () => fireEvent.click(toggle());

  it('shows the saved profile, highlights the current choice on opening, and discards a cancelled edit', () => {
    mount();
    expect(screen.getByText('Mina')).toBeVisible();
    expect(screen.getByRole('img', { name: 'Current avatar: Leaf' })).toBeVisible();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    open();
    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('radio', { name: 'Leaf' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Leaf' })).toHaveFocus();
    fireEvent.click(screen.getByRole('radio', { name: 'Sun' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(save).not.toHaveBeenCalled();
    expect(toggle()).toHaveFocus();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    open();
    expect(screen.getByRole('radio', { name: 'Leaf' })).toBeChecked();
  });

  it('leaves the attempted choice selected on failure and collapses only after retry succeeds', async () => {
    save.mockResolvedValueOnce({ error: 'unavailable' }).mockResolvedValueOnce({ avatarKey: 'sun' });
    mount();
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'Sun' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save avatar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save your avatar');
    expect(screen.getByRole('radio', { name: 'Sun' })).toBeChecked();
    expect(screen.getByRole('img', { name: 'Current avatar: Leaf' })).toBeVisible();
    expect(save.mock.calls[0]![0].get('avatarKey')).toBe('sun');

    // The alert can render before React finishes the pending transition.
    const retry = await screen.findByRole('button', { name: 'Save avatar' });
    await waitFor(() => expect(retry).toBeEnabled());
    fireEvent.click(retry);
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-expanded', 'false'));
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Avatar saved.');
    expect(screen.getByRole('img', { name: 'Current avatar: Sun' })).toBeVisible();
    await waitFor(() => expect(toggle()).toHaveAttribute('aria-disabled', 'false'));
    open();
    expect(screen.getByRole('radio', { name: 'Sun' })).toBeChecked();
  });

  it('shows the persisted choice when the profile is opened in a new session', () => {
    renderWithIntl(<GlobalAvatarForm avatarKey="sun" name="Mina" maskedLogin={null} />);
    expect(screen.getByRole('img', { name: 'Current avatar: Sun' })).toBeVisible();
    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
    open();
    expect(screen.getByRole('radio', { name: 'Sun' })).toBeChecked();
  });
});
