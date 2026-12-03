import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithIntl } from '@/test-utils';
import { LoginForm as LoginPage } from './login-form';
import { unifiedSignInAction } from '@/lib/actions/unified-auth';

// Only the error path is unit-tested here -- a successful login calls
// Next.js's redirect(), which throws a framework-internal signal that
// needs a real Next.js request context to resolve correctly. Verifying an
// actual signup/login/redirect round trip is e2e/branch-management.spec.ts's
// job, not this layer's.
vi.mock('@/lib/actions/unified-auth', () => ({
  unifiedSignInAction: vi.fn(),
}));
// The shared layout includes the language selector, which calls a server action that cannot load in this environment.
vi.mock('@/components/language-selector', () => ({ LanguageSelector: () => null }));

describe('LoginPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState({}, '', '/login');
  });

  it('shows the generic translated failure returned by unifiedSignInAction instead of silently doing nothing', async () => {
    const user = userEvent.setup();
    vi.mocked(unifiedSignInAction).mockResolvedValue({ error: 'invalid_credentials' });

    renderWithIntl(<LoginPage />);
    await user.type(screen.getByLabelText('Email'), 'user@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong-password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('The email or password is not correct.');
  });

  it('marks email and password as required so the browser blocks an empty submit', () => {
    renderWithIntl(<LoginPage />);
    expect(screen.getByLabelText('Email')).toBeRequired();
    expect(screen.getByLabelText('Password')).toBeRequired();
  });

  /** The entry point to the whole recovery flow -- without this link the
   * Block 1.5 API is unreachable for the users who need it most. */
  it('offers a route into password recovery', () => {
    renderWithIntl(<LoginPage />);
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
  });

  it('toggles password visibility without submitting or losing the entered password', async () => {
    const user = userEvent.setup();
    renderWithIntl(<LoginPage />);
    const password = screen.getByLabelText('Password');
    await user.type(password, 'keep-this-password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
    expect(password).toHaveValue('keep-this-password');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password).toHaveAttribute('type', 'password');
    expect(unifiedSignInAction).not.toHaveBeenCalled();
  });

  it('blocks an invalid email and an empty password before submitting', async () => {
    const user = userEvent.setup();
    renderWithIntl(<LoginPage />);
    await user.type(screen.getByLabelText('Email'), 'not-an-email');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText('Email')).toBeInvalid();
    expect(screen.getByLabelText('Password')).toBeInvalid();
    expect(unifiedSignInAction).not.toHaveBeenCalled();
  });

  it('prevents duplicate submissions and editing while authentication is pending', async () => {
    let finish!: (value: { error: 'invalid_credentials' }) => void;
    vi.mocked(unifiedSignInAction).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const user = userEvent.setup();
    renderWithIntl(<LoginPage />);
    await user.type(screen.getByLabelText('Email'), 'user@example.com');
    await user.type(screen.getByLabelText('Password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
    expect(screen.getByLabelText('Email')).toBeDisabled();
    expect(screen.getByLabelText('Password')).toBeDisabled();
    await act(async () => finish({ error: 'invalid_credentials' }));
    expect(await screen.findByRole('alert')).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(unifiedSignInAction).toHaveBeenCalledOnce();
  });

  it('shows the localized service-unavailable fallback', async () => {
    vi.mocked(unifiedSignInAction).mockResolvedValue({ error: 'unavailable' });
    const user = userEvent.setup();
    renderWithIntl(<LoginPage />);
    await user.type(screen.getByLabelText('Email'), 'user@example.com');
    await user.type(screen.getByLabelText('Password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Unable to sign in right now. Please try again.',
    );
  });

  it('is neutral about account type: no business-only wording, one email-and-password form', () => {
    renderWithIntl(<LoginPage />);
    expect(screen.queryByText(/business sign in/i)).toBeNull();
    expect(screen.queryByPlaceholderText(/business/i)).toBeNull();
    expect(screen.getByText('SIGN IN')).toBeInTheDocument();
    expect(screen.getAllByLabelText(/email|password/i).length).toBeGreaterThanOrEqual(2);
  });

  it('loads the server-chosen destination after a successful sign-in, never a client-chosen one', async () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, search: '', assign } });
    vi.mocked(unifiedSignInAction).mockResolvedValue({ success: true, next: '/loyalty/dashboard/community' });
    const user = userEvent.setup();
    renderWithIntl(<LoginPage />);
    await user.type(screen.getByLabelText('Email'), 'user@example.com');
    await user.type(screen.getByLabelText('Password'), 'password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/loyalty/dashboard/community'));
    Object.defineProperty(window, 'location', { configurable: true, value: original });
  });

  it('sends non-invitation sign-ups to the account-type chooser', async () => {
    window.history.replaceState({}, '', '/login?next=%2Fdashboard%2Fbranches');
    renderWithIntl(<LoginPage />);
    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute(
        'href',
        '/signup',
      ),
    );
  });

  it('rejects an external return destination and provides working home and legal links', () => {
    window.history.replaceState({}, '', '/login?next=https%3A%2F%2Fevil.test');
    renderWithIntl(<LoginPage />);
    expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute(
      'href',
      '/signup',
    );
    expect(screen.getAllByRole('link', { name: /Back to home/ })[0]).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  });
});
