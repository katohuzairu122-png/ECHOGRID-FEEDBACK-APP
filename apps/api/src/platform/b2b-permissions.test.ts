import { describe, expect, it } from 'vitest';
import { B2B_PLATFORM_PERMISSIONS, platformRoleHasB2bPermission } from './b2b-permissions';

describe('B2B platform permission model', () => {
  it('defines platform administration separately from business permissions', () => {
    expect(B2B_PLATFORM_PERMISSIONS).toEqual(['b2b:manage', 'b2b:moderate']);
  });

  it('grants moderation only to platform admins', () => {
    expect(platformRoleHasB2bPermission('admin', 'b2b:moderate')).toBe(true);
    expect(platformRoleHasB2bPermission('support', 'b2b:moderate')).toBe(false);
    expect(platformRoleHasB2bPermission('billing', 'b2b:moderate')).toBe(false);
    expect(platformRoleHasB2bPermission(undefined, 'b2b:moderate')).toBe(false);
  });

  it('grants terms administration only to platform admins', () => {
    expect(platformRoleHasB2bPermission('admin', 'b2b:manage')).toBe(true);
    expect(platformRoleHasB2bPermission('support', 'b2b:manage')).toBe(false);
    expect(platformRoleHasB2bPermission('billing', 'b2b:manage')).toBe(false);
    expect(platformRoleHasB2bPermission(undefined, 'b2b:manage')).toBe(false);
  });
});

