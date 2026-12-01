import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithIntl } from '@/test-utils';
import { AuthSplitLayout } from './auth-split-layout';

vi.mock('@/components/language-selector', () => ({ LanguageSelector: () => <div data-testid="language-selector" /> }));

describe('AuthSplitLayout (CX-11/19)', () => {
  it('is the one public authentication frame: brand panel, language selector, heading, content, support and legal links', () => {
    renderWithIntl(
      <AuthSplitLayout eyebrow="SIGN IN" title="Sign in" description="Welcome back to Tentaship.">
        <p>form goes here</p>
      </AuthSplitLayout>,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByText('form goes here')).toBeInTheDocument();
    expect(screen.getByTestId('language-selector')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Need help?' })).toHaveAttribute('href', '/support');
    expect(screen.getAllByRole('link', { name: /Back to home/ })[0]).toHaveAttribute('href', '/');
  });
  it('does not repeat business-only wording for customers', () => {
    renderWithIntl(<AuthSplitLayout eyebrow="SIGN IN" title="Sign in"><span /></AuthSplitLayout>);
    expect(screen.queryByText(/business sign in/i)).toBeNull();
  });
});
