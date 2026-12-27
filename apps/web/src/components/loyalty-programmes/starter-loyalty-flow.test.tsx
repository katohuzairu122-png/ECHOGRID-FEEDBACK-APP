import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { STARTER_COST_ACCEPTANCE_WORDING } from '@echo-grid-feedback/shared-types';
import { beforeEach, expect, it, vi } from 'vitest';
import { starterLoyaltyAction } from '@/lib/actions/starter-loyalty';
import { renderWithIntl } from '@/test-utils';
import { StarterLoyaltyFlow } from './starter-loyalty-flow';

vi.mock('@/lib/actions/starter-loyalty', () => ({ starterLoyaltyAction: vi.fn() }));

beforeEach(() => { vi.mocked(starterLoyaltyAction).mockReset(); vi.mocked(starterLoyaltyAction).mockResolvedValue({ saved: 'draft', programmeId: 'p', rewardId: 'r' }); });

const next = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByTestId('starter-next'));

it('starts from the approved defaults: 1 point per currency unit and a 100-point threshold, all editable', () => {
  renderWithIntl(<StarterLoyaltyFlow currency="USD" hasActiveProgramme={false} />);
  expect(screen.getByLabelText(/Points per USD spent/)).toHaveValue('1');
  expect(screen.getByLabelText('Points needed to redeem')).toHaveValue('100');
});

it('blocks the reward step until the reward has a name, then shows estimates labelled as estimates, not platform charges', async () => {
  const user = userEvent.setup();
  renderWithIntl(<StarterLoyaltyFlow currency="USD" hasActiveProgramme={false} />);
  await next(user);
  await next(user);
  expect(screen.getByLabelText('Reward name')).toBeVisible();
  expect(screen.getByTestId('starter-estimate-note')).not.toBeVisible();
  await user.type(screen.getByLabelText('Reward name'), 'Free coffee');
  await user.type(screen.getByLabelText(/Your estimated cost per reward/), '2');
  await next(user);
  expect(screen.getByTestId('starter-estimate-note')).toBeVisible();
  expect(screen.getByTestId('starter-estimate-note')).toHaveTextContent('not platform charges');
  expect(screen.getByText(/spending about \$100\.00/)).toBeVisible();
});

it('shows the approved cost wording verbatim and keeps activation disabled until it is accepted', async () => {
  const user = userEvent.setup();
  renderWithIntl(<StarterLoyaltyFlow currency="USD" hasActiveProgramme={false} />);
  await next(user);
  await user.type(screen.getByLabelText('Reward name'), 'Free coffee');
  await next(user); await next(user); await next(user);
  expect(screen.getByTestId('starter-statement')).toHaveTextContent(STARTER_COST_ACCEPTANCE_WORDING);
  expect(screen.getByTestId('starter-activate')).toBeDisabled();
  await user.click(screen.getByTestId('starter-accept'));
  expect(screen.getByTestId('starter-activate')).toBeEnabled();
  await user.click(screen.getByTestId('starter-activate'));
  const form = vi.mocked(starterLoyaltyAction).mock.calls[0]?.[1];
  expect(form?.get('intent')).toBe('activate');
  expect(form?.get('accept')).toBe('yes');
  expect(form?.get('rewardThreshold')).toBe('100');
});

it('saves an unfinished flow as an inactive draft and offers no activation while another programme is active', async () => {
  const user = userEvent.setup();
  renderWithIntl(<StarterLoyaltyFlow currency="USD" hasActiveProgramme />);
  await next(user);
  await user.type(screen.getByLabelText('Reward name'), 'Free coffee');
  await user.click(screen.getByTestId('starter-save-draft'));
  expect(vi.mocked(starterLoyaltyAction).mock.calls[0]?.[1].get('intent')).toBe('draft');
  expect(await screen.findByText('Draft saved.')).toBeVisible();
  await next(user); await next(user); await next(user);
  expect(screen.queryByTestId('starter-activate')).toBeNull();
  expect(screen.queryByTestId('starter-accept')).toBeNull();
});
