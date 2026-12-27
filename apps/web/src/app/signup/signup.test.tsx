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
  await user.click(screen.getByTestId('signup-next'));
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


it('GUIDED-UX-01: step one needs a valid name and email before Next; the terms checkbox keeps its wording and stays last, directly before the submit button', async () => {
  const user = userEvent.setup();
  renderWithIntl(<SignupPage />);
  expect(screen.getByTestId('signup-next')).toBeVisible();
  expect(screen.queryByRole('button', { name: /create account/i })).not.toBeInTheDocument();
  await user.click(screen.getByTestId('signup-next'));
  expect(screen.getByLabelText('Password')).not.toBeVisible();
  await user.type(screen.getByLabelText('Full name'), 'Fixture Owner');
  await user.type(screen.getByLabelText('Email'), 'not-an-email');
  await user.click(screen.getByTestId('signup-next'));
  expect(screen.getByLabelText('Password')).not.toBeVisible();
  await user.clear(screen.getByLabelText('Email'));
  await user.type(screen.getByLabelText('Email'), 'owner@example.test');
  await user.click(screen.getByTestId('signup-next'));
  expect(screen.getByLabelText('Password')).toBeVisible();
  const terms = screen.getByRole('checkbox');
  expect(terms).toBeRequired();
  expect(screen.getByText(/I agree to the/)).toHaveTextContent('I agree to the Terms of Service and Privacy Policy.');
  const submit = screen.getByRole('button', { name: /create account/i });
  const order = [screen.getByLabelText('Password'), terms, submit];
  for (let i = 0; i < order.length - 1; i += 1) expect(order[i]!.compareDocumentPosition(order[i + 1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await user.click(screen.getByTestId('signup-back'));
  expect(screen.getByLabelText('Full name')).toBeVisible();
  expect(screen.getByLabelText('Full name')).toHaveValue('Fixture Owner');
});

it('GUIDED-UX-01: submitting without ticking the terms never calls the action and is not silent', async () => {
  const user = userEvent.setup();
  vi.mocked(signupAction).mockClear();
  renderWithIntl(<SignupPage />);
  await user.type(screen.getByLabelText('Full name'), 'Fixture Owner');
  await user.type(screen.getByLabelText('Email'), 'owner@example.test');
  await user.click(screen.getByTestId('signup-next'));
  await user.type(screen.getByLabelText('Password'), 'test-password-long');
  await user.click(screen.getByRole('button', { name: /create account/i }));
  expect(signupAction).not.toHaveBeenCalled();
});
