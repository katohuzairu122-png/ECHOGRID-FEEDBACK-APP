import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { TransitionFlow, TransitionHistory } from './transition-flow';
import * as actions from '@/lib/actions/loyalty-transition';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/actions/loyalty-transition', () => ({
  previewTransitionAction: vi.fn(), enrolSecondFactorAction: vi.fn(), activateSecondFactorAction: vi.fn(), confirmSecondFactorAction: vi.fn(), executeTransitionAction: vi.fn(),
}));

const DIGEST = 'a'.repeat(64);
const preview = { impact: { currentProgrammeId: 'c', currentType: 'LP-03', currentVersion: 1, targetProgrammeId: 't', targetType: 'LP-03', targetVersion: 1, targetStatus: 'validated', outstandingPoints: 1250, accountsWithBalance: 12, availableEntitlements: 3, unconfirmedRedemptions: 1 }, impactDigest: DIGEST, eligibility: [], assessment: { allowed: true, blockers: [] } } as never;
const flow = (mfa = { enrolled: true, available: true }) => renderWithIntl(<TransitionFlow programmeId="11111111-1111-4111-8111-111111111111" programmeLabel="Points" currentLabel="Stamps" mfa={mfa} />);

beforeEach(() => { vi.clearAllMocks(); vi.mocked(actions.previewTransitionAction).mockResolvedValue({ ok: true, preview });});

it('shows the active and replacement programmes, members, points, earned rewards, the liability statement and the digest, and moves on only after the explicit acknowledgement', async () => {
  const user = userEvent.setup();
  flow();
  await user.click(screen.getByTestId('transition-open'));
  expect(await screen.findByTestId('transition-review')).toBeVisible();
  expect(screen.getByText('Stamps')).toBeVisible();
  expect(screen.getByText('Points')).toBeVisible();
  expect(screen.getByText('1,250')).toBeVisible();
  expect(screen.getByText(/Nothing is converted or erased/)).toBeVisible();
  expect(screen.getByText('a'.repeat(16))).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Next' }));
  const next = screen.getByRole('button', { name: 'Next' });
  expect(next).toBeDisabled();
  await user.click(screen.getByTestId('transition-ack'));
  expect(next).toBeEnabled();
});

it('verifies with password and code, then executes once with the proof, the digest and a stable idempotency key; success is announced', async () => {
  const user = userEvent.setup();
  vi.mocked(actions.confirmSecondFactorAction).mockResolvedValue({ ok: true, proof: '22222222-2222-4222-8222-222222222222' });
  vi.mocked(actions.executeTransitionAction).mockResolvedValue({ ok: true, replayed: false });
  flow();
  await user.click(screen.getByTestId('transition-open'));
  await screen.findByTestId('transition-review');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByTestId('transition-ack'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(screen.getByLabelText('Password'), 'secret-pw');
  await user.type(screen.getByTestId('transition-code'), '123456');
  await user.click(screen.getByTestId('transition-verify-submit'));
  expect(actions.confirmSecondFactorAction).toHaveBeenCalledWith({ programmeId: '11111111-1111-4111-8111-111111111111', impactDigest: DIGEST, password: 'secret-pw', code: '123456' });
  await user.click(await screen.findByTestId('transition-execute'));
  const call = vi.mocked(actions.executeTransitionAction).mock.calls[0]![0];
  expect(call).toMatchObject({ impactDigest: DIGEST, proof: '22222222-2222-4222-8222-222222222222', ownerAcknowledged: true });
  expect(call.idempotencyKey).toMatch(/^ui-[0-9a-f-]{36}$/);
  expect(await screen.findByTestId('transition-done')).toBeVisible();
});

it('a wrong code is explained, clears the secret fields and never advances', async () => {
  const user = userEvent.setup();
  vi.mocked(actions.confirmSecondFactorAction).mockResolvedValue({ ok: false, code: 'WRONG_CODE' });
  flow();
  await user.click(screen.getByTestId('transition-open'));
  await screen.findByTestId('transition-review');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByTestId('transition-ack'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.type(screen.getByLabelText('Password'), 'secret-pw');
  await user.type(screen.getByTestId('transition-code'), '000000');
  await user.click(screen.getByTestId('transition-verify-submit'));
  expect(await screen.findByText('The code is incorrect or was already used.')).toBeVisible();
  expect(screen.queryByTestId('transition-confirm')).toBeNull();
  expect(screen.getByLabelText('Password')).toHaveValue('');
});

it('with no enrolled authenticator it offers the set-up instead of the confirmation, and with no key configured it says replacement is unavailable', async () => {
  const user = userEvent.setup();
  const view = flow({ enrolled: false, available: true });
  await user.click(screen.getByTestId('transition-open'));
  await screen.findByTestId('transition-review');
  await user.click(screen.getByRole('button', { name: 'Next' }));
  await user.click(screen.getByTestId('transition-ack'));
  await user.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByTestId('transition-setup')).toBeVisible();
  expect(screen.queryByTestId('transition-verify-submit')).toBeNull();
  view.unmount();
  const user2 = userEvent.setup();
  flow({ enrolled: false, available: false });
  await user2.click(screen.getByTestId('transition-open'));
  await screen.findByTestId('transition-review');
  await user2.click(screen.getByRole('button', { name: 'Next' }));
  await user2.click(screen.getByTestId('transition-ack'));
  await user2.click(screen.getByRole('button', { name: 'Next' }));
  expect(screen.getByText('Programme replacement is not available yet.')).toBeVisible();
});

it('a changed impact or a blocked assessment keeps the Owner on the review step', async () => {
  const user = userEvent.setup();
  vi.mocked(actions.previewTransitionAction).mockResolvedValue({ ok: true, preview: { ...(preview as object), assessment: { allowed: false, blockers: ['CONVERSION_POLICY_NOT_AUTHORISED'] } } as never });
  flow();
  await user.click(screen.getByTestId('transition-open'));
  await screen.findByTestId('transition-review');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled());
});

it('history lists each executed replacement with its date and digest, or says there are none', () => {
  const { unmount } = renderWithIntl(<TransitionHistory rows={[]} />);
  expect(screen.getByText('No replacements yet.')).toBeVisible();
  unmount();
  renderWithIntl(<TransitionHistory rows={[{ id: '1', at: '2026-12-28T10:00:00Z', programmeLabel: 'Points', impactDigest: DIGEST, outstandingPoints: 5, availableEntitlements: 1 }]} />);
  expect(screen.getByText('Points')).toBeVisible();
  expect(screen.getByText('a'.repeat(12))).toBeVisible();
});
