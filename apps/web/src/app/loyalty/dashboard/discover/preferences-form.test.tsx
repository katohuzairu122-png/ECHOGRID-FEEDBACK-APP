import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { PreferencesForm } from './preferences-form';

const h = vi.hoisted(() => ({ save: vi.fn(), clear: vi.fn(), router: { refresh: vi.fn() } }));
vi.mock('@/lib/actions/discovery', () => ({ savePreferencesAction: h.save, clearPreferencesAction: h.clear }));
vi.mock('next/navigation', () => ({ useRouter: () => h.router }));
beforeEach(() => { vi.clearAllMocks(); h.save.mockResolvedValue({ ok: 'saved' }); h.clear.mockResolvedValue({ ok: 'cleared' }); });

const cats = [{ id: '11111111-1111-4111-8111-111111111111', name: 'Food' }, { id: '22222222-2222-4222-8222-222222222222', name: 'Fitness' }];
const countries = [{ code: 'GB', name: 'United Kingdom' }, { code: 'KW', name: 'Kuwait' }];
const none = { countryCode: null, city: null, region: null, interestCategoryIds: [] as string[] };

it('starts with nothing chosen, says no device location is used, and has no coordinate field', () => {
  renderWithIntl(<PreferencesForm preferences={none} categories={cats} countries={countries} />);
  expect(screen.getByLabelText('Country')).toHaveValue('');
  for (const box of screen.getAllByRole('checkbox')) expect(box).not.toBeChecked();
  expect(screen.getByText(/never your device location or address/)).toBeVisible();
  expect(screen.queryByLabelText(/latitude|longitude|address/i)).toBeNull();
});

it('submits the chosen country, city and interests', async () => {
  const user = userEvent.setup();
  renderWithIntl(<PreferencesForm preferences={none} categories={cats} countries={countries} />);
  await user.selectOptions(screen.getByLabelText('Country'), 'GB');
  await user.type(screen.getByLabelText('City (optional)'), 'London');
  await user.click(screen.getByLabelText('Food'));
  await user.click(screen.getByRole('button', { name: 'Save choices' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  const form = h.save.mock.calls[0]![1] as FormData;
  expect(form.get('countryCode')).toBe('GB');
  expect(form.get('city')).toBe('London');
  expect(form.getAll('interest')).toEqual([cats[0]!.id]);
  expect(await screen.findByRole('status')).toHaveTextContent('Your choices were saved.');
});

it('removes every choice with one button and refreshes', async () => {
  const user = userEvent.setup();
  renderWithIntl(<PreferencesForm preferences={{ countryCode: 'GB', city: 'London', region: null, interestCategoryIds: [cats[0]!.id] }} categories={cats} countries={countries} />);
  expect(screen.getByLabelText('Food')).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Remove all my choices' }));
  await waitFor(() => expect(h.clear).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(h.router.refresh).toHaveBeenCalled());
});

it('keeps what was typed when the save fails (found by the Group 5 browser fixture: React resets uncontrolled fields after an action)', async () => {
  const user = userEvent.setup();
  h.save.mockResolvedValue({ error: 'unavailable' });
  renderWithIntl(<PreferencesForm preferences={none} categories={cats} countries={countries} />);
  await user.type(screen.getByLabelText('City (optional)'), 'Leeds');
  await user.click(screen.getByLabelText('Food'));
  await user.click(screen.getByRole('button', { name: 'Save choices' }));
  await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
  expect(screen.getByLabelText('City (optional)')).toHaveValue('Leeds');
  expect(screen.getByLabelText('Food')).toBeChecked();
});

