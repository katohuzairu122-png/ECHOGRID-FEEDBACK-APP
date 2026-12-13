import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { signupAction, requestEmailVerificationAction } from '@/lib/actions/auth';
import { expect, it, vi } from 'vitest';
import { renderWithIntl } from '@/test-utils';
import { SignupForm as SignupPage } from './signup-form';

vi.mock('@/lib/actions/auth', () => ({ signupAction: vi.fn(), requestEmailVerificationAction: vi.fn() }));

it('keeps the signup inputs available and hides the decorative watermark from assistive technology', () => {
  const { container } = renderWithIntl(<SignupPage />);
  const layer = container.querySelector('main > div[aria-hidden="true"]');
  expect(layer?.querySelector('svg')).toBeInTheDocument();
  expect(layer).toHaveClass('pointer-events-none');
  for (const field of ['Full name', 'Email', 'Password']) {
    expect(screen.getByLabelText(field)).toBeRequired();
  }
});


it('shows a 60-minute lifetime and a non-enumerating resend confirmation', async () => {
  const user = userEvent.setup();
  vi.mocked(signupAction).mockResolvedValueOnce({ verificationSent: true, email: 'owner@example.test', next: '/invite/fixture' });
  vi.mocked(requestEmailVerificationAction).mockResolvedValueOnce({ verificationSent: true });
  renderWithIntl(<SignupPage />);
  await user.type(screen.getByLabelText('Full name'), 'Fixture Owner');
  await user.type(screen.getByLabelText('Email'), 'owner@example.test');
  await user.type(screen.getByLabelText('Password'), 'test-password-long');
  await user.click(screen.getByRole('checkbox'));
  await user.click(screen.getByRole('button', { name: /sign up|create.*account/i }));
  const email = await screen.findByText('owner@example.test');
  expect(email).toHaveAttribute('dir', 'ltr');
  expect(screen.getByRole('status')).toHaveTextContent('The link expires in 60 minutes.');
  expect(screen.getByRole('link', { name: 'Continue to login' })).toHaveAttribute('href', '/login?next=%2Finvite%2Ffixture');
  await user.click(screen.getByRole('button', { name: 'Send another verification link' }));
  expect(await screen.findByText('If this address has a pending account, a new link will be sent.')).toBeInTheDocument();
  expect(vi.mocked(requestEmailVerificationAction).mock.calls[0]?.[1].get('email')).toBe('owner@example.test');
});
