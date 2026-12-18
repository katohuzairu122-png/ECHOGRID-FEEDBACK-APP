import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl as render } from '@/test-utils';
import { acceptStaffInvitationAction } from '@/lib/actions/staff-invitation';
import { readInvitationToken, StaffInvitationAccept } from './staff-invitation-accept';

vi.mock('@/lib/actions/staff-invitation', () => ({ acceptStaffInvitationAction: vi.fn() }));

const TOKEN = `psi_${'A'.repeat(43)}`;
const KEY = 'tentaship.staffInvitationToken';

function setLocation(hash: string) {
  window.history.replaceState(null, '', `/platform/staff/accept${hash}`);
}

describe('readInvitationToken', () => {
  beforeEach(() => { window.sessionStorage.clear(); setLocation(''); });

  it('reads the fragment token, removes it from the address bar and keeps it in session storage only', () => {
    setLocation(`#token=${TOKEN}`);
    expect(readInvitationToken(window)).toBe(TOKEN);
    expect(window.location.hash).toBe('');
    expect(window.location.href).not.toContain(TOKEN);
    expect(window.sessionStorage.getItem(KEY)).toBe(TOKEN);
  });

  it('recovers the token from session storage after sign-in', () => {
    window.sessionStorage.setItem(KEY, TOKEN);
    expect(readInvitationToken(window)).toBe(TOKEN);
  });

  it('rejects a malformed fragment token, strips it and never stores it', () => {
    setLocation('#token=not-a-token');
    expect(readInvitationToken(window)).toBeNull();
    expect(window.location.hash).toBe('');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('returns null without any token', () => {
    expect(readInvitationToken(window)).toBeNull();
  });
});

describe('StaffInvitationAccept', () => {
  beforeEach(() => { vi.clearAllMocks(); window.sessionStorage.clear(); setLocation(`#token=${TOKEN}`); });

  it('asks a signed-out invitee to sign in or sign up and returns here afterwards', async () => {
    render(<StaffInvitationAccept signedIn={false} />);
    const login = await screen.findByRole('link', { name: /sign in|log in/i });
    expect(login.getAttribute('href')).toBe('/login?next=%2Fplatform%2Fstaff%2Faccept');
    expect(screen.getByRole('link', { name: /sign up|create/i }).getAttribute('href')).toContain('/signup?next=');
    expect(acceptStaffInvitationAction).not.toHaveBeenCalled();
  });

  it('shows the missing-token alert when the link carries no token', async () => {
    setLocation('');
    render(<StaffInvitationAccept signedIn />);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('submits the token and shows the mapped error without leaking it', async () => {
    const user = userEvent.setup();
    vi.mocked(acceptStaffInvitationAction).mockResolvedValue({ errorCode: 'alreadyStaff' });
    render(<StaffInvitationAccept signedIn />);
    await user.click(await screen.findByRole('button', { name: /accept/i }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(vi.mocked(acceptStaffInvitationAction).mock.calls[0]?.[0]).toBe(TOKEN);
    expect(document.body.textContent).not.toContain(TOKEN);
  });
});
