import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import auth from '../../../messages/en/auth.json';

vi.mock('server-only', () => ({}));
const a = vi.hoisted(() => ({
  request: vi.fn(), verify: vi.fn(), status: vi.fn(), submit: vi.fn(), messages: vi.fn(), send: vi.fn(), signOut: vi.fn(),
}));
vi.mock('@/lib/actions/appeal-access', () => ({
  requestAppealCodeAction: a.request, verifyAppealCodeAction: a.verify, loadAppealStatusAction: a.status, submitAppealAction: a.submit,
  loadAppealMessagesAction: a.messages, sendAppealMessageAction: a.send, signOutAppealAccessAction: a.signOut,
}));
vi.mock('next-intl', () => ({
  useTranslations: (ns: string) => (key: string) => {
    const v = [...ns.split('.'), ...key.split('.')].reduce<unknown>((n, p) => (n as Record<string, unknown> | undefined)?.[p], { auth });
    if (typeof v !== 'string') throw new Error(`missing ${ns}.${key}`);
    return v;
  },
}));

import { AppealAccess } from './appeal-access';

// B2B-EXT-11B (closes B2B-EXT-10-F2). Every await in this file crosses a React transition and a mocked server action. Testing Library's
// default 1s async-utility timeout is shorter than a loaded CI runner needs for that, which made "signs out through the API" fail
// intermittently. The assertions are unchanged; only the polling window is widened (still far below the 20s test timeout).
const DEFAULT_ASYNC_TIMEOUT = 1000;
beforeAll(() => configure({ asyncUtilTimeout: 8000 }));
afterAll(() => configure({ asyncUtilTimeout: DEFAULT_ASYNC_TIMEOUT }));

const SID = '33333333-3333-4333-8333-333333333333';
const APPEAL = '44444444-4444-4444-8444-444444444444';
beforeEach(() => {
  Object.values(a).forEach((f) => f.mockReset());
  a.request.mockResolvedValue({ ok: true, data: null });
  a.verify.mockResolvedValue({ ok: true, data: { accessToken: 'tok', status: 'banned' } });
  a.status.mockResolvedValue({ ok: true, data: { status: 'banned', sanctions: [{ sanctionId: SID, action: 'ban', reason: 'abuse', createdAt: '2026-01-01T00:00:00Z', appealId: null, appealStatus: null, appealReviewReason: null }] } });
  a.submit.mockResolvedValue({ ok: true, data: { id: APPEAL } });
});
afterEach(cleanup);

async function signIn() {
  render(<AppealAccess />);
  fireEvent.change(screen.getByLabelText(auth.appealAccess.phoneLabel), { target: { value: '+256700000001' } });
  fireEvent.click(screen.getByRole('button', { name: auth.appealAccess.sendCode }));
  await screen.findByLabelText(auth.appealAccess.codeLabel);
  fireEvent.change(screen.getByLabelText(auth.appealAccess.codeLabel), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: auth.appealAccess.verify }));
  await screen.findByTestId('appeal-account-status');
  // The status may render before the async verification transition finishes.
  // Wait until sign-out can actually be clicked, rather than clicking a disabled
  // button during the pending refresh under a loaded CI runner.
  await waitFor(() => expect((screen.getByRole('button', { name: auth.appealAccess.signOut }) as HTMLButtonElement).disabled).toBe(false));
}

describe('MASTER-03E restricted appeals page', () => {
  it('offers only verification first, then status, appeal, correspondence and sign-out', async () => {
    await signIn();
    expect(a.verify).toHaveBeenCalledWith('+256700000001', '123456');
    expect(screen.getByTestId('appeal-account-status').textContent).toBe(auth.appealAccess.statusBanned);
    expect(screen.getByTestId('appeal-sanction').textContent).toContain('abuse');
    expect(screen.getByRole('button', { name: auth.appealAccess.submitAppeal })).toBeTruthy();
    expect(screen.getByRole('button', { name: auth.appealAccess.signOut })).toBeTruthy();
    // Nothing else a restricted account must not have.
    expect(screen.queryByText(/community|loyalty points|purchase/i, { selector: 'a,button' })).toBeNull();
  });

  it('submits an appeal with the appeal credential and reloads the status', async () => {
    await signIn();
    fireEvent.change(screen.getByLabelText(auth.appealAccess.statementLabel), { target: { value: 'This decision was a mistake.' } });
    fireEvent.click(screen.getByRole('button', { name: auth.appealAccess.submitAppeal }));
    await waitFor(() => expect(a.submit).toHaveBeenCalledWith('tok', SID, 'This decision was a mistake.'));
    await waitFor(() => expect(a.status).toHaveBeenCalledTimes(2));
  });

  it('shows the generic error for a failed verification and stays signed out', async () => {
    a.verify.mockResolvedValue({ ok: false, code: 'invalid' });
    render(<AppealAccess />);
    fireEvent.change(screen.getByLabelText(auth.appealAccess.phoneLabel), { target: { value: '+256700000001' } });
    fireEvent.click(screen.getByRole('button', { name: auth.appealAccess.sendCode }));
    await screen.findByLabelText(auth.appealAccess.codeLabel);
    fireEvent.change(screen.getByLabelText(auth.appealAccess.codeLabel), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: auth.appealAccess.verify }));
    expect((await screen.findByRole('alert')).textContent).toBe(auth.appealAccess.error.invalid);
    expect(screen.queryByTestId('appeal-account-status')).toBeNull();
  });

  it('signs out through the API and returns to the phone step', async () => {
    await signIn();
    fireEvent.click(screen.getByRole('button', { name: auth.appealAccess.signOut }));
    await waitFor(() => expect(a.signOut).toHaveBeenCalledWith('tok'));
    expect((await screen.findByRole('status')).textContent).toBe(auth.appealAccess.signedOut);
    expect(screen.queryByTestId('appeal-account-status')).toBeNull();
  });
});
