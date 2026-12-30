// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const m = vi.hoisted(() => ({ access: { known: true, permissions: new Set(['cashier:manage', 'loyalty:programme:configure', 'loyalty:accounts:view', 'settlement:view']) } as { known: boolean; permissions: Set<string> } }));
vi.mock('@/lib/session', () => ({ isImpersonating: async () => false }));
vi.mock('next-intl/server', () => ({ getTranslations: async () => (k: string) => k }));
vi.mock('@/lib/permissions', () => ({
  getMyAccess: async () => m.access,
  canConfigureProgramme: () => true,
  canReversePurchase: () => true,
  classifyWorkspace: () => 'management',
}));
vi.mock('./loyalty-subnav-links', () => ({
  LoyaltySubnavLinks: ({ items }: { items: { href: string; label: string }[] }) => (
    <ul>{items.map((i) => <li key={i.href}><a href={i.href}>{i.label}</a></li>)}</ul>
  ),
}));

import { LoyaltySubnav } from './loyalty-subnav';

describe('Loyalty sub-navigation (OPS-COR-01A)', () => {
  it('no longer carries a cashier management entry, even for someone who can manage cashiers', async () => {
    render(await LoyaltySubnav());
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['sectionOverview', 'sectionProgrammes', 'sectionMembers', 'sectionCardsRewards', 'sectionActivity']);
    expect(screen.getByRole('link', { name: 'sectionMembers' })).toHaveAttribute('href', '/dashboard/loyalty/accounts');
    expect(document.querySelector('a[href*="cashiers"]')).toBeNull();
    expect(screen.queryByRole('link', { name: 'cashiers' })).toBeNull();
  });
});
