import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { NetworkNav } from './network-nav';
import { SectionCard } from './section-card';
import { StatusPill } from './status-pill';
import { StepCard } from './step-card';

describe('Business Network presentation primitives (BN-DESIGN-01)', () => {
  it('StatusPill carries the state in its text and a data attribute, with a decorative shape cue', () => {
    render(<StatusPill status="waiting" label="In review" />);
    const pill = screen.getByText('In review').closest('[data-network-status]');
    expect(pill).toHaveAttribute('data-network-status', 'waiting');
    expect(pill?.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('StepCard marks only the current step with aria-current and shows a check for a finished one', () => {
    render(
      <ol>
        <StepCard index={1} status="done" statusLabel="Done" title="Terms" detail="Published" />
        <StepCard index={2} status="action" statusLabel="Your action" title="Verification" detail="Submit documents" current action={<a href="/v">Open</a>} />
        <StepCard index={3} status="blocked" statusLabel="Blocked" title="Enrollment" detail="After the steps" note="optional" />
      </ol>,
    );
    const items = screen.getAllByRole('listitem');
    expect(items[0]).not.toHaveAttribute('aria-current');
    expect(items[1]).toHaveAttribute('aria-current', 'step');
    expect(items[2]).not.toHaveAttribute('aria-current');
    expect(within(items[0]!).getAllByText('✓').length).toBeGreaterThan(0);
    expect(within(items[1]!).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/v');
    expect(within(items[2]!).getByText('optional')).toBeInTheDocument();
  });

  it('SectionCard is a region labelled by its own heading and keeps the anchor id', () => {
    render(<SectionCard id="anchor" headingId="h-1" title="Partnerships"><p>Body</p></SectionCard>);
    const region = screen.getByRole('region', { name: 'Partnerships' });
    expect(region).toHaveAttribute('id', 'anchor');
    expect(screen.getByRole('heading', { name: 'Partnerships' })).toHaveAttribute('id', 'h-1');
    expect(within(region).getByText('Body')).toBeInTheDocument();
  });

  it('NetworkNav keeps links under their group, drops an empty group and labels the landmark', () => {
    render(
      <NetworkNav
        label="Business Network"
        groups={[
          { id: 'discover', label: 'Discover', items: [{ href: '#d', label: 'Directory' }] },
          { id: 'empty', label: 'Nothing here', items: [] },
          { id: 'manage', label: 'Manage', items: [{ href: '/x', label: 'Settings' }, { href: '/y', label: 'Listings' }] },
        ]}
      />,
    );
    expect(screen.getByRole('navigation', { name: 'Business Network' })).toBeInTheDocument();
    expect(screen.queryByText('Nothing here')).toBeNull();
    const manage = screen.getByRole('group', { name: 'Manage' });
    expect(within(manage).getAllByRole('link').map((a) => a.textContent)).toEqual(['Settings', 'Listings']);
    expect(screen.getByRole('link', { name: 'Directory' })).toHaveAttribute('href', '#d');
  });
});
