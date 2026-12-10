import { describe, it, expect } from 'vitest';
import { LEGAL_PLATFORM_PERMISSIONS, platformRoleHasLegalPermission } from './legal-permissions';

describe('legal platform permissions (LEGAL-CENTER-01A)', () => {
  it('are held only by the platform admin role', () => {
    for (const permission of LEGAL_PLATFORM_PERMISSIONS) {
      expect(platformRoleHasLegalPermission('admin', permission)).toBe(true);
      expect(platformRoleHasLegalPermission('support', permission)).toBe(false);
      expect(platformRoleHasLegalPermission('billing', permission)).toBe(false);
    }
  });
});
