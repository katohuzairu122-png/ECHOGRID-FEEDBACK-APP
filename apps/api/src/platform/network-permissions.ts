import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import type { AuthVariables } from '../middleware/authenticate';
import type { PlatformVariables } from '../middleware/require-platform-role';
import { AppError } from '../lib/errors';
import type { PlatformRole } from '../db/schema/users';

/**
 * NETWORK-01 platform authorities. Code-owned (NETWORK-00 section 5), NOT business-scoped roles: only the platform
 * `admin` role holds them, `support` and `billing` hold none, and a business role can never obtain any. Without `network:publish_direct`,
 * publishing still needs TWO distinct admins (author plus two approvers). MEDIA-01A: `network:publish_direct` lets the platform admin who authored a
 * post publish it WITHOUT second approvers, but only after the authoritative screening returns PASS; the database guard re-checks that evidence.
 * MEDIA-01-RBAC-01 (Owner D1, resolved): no ROLE holds `network:publish_direct`, `network:manage_official`, `network:delegate_publisher` or
 * `network:view_publication_audit`. They are resolved per request from the verified platform owner or an active Owner delegation (network-authority.ts)
 * and are never held by a business role, a customer or a cashier. This sync table is only the role-derived base.
 */
export const NETWORK_PLATFORM_PERMISSIONS = [
  'network:author', 'network:moderate', 'network:publish_direct', 'network:manage_official', 'network:delegate_publisher', 'network:view_publication_audit',
] as const;
export type NetworkPlatformPermission = (typeof NETWORK_PLATFORM_PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<PlatformRole, ReadonlySet<NetworkPlatformPermission>> = {
  support: new Set(),
  billing: new Set(),
  // MEDIA-01-RBAC-01 (Owner D1): the administrator ROLE holds ONLY its pre-existing network authorities (draft authoring for the two-approver path, and
  // moderation). Direct publishing, official management, delegation and the publication audit never come from a role: see network-authority.ts.
  admin: new Set<NetworkPlatformPermission>(['network:author', 'network:moderate']),
};

export function platformRoleHasNetworkPermission(role: PlatformRole, permission: NetworkPlatformPermission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}

export function requireNetworkPlatformPermission(permission: NetworkPlatformPermission) {
  return createMiddleware<{ Bindings: Bindings; Variables: AuthVariables & PlatformVariables }>(async (c, next) => {
    if (!platformRoleHasNetworkPermission(c.get('platformRole'), permission)) {
      throw new AppError(`Missing required platform permission: ${permission}.`, 403, 'PLATFORM_PERMISSION_DENIED', {
        requiredPermission: permission,
      });
    }
    await next();
  });
}

/** Allows the request when the actor holds ANY of the listed permissions (used where moderators and direct publishers share an action, e.g. withdraw). */
export function requireAnyNetworkPlatformPermission(...permissions: NetworkPlatformPermission[]) {
  return createMiddleware<{ Bindings: Bindings; Variables: AuthVariables & PlatformVariables }>(async (c, next) => {
    if (!permissions.some((p) => platformRoleHasNetworkPermission(c.get('platformRole'), p))) {
      throw new AppError(`Missing required platform permission: ${permissions.join(' or ')}.`, 403, 'PLATFORM_PERMISSION_DENIED', { requiredPermission: permissions[0] });
    }
    await next();
  });
}
