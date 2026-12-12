import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { sql } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import type { AuthVariables } from '../middleware/authenticate';
import type { PlatformVariables } from '../middleware/require-platform-role';
import { AppError } from '../lib/errors';
import type { PlatformRole } from '../db/schema/users';
import { NETWORK_PLATFORM_PERMISSIONS, platformRoleHasNetworkPermission, type NetworkPlatformPermission } from './network-permissions';

/**
 * MEDIA-01-RBAC-01 (Owner D1, resolved). Official direct publishing authority belongs ONLY to the verified platform owner and to explicitly delegated
 * publishers. Administrative, moderation, support, technical and billing authority is not editorial authority.
 *
 * The platform owner is the single open row of `platform_owner_designations` (inserted only by the database migrator through the governed runbook; the
 * runtime role is SELECT-only), whose account must STILL be an active platform administrator. A delegation is an Owner-created row in
 * `network_publishing_delegations` that is active, unexpired and held by an active platform staff account. Everything is re-resolved from the database
 * on every request: nothing is read from the token, the client or the environment, so a revocation takes effect on the very next request.
 */
export type NetworkAuthority = {
  userId: string;
  isOwner: boolean;
  delegationId: string | null;
  permissions: ReadonlySet<NetworkPlatformPermission>;
};

type Q = { execute: (q: ReturnType<typeof sql>) => Promise<{ rows: unknown[] }> };

/** What the Owner may hand out. `network:delegate_publisher` is deliberately absent: it can never be delegated. */
export const DELEGABLE_SCOPES = ['author', 'publish_direct', 'manage_official', 'view_audit'] as const;
export type DelegableScope = (typeof DELEGABLE_SCOPES)[number];

export function permissionsFor(role: PlatformRole, isOwner: boolean, delegation: { canAuthor: boolean; canPublishDirect: boolean; canManageOfficial: boolean; canViewAudit: boolean } | null): Set<NetworkPlatformPermission> {
  const out = new Set<NetworkPlatformPermission>(NETWORK_PLATFORM_PERMISSIONS.filter((p) => platformRoleHasNetworkPermission(role, p)));
  if (isOwner) for (const p of NETWORK_PLATFORM_PERMISSIONS) out.add(p);
  if (delegation) {
    if (delegation.canAuthor) out.add('network:author');
    if (delegation.canPublishDirect) out.add('network:publish_direct');
    if (delegation.canManageOfficial) out.add('network:manage_official');
    if (delegation.canViewAudit) out.add('network:view_publication_audit');
  }
  return out;
}

/**
 * Resolves the CURRENT authority of an authenticated account. With `lock`, the owner and delegation rows are read FOR SHARE inside the caller's
 * transaction, so a concurrent revocation (an UPDATE) either commits first, and is seen here, or waits for the publishing transaction to finish.
 */
export async function resolveNetworkAuthority(db: Q, userId: string, role: PlatformRole, opts: { lock?: boolean } = {}): Promise<NetworkAuthority> {
  const lockOwner = opts.lock ? sql`for share of d` : sql``;
  const lockDeleg = opts.lock ? sql`for share of g` : sql``;
  const owner = (await db.execute(sql`
    select 1 from platform_owner_designations d join users u on u.id = d.user_id
     where d.ended_at is null and d.user_id = ${userId}::uuid and u.status = 'active' and u.platform_role = 'admin' ${lockOwner}`)).rows;
  const isOwner = owner.length > 0;
  const rows = (await db.execute(sql`
    select g.id, g.can_author, g.can_publish_direct, g.can_manage_official, g.can_view_audit
      from network_publishing_delegations g join users u on u.id = g.grantee_user_id
     where g.grantee_user_id = ${userId}::uuid and g.status = 'active' and (g.expires_at is null or g.expires_at > now())
       and u.status = 'active' and u.platform_role is not null ${lockDeleg}`)).rows as { id: string; can_author: boolean; can_publish_direct: boolean; can_manage_official: boolean; can_view_audit: boolean }[];
  const g = rows[0];
  const delegation = g ? { canAuthor: g.can_author, canPublishDirect: g.can_publish_direct, canManageOfficial: g.can_manage_official, canViewAudit: g.can_view_audit } : null;
  return { userId, isOwner, delegationId: g?.id ?? null, permissions: permissionsFor(role, isOwner, delegation) };
}

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables & { networkAuthority: NetworkAuthority } };
export type AuthorityResolver = (c: Context<Env>) => Promise<NetworkAuthority>;

/**
 * Per-request, database-resolved authorization for official publishing. Mounted AFTER `requirePlatformRole` (which refuses impersonated sessions and
 * inactive accounts). Allows the request when the account holds ANY of the listed permissions; a refusal is a 403 that the audit middleware records as
 * a security event (`security.authorization_failed`, with the error code and path).
 */
export function networkAuthorityGuard(resolve: AuthorityResolver, ...permissions: NetworkPlatformPermission[]) {
  return createMiddleware<Env>(async (c, next) => {
    const authority = await resolve(c);
    if (!permissions.some((p) => authority.permissions.has(p))) {
      throw new AppError(`Missing required platform permission: ${permissions.join(' or ')}.`, 403, 'PLATFORM_PERMISSION_DENIED', { requiredPermission: permissions[0] });
    }
    c.set('networkAuthority', authority);
    await next();
  });
}
