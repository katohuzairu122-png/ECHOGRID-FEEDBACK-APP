import { describe, expect, it } from 'vitest';
import { NETWORK_PLATFORM_PERMISSIONS, platformRoleHasNetworkPermission } from './network-permissions';

describe('Network platform permission matrix', () => {
  it.each(NETWORK_PLATFORM_PERMISSIONS)('only the platform admin holds %s', (permission) => {
    expect(platformRoleHasNetworkPermission('admin', permission)).toBe(true);
    expect(platformRoleHasNetworkPermission('support', permission)).toBe(false);
    expect(platformRoleHasNetworkPermission('billing', permission)).toBe(false);
  });

  it('MEDIA-01A: network:publish_direct is its own code-owned platform permission, never a business, customer or cashier permission', () => {
    expect(NETWORK_PLATFORM_PERMISSIONS).toContain('network:publish_direct');
    expect([...NETWORK_PLATFORM_PERMISSIONS].sort()).toEqual(['network:author', 'network:moderate', 'network:publish_direct']);
  });
});
