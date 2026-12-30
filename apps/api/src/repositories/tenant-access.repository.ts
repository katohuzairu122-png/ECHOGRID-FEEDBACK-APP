import { sql } from 'drizzle-orm';
import { branches, businesses, permissions, rolePermissions, roles, userBusinessRoles } from '../db/schema';
import { BaseRepository } from './base.repository';

export interface TenantAccess {
  /** Active grants of the user at the business (only the branch scope is needed to decide access). */
  membership: { branchId: string | null }[];
  /** Status of the live (not deleted) business, or undefined when there is none. */
  businessStatus: string | undefined;
  /** Whether the supplied branch is a live branch of THIS business; undefined when no branch was supplied. */
  branchFound: boolean | undefined;
  /** The effective permission keys for the business and (optionally) branch scope. */
  permissionKeys: Set<string>;
}

/**
 * TPAS-B: everything `resolveTenantContext` decides from, read in ONE round trip instead of four.
 *
 * The four reads are independent of each other, so combining them changes no decision: the caller still evaluates the results in the same
 * order (membership, then business status, then branch scope, then permissions) and refuses at the same step with the same error. The
 * predicates are identical to UserBusinessRoleRepository.listForUserAtBusiness, BusinessRepository.findById, BranchRepository.findById
 * and PermissionRepository.findEffectiveKeys, which stay as the reference implementations. Read-only; every predicate is tenant-scoped.
 */
export class TenantAccessRepository extends BaseRepository {
  async resolve(userId: string, businessId: string, branchId?: string): Promise<TenantAccess> {
    const ubr = userBusinessRoles;
    const scope = branchId
      ? sql`(${ubr.branchId} is null or ${ubr.branchId} = ${branchId})`
      : sql`${ubr.branchId} is null`;
    const result = await this.db.execute<{
      membership: { branchId: string | null }[];
      business_status: string | null;
      branch_found: boolean | null;
      permission_keys: string[];
    }>(sql`
      select
        coalesce((
          select jsonb_agg(jsonb_build_object('branchId', ${ubr.branchId}))
          from ${ubr}
          where ${ubr.userId} = ${userId} and ${ubr.businessId} = ${businessId} and ${ubr.deletedAt} is null
        ), '[]'::jsonb) as membership,
        (select ${businesses.status} from ${businesses} where ${businesses.id} = ${businessId} and ${businesses.isDeleted} = false) as business_status,
        ${branchId
          ? sql`exists(select 1 from ${branches} where ${branches.id} = ${branchId} and ${branches.businessId} = ${businessId} and ${branches.isDeleted} = false)`
          : sql`null::boolean`} as branch_found,
        coalesce((
          select jsonb_agg(distinct ${permissions.key})
          from ${ubr}
          inner join ${roles} on ${roles.id} = ${ubr.roleId}
          inner join ${rolePermissions} on ${rolePermissions.roleId} = ${roles.id}
          inner join ${permissions} on ${permissions.id} = ${rolePermissions.permissionId}
          where ${ubr.userId} = ${userId} and ${ubr.businessId} = ${businessId} and ${ubr.deletedAt} is null
            and ${roles.isDeleted} = false and ${scope}
        ), '[]'::jsonb) as permission_keys
    `);
    const row = result.rows[0]!;
    return {
      membership: row.membership,
      businessStatus: row.business_status ?? undefined,
      branchFound: row.branch_found ?? undefined,
      permissionKeys: new Set(row.permission_keys),
    };
  }
}
