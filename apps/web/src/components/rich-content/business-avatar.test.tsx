// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BusinessAvatar, VerifiedBadge, initialsOf } from './business-avatar';
import { PublisherIdentity } from './publisher-identity';

describe('MEDIA-FINAL-01A business identity', () => {
  it('shows the logo when there is one and a consistent initials fallback otherwise', () => {
    const { rerender } = render(<BusinessAvatar name="Blue Door Café" logoUrl="https://media.example/x" alt="Blue Door Café logo" />);
    expect(screen.getByAltText('Blue Door Café logo')).toBeTruthy();
    expect(screen.getByTestId('business-avatar').dataset.fallback).toBe('false');
    rerender(<BusinessAvatar name="Blue Door Café" logoUrl={null} alt="x" />);
    expect(screen.getByTestId('business-avatar').dataset.fallback).toBe('true');
    expect(screen.getByTestId('business-avatar').textContent).toBe('BD');
    expect(initialsOf('  تنتاشيب  ')).toBe('ت');
  });
  it('renders the verified badge only for a business and only when told so by the server', () => {
    const base = { name: 'Blue Door', roleLabel: 'Business', publishingAs: 'Publishing as' } as const;
    const badge = { verified: true, verifiedLabel: 'Verified business', verifiedHint: 'Verified by Tentaship.' };
    const { rerender } = render(<PublisherIdentity kind="business" {...base} business={badge} />);
    expect(screen.getByTestId('verified-badge').textContent).toContain('Verified business');
    rerender(<PublisherIdentity kind="business" {...base} business={{ ...badge, verified: false }} />);
    expect(screen.queryByTestId('verified-badge')).toBeNull();
    rerender(<PublisherIdentity kind="customer" {...base} business={badge} />);
    expect(screen.queryByTestId('verified-badge')).toBeNull();
    rerender(<VerifiedBadge label="V" hint="h" />);
    expect(screen.getByTestId('verified-badge').getAttribute('title')).toBe('h');
  });
});
