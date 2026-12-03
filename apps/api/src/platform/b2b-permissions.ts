import { AppError } from '../lib/errors';
import type { PlatformRole } from '../db/schema/users';
import { createMiddleware } from 'hono/factory';

export const B2B_PLATFORM_PERMISSIONS = ['b2b:manage', 'b2b:moderate'] as const;
export type B2bPlatformPermission = (typeof B2B_PLATFORM_PERMISSIONS)[number];

/** Platform B2B administration is code-owned; business roles cannot grant themselves these capabilities. */
const ROLE_PERMISSIONS: Record<PlatformRole, ReadonlySet<B2bPlatformPermission>> = {
  support: new Set(),
  billing: new Set(),
  admin: new Set(['b2b:manage', 'b2b:moderate']),
};

export function platformRoleHasB2bPermission(
  role: PlatformRole | undefined,
  permission: B2bPlatformPermission,
): boolean {
  return role !== undefined && ROLE_PERMISSIONS[role].has(permission);
}

export function requireB2bPlatformPermission(permission: B2bPlatformPermission) {
  return createMiddleware<{ Variables: { platformRole: PlatformRole } }>(async (c, next) => {
    if (!platformRoleHasB2bPermission(c.get('platformRole'), permission)) {
      throw new AppError(
        'This platform role cannot administer the business network.',
        403,
        'B2B_PLATFORM_PERMISSION_DENIED',
      );
    }
    await next();
  });
}

