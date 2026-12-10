import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import type { AuthVariables } from '../middleware/authenticate';
import type { PlatformVariables } from '../middleware/require-platform-role';
import { AppError } from '../lib/errors';
import type { PlatformRole } from '../db/schema/users';

/**
 * LEGAL-CENTER-01 platform authorities. Code-owned like NETWORK_PLATFORM_PERMISSIONS: only the platform `admin` role
 * holds them, `support` and `billing` hold none, and a business role can never obtain them. Separation of duties
 * (the author never approves or publishes) is enforced in the service and again by database constraints.
 */
export const LEGAL_PLATFORM_PERMISSIONS = ['legal:author', 'legal:approve', 'legal:publish'] as const;
export type LegalPlatformPermission = (typeof LEGAL_PLATFORM_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<PlatformRole, ReadonlySet<LegalPlatformPermission>> = {
  support: new Set(),
  billing: new Set(),
  admin: new Set(LEGAL_PLATFORM_PERMISSIONS),
};

export function platformRoleHasLegalPermission(role: PlatformRole, permission: LegalPlatformPermission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function requireLegalPlatformPermission(permission: LegalPlatformPermission) {
  return createMiddleware<{ Bindings: Bindings; Variables: AuthVariables & PlatformVariables }>(async (c, next) => {
    if (!platformRoleHasLegalPermission(c.get('platformRole'), permission)) {
      throw new AppError(`Missing required platform permission: ${permission}.`, 403, 'PLATFORM_PERMISSION_DENIED', {
        requiredPermission: permission,
      });
    }
    await next();
  });
}
