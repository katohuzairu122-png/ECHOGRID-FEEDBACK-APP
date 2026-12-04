import { screen } from '@testing-library/react';
import { renderWithIntl as render } from '@/test-utils';
import { describe, expect, it } from 'vitest';
import { HomeLogoLink } from './home-logo-link';

describe('HomeLogoLink', () => {
  it('links the logo to the landing page with an accessible name', () => {
    render(<HomeLogoLink />);
    expect(screen.getByRole('link', { name: 'Tentaship home' })).toHaveAttribute('href', '/');
  });
});
