import { sql } from 'drizzle-orm';
import type { PlatformRole } from '../db/schema/users';

/**
 * PCC-18C (Owner decision D-2 option B). Named platform permissions layered OVER the existing roles (support, billing, admin): this module is the single
 * catalogue and the single resolver. It adds no role and grants nothing by itself. The ten responsibility domains of the directive map as follows:
 *   Platform Owner      -> the owner designation (platform_owner_designations), never a permission
 *   Platform Administration -> the `admin` role
 *   Customer Support / Business Support / Billing / Compliance / Moderation / Security / Technical Operations / Auditor -> the permissions below.
 * Deny by default: a permission is held only through an active, unexpired, unrevoked grant on an ACTIVE platform account. Grants are re-read from the
 * database on every call. No existing route consumes a grant yet, so adopting one in a route is a separate, reviewed change.
 */
export const PLATFORM_PERMISSIONS = [
  'platform:customer_support',
  'platform:business_support',
  'platform:billing_operations',
  'platform:compliance',
  'platform:moderation',
  'platform:security',
  'platform:technical_operations',
  'platform:audit_read',
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number];

export function isPlatformPermission(value: unknown): value is PlatformPermission {
  return typeof value === 'string' && (PLATFORM_PERMISSIONS as readonly string[]).includes(value);
}

/** Roles that may HOLD a grant. A grant on an account without a platform role is meaningless and refused. */
export function roleMayHoldGrant(role: PlatformRole | null | undefined): boolean {
  return role === 'support' || role === 'billing' || role === 'admin';
}

type Q = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** The CURRENT permissions of an account, resolved from the database (never from the token). */
export async function resolvePlatformPermissions(db: Q, userId: string): Promise<ReadonlySet<PlatformPermission>> {
  const rows = (await db.execute(sql`
    select g.permission from platform_staff_grants g join users u on u.id = g.user_id
     where g.user_id = ${userId}::uuid and g.revoked_at is null and (g.expires_at is null or g.expires_at > now())
       and u.status = 'active' and u.platform_role is not null`)).rows as { permission: string }[];
  return new Set(rows.map((r) => r.permission).filter(isPlatformPermission));
}
