import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { ProgrammeFamilyStart } from './programme-family-start';

vi.mock('@/lib/actions/starter-loyalty', () => ({ starterLoyaltyAction: vi.fn() }));
vi.mock('@/lib/actions/card-assets', () => ({ uploadCardAssetAction: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

it('shows all eight families with their examples, Starter Loyalty preselected as the recommended default, and gated families disabled', () => {
  renderWithIntl(<ProgrammeFamilyStart currency="USD" hasActiveProgramme={false} businessName="Royal Coffee" />);
  expect(screen.getAllByRole('radio')).toHaveLength(8);
  expect(screen.getByTestId('family-points')).toBeChecked();
  expect(screen.getByText(/Tentaship Starter Loyalty · Recommended default/)).toBeVisible();
  expect(screen.getByText('Buy 5 coffees, get 1 free.')).toBeVisible();
  for (const family of ['cashback', 'subscription', 'referral', 'coalition']) expect(screen.getByTestId(`family-${family}`)).toBeDisabled();
  for (const family of ['frequency', 'points', 'tiered', 'achievement']) expect(screen.getByTestId(`family-${family}`)).toBeEnabled();
});

it('selecting and continuing opens a SEPARATE customize prompt; continue-to-preview lands on the reward step, never past incomplete configuration', async () => {
  const user = userEvent.setup();
  renderWithIntl(<ProgrammeFamilyStart currency="USD" hasActiveProgramme={false} businessName="Royal Coffee" />);
  await user.click(screen.getByTestId('family-continue'));
  expect(screen.getByRole('heading', { name: 'Customize your programme?' })).toBeVisible();
  expect(screen.queryByTestId('starter-form')).toBeNull();
  await user.click(screen.getByTestId('family-continue-preview'));
  expect(screen.getByLabelText('Reward name')).toBeVisible();
});

it('back from the customize prompt returns to the choice; Customize now starts at the earning rules; other families open their existing screens', async () => {
  const user = userEvent.setup();
  renderWithIntl(<ProgrammeFamilyStart currency="USD" hasActiveProgramme={false} businessName="Royal Coffee" />);
  await user.click(screen.getByTestId('family-continue'));
  await user.click(screen.getByTestId('family-back'));
  expect(screen.getByTestId('family-choose')).toBeVisible();
  await user.click(screen.getByTestId('family-continue'));
  await user.click(screen.getByTestId('family-customize-now'));
  expect(screen.getByLabelText(/Points per USD spent/)).toBeVisible();
});

it('a different available family links to its existing screen instead of the Starter flow', async () => {
  const user = userEvent.setup();
  renderWithIntl(<ProgrammeFamilyStart currency="USD" hasActiveProgramme={false} businessName="Royal Coffee" />);
  await user.click(screen.getByTestId('family-frequency'));
  expect(screen.getByTestId('family-open')).toHaveAttribute('href', '/dashboard/loyalty/programme?type=LP-01');
  await user.click(screen.getByTestId('family-tiered'));
  expect(screen.getByTestId('family-open')).toHaveAttribute('href', '/dashboard/loyalty/tiers');
});
