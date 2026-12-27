import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import es from '../../../../../messages/es/auth.json';
import esDashboard from '../../../../../messages/es/dashboard.json';
import { InviteForm } from './invite-form';
import { TeamActionButton } from './team-action-button';
import { inviteTeamMemberAction } from '@/lib/actions/team';

vi.mock('@/lib/actions/team', () => ({ inviteTeamMemberAction: vi.fn() }));

describe('staff Team localization', () => {
  it('submits unchanged branch and role identifiers with Spanish labels and typed status', async () => {
    vi.mocked(inviteTeamMemberAction).mockResolvedValueOnce({ success: 'invited' });
    render(
      <NextIntlClientProvider locale="es" messages={{ auth: es, dashboard: esDashboard }}>
        <InviteForm
          roles={[{ id: 'role-1', name: 'Business role' }]}
          branches={[{ id: 'branch-1', name: 'Business branch' }]}
          defaultBranchId="branch-1"
        />
      </NextIntlClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Invitar a una persona' }));
    // GUIDED-UX-01G: three guided steps, one visible at a time; the identifiers submitted are unchanged.
    const email = screen.getByRole('textbox', { name: 'Correo electrónico' });
    expect(email).toHaveAttribute('dir', 'ltr');
    expect(screen.queryByLabelText('Función')).toBeNull();
    await user.type(email, 'member@example.test');
    await user.click(screen.getByTestId('guided-next'));
    expect(screen.getByLabelText('Función')).toHaveValue('role-1');
    expect(screen.queryByRole('textbox', { name: 'Correo electrónico' })).toBeNull();
    await user.click(screen.getByTestId('guided-next'));
    expect(screen.getByLabelText('Acceso')).toHaveValue('branch-1');
    expect(screen.getByRole('option', { name: 'Business branch' })).toHaveValue('branch-1');
    expect(screen.getByTestId('invite-summary')).toHaveTextContent('member@example.test');
    await user.click(screen.getByTestId('guided-confirm'));
    expect(await screen.findByText('Invitación enviada.')).toBeInTheDocument(); // the guided dialog's own progress status may still be mounted for a moment
    const sent = vi.mocked(inviteTeamMemberAction).mock.calls[0]?.[1];
    expect(sent?.get('branchId')).toBe('branch-1');
    expect(sent?.get('roleId')).toBe('role-1');
  });

  it('localizes a denied action rather than rendering a raw API message', async () => {
    render(
      <NextIntlClientProvider locale="es" messages={{ auth: es }}>
        <TeamActionButton
          action={async () => ({ error: 'notAllowed' })}
          label="Revocar acceso"
          pendingLabel="Revocando…"
        />
      </NextIntlClientProvider>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Revocar acceso' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No tienes permiso para esta acción.',
    );
  });
});

describe('guided staff invitation gates', () => {
  it('does not move past a malformed email and never calls the action until the final confirm', async () => {
    vi.mocked(inviteTeamMemberAction).mockClear();
    render(
      <NextIntlClientProvider locale="es" messages={{ auth: es, dashboard: esDashboard }}>
        <InviteForm roles={[{ id: 'role-1', name: 'Business role' }]} branches={[]} />
      </NextIntlClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Invitar a una persona' }));
    await user.type(screen.getByRole('textbox', { name: 'Correo electrónico' }), 'not-an-email');
    await user.click(screen.getByTestId('guided-next'));
    expect(screen.getByRole('textbox', { name: 'Correo electrónico' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(inviteTeamMemberAction).not.toHaveBeenCalled();
  });
});
