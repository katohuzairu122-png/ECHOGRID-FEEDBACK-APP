import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('./actions', () => ({ accessAction: vi.fn(async () => ({})) }));
import { AccessWorkspace, type Delegation } from './access-workspace';

const d = (o: Partial<Delegation>): Delegation => ({ id: '55555555-5555-4555-8555-555555555555', grantee: { userId: 'u', email: 'a@example.test', name: 'Ada' }, scopes: ['author', 'publish_direct'], status: 'active', effectiveStatus: 'active', grantedAt: '2026-12-01T00:00:00Z', expiresAt: null, suspendedAt: null, revokedAt: null, reasonCode: null, auditRef: 'abcdef12-0000-4000-8000-000000000000', ...o });

describe('Official Media Access (MEDIA-01-RBAC-01)', () => {
  it('shows the owner the grant form and each delegation with its true status and only the actions that fit', () => {
    render(<AccessWorkspace isOwner items={[d({}), d({ id: '66666666-6666-4666-8666-666666666666', status: 'suspended', effectiveStatus: 'suspended' }), d({ id: '77777777-7777-4777-8777-777777777777', status: 'revoked', effectiveStatus: 'revoked', revokedAt: '2026-12-02T00:00:00Z' })]} activity={undefined} unavailable={false} />);
    expect(screen.getByRole('button', { name: 'Authorize' })).toBeTruthy();
    expect(screen.getAllByText('Direct publishing', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('button', { name: 'Revoke' })).toHaveLength(2); // the revoked row offers no action
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    expect(screen.getByText('Revoked')).toBeTruthy();
  });
  it('shows an audit reader the activity but no controls, and never any credential field', () => {
    render(<AccessWorkspace isOwner={false} items={[]} activity={{ evidence: [{ id: 'e', created_at: '2026-12-01T00:00:00Z', authority_basis: 'owner', screening_outcome: 'PASS', handle: 'A'.repeat(22) }], audit: [] }} unavailable={false} />);
    expect(screen.queryByRole('button', { name: 'Authorize' })).toBeNull();
    expect(screen.getByText(/direct publication \(owner\)/)).toBeTruthy();
    expect(document.querySelector('input[type=password]')).toBeNull();
  });
});
