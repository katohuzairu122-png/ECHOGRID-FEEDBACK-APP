import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { ParticipationForm } from './participation-form';

const h = vi.hoisted(() => ({ set: vi.fn(), router: { refresh: vi.fn() } }));
vi.mock('@/lib/actions/discovery', () => ({ setDiscoveryParticipationAction: h.set }));
vi.mock('next/navigation', () => ({ useRouter: () => h.router }));
beforeEach(() => { vi.clearAllMocks(); h.set.mockResolvedValue({ ok: 'opted_in' }); });

it('starts unticked and disabled for an ineligible business: nothing is pre-consented', () => {
  renderWithIntl(<ParticipationForm participating={false} eligible={false} />);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByRole('checkbox')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Start taking part' })).toBeDisabled();
});

it('opts in only after the explicit acknowledgement and then refreshes', async () => {
  const user = userEvent.setup();
  renderWithIntl(<ParticipationForm participating={false} eligible />);
  expect(screen.getByRole('checkbox')).not.toBeChecked();
  await user.click(screen.getByRole('checkbox'));
  await user.click(screen.getByRole('button', { name: 'Start taking part' }));
  await waitFor(() => expect(h.set).toHaveBeenCalledTimes(1));
  const form = h.set.mock.calls[0]![1] as FormData;
  expect(form.get('intent')).toBe('opt_in');
  expect(form.get('acknowledge')).toBe('yes');
  await waitFor(() => expect(h.router.refresh).toHaveBeenCalled());
  expect(await screen.findByRole('status')).toHaveTextContent('can now be suggested');
});

it('offers one-click withdrawal without an acknowledgement while participating', async () => {
  const user = userEvent.setup(); h.set.mockResolvedValue({ ok: 'withdrawn' });
  renderWithIntl(<ParticipationForm participating eligible />);
  expect(screen.queryByRole('checkbox')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Stop taking part' }));
  await waitFor(() => expect(h.set).toHaveBeenCalledTimes(1));
  expect((h.set.mock.calls[0]![1] as FormData).get('intent')).toBe('withdraw');
});

it('reports a refused opt-in', async () => {
  const user = userEvent.setup(); h.set.mockResolvedValue({ error: 'not_eligible' });
  renderWithIntl(<ParticipationForm participating={false} eligible />);
  await user.click(screen.getByRole('checkbox')); await user.click(screen.getByRole('button', { name: 'Start taking part' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('isn’t eligible');
});
