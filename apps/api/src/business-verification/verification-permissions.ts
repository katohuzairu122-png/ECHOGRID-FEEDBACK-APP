import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import type { AuthVariables } from '../middleware/authenticate';
import type { PlatformVariables } from '../middleware/require-platform-role';
import { AppError } from '../lib/errors';
import type { PlatformRole } from '../db/schema/users';

/**
 * OD-33: the platform authority to review business verification. Code-owned like `profile:moderate`: only the platform `admin` role holds it, `support`
 * and `billing` hold nothing, and no business role can ever obtain it, so a business can never verify itself. Separation of duties (the reviewer is
 * never a member of the business and never the requester) is enforced in the service where the decision is made.
 */
export const VERIFICATION_PLATFORM_PERMISSIONS = ['verification:review'] as const;
export type VerificationPlatformPermission = (typeof VERIFICATION_PLATFORM_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<PlatformRole, ReadonlySet<VerificationPlatformPermission>> = {
  support: new Set(),
  billing: new Set(),
  admin: new Set(VERIFICATION_PLATFORM_PERMISSIONS),
};

export function platformRoleHasVerificationPermission(role: PlatformRole | undefined, permission: VerificationPlatformPermission): boolean {
  return (role !== undefined && ROLE_PERMISSIONS[role]?.has(permission)) === true;
}

export function requireVerificationPlatformPermission(permission: VerificationPlatformPermission) {
  return createMiddleware<{ Bindings: Bindings; Variables: AuthVariables & PlatformVariables }>(async (c, next) => {
    if (!platformRoleHasVerificationPermission(c.get('platformRole'), permission)) {
      throw new AppError(`Missing required platform permission: ${permission}.`, 403, 'PLATFORM_PERMISSION_DENIED', { requiredPermission: permission });
    }
    await next();
  });
}
