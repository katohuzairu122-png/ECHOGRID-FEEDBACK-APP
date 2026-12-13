import { describe, expect, it } from 'vitest';
import { NETWORK_PLATFORM_PERMISSIONS, platformRoleHasNetworkPermission } from './network-permissions';

describe('Network platform permission matrix', () => {
  const ROLE_BASE = ['network:author', 'network:moderate'];
  it.each(NETWORK_PLATFORM_PERMISSIONS)('%s: only the platform admin role can hold the role-derived base; support and billing hold none', (permission) => {
    expect(platformRoleHasNetworkPermission('admin', permission)).toBe(ROLE_BASE.includes(permission));
    expect(platformRoleHasNetworkPermission('support', permission)).toBe(false);
    expect(platformRoleHasNetworkPermission('billing', permission)).toBe(false);
  });

  it('MEDIA-01A: network:publish_direct is its own code-owned platform permission, never a business, customer or cashier permission', () => {
    expect(NETWORK_PLATFORM_PERMISSIONS).toContain('network:publish_direct');
    expect([...NETWORK_PLATFORM_PERMISSIONS].sort()).toEqual([
      'network:author', 'network:delegate_publisher', 'network:manage_official', 'network:moderate', 'network:publish_direct', 'network:view_publication_audit',
    ]);
  });

  it('SEC-MEDIA-02/05/06 (Owner D1): no role, including administrator, holds direct publishing, official management, delegation or the publication audit', () => {
    for (const p of ['network:publish_direct', 'network:manage_official', 'network:delegate_publisher', 'network:view_publication_audit'] as const) {
      for (const role of ['admin', 'support', 'billing'] as const) expect(platformRoleHasNetworkPermission(role, p)).toBe(false);
    }
  });
});
