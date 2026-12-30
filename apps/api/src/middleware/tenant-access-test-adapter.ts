import type { TenantAccess } from '../repositories/tenant-access.repository';

/**
 * Test support only. Middleware tests fake the four reference reads (membership, business, branch, effective permissions); this builds the
 * `tenantAccess.resolve` the middleware now calls from those same fakes, so each test keeps expressing its scenario in the original terms.
 */
export function tenantAccessFromReads(reads: {
  membership: (userId: string, businessId: string) => Promise<{ branchId?: string | null }[]>;
  business: (businessId: string) => Promise<{ status: string } | undefined>;
  branch: (branchId: string, businessId: string) => Promise<unknown>;
  permissions: (userId: string, businessId: string, branchId?: string) => Promise<Set<string>>;
}) {
  return {
    async resolve(userId: string, businessId: string, branchId?: string): Promise<TenantAccess> {
      const membership = (await reads.membership(userId, businessId)).map((grant) => ({ branchId: grant.branchId ?? null }));
      const business = await reads.business(businessId);
      return {
        membership,
        businessStatus: business?.status,
        branchFound: branchId === undefined ? undefined : Boolean(await reads.branch(branchId, businessId)),
        permissionKeys: await reads.permissions(userId, businessId, branchId),
      };
    },
  };
}
