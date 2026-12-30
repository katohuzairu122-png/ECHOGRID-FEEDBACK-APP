import { createMiddleware } from 'hono/factory';
import type { Bindings } from '../config/env';
import type { AuthVariables } from './authenticate';
import { acquireReadDb } from './request-db';
import { createRepositories } from '../repositories';
import { assertBusinessIsUsable } from '../rbac/business-access';
import { AppError } from '../lib/errors';

export type TenantVariables = {
  businessId: string;
  branchId?: string;
  businessWideAccess: boolean;
  permissions: Set<string>;
};

/**
 * Header selectors are opaque database IDs, not unbounded user text. The
 * accepted alphabet covers existing UUIDs and legacy fixture IDs while
 * rejecting whitespace, separators, control characters, duplicate-header
 * joins, and oversized selectors before any membership or branch query.
 * This is syntactic input validation, never authorization.
 */
function isSafeTenantSelector(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,255}$/.test(value);
}

/**
 * Resolves which business (and optionally branch) a request operates on and
 * confirms the authenticated user (set by `authenticate`, which must run
 * first) actually has an active grant there.
 *
 * Reads the target from X-Business-Id / X-Branch-Id headers for now. Block 7
 * may switch this to a route param (e.g. /businesses/:businessId/...) once
 * real business-scoped routes are designed -- only the two header-read lines
 * below would need to change.
 *
 * On success, attaches businessId, optional branchId, and the user's
 * effective permission set (business-wide + the given branch, if any) to
 * context for requirePermission to consume.
 */
export const resolveTenantContext = createMiddleware<{
  Bindings: Bindings;
  Variables: AuthVariables & TenantVariables;
}>(async (c, next) => {
  // A cashier-scoped token carries its business (and branch) in signed claims. Those are the proof of context; the
  // headers may only repeat them. A mismatch is refused, so a header can never move a cashier to another tenant.
  const bound = c.get('cashier');
  const headerBusinessId = c.req.header('x-business-id');
  const headerBranchId = c.req.header('x-branch-id') ?? undefined;
  if (bound) {
    if (
      (headerBusinessId !== undefined && headerBusinessId !== bound.businessId) ||
      (headerBranchId !== undefined && headerBranchId !== (bound.branchId ?? undefined))
    ) {
      throw new AppError('This session is bound to a different business or branch.', 403, 'CASHIER_CONTEXT_MISMATCH');
    }
  }
  const businessId = bound ? bound.businessId : headerBusinessId;
  if (!businessId) {
    throw new AppError('Missing X-Business-Id header.', 400, 'MISSING_BUSINESS_CONTEXT');
  }
  if (!isSafeTenantSelector(businessId)) {
    throw new AppError('Invalid X-Business-Id header.', 400, 'INVALID_BUSINESS_CONTEXT');
  }

  const branchId = bound ? (bound.branchId ?? undefined) : headerBranchId;
  if (branchId !== undefined && !isSafeTenantSelector(branchId)) {
    throw new AppError('Invalid X-Branch-Id header.', 400, 'INVALID_BRANCH_CONTEXT');
  }

  const { db, release } = await acquireReadDb(c);
  try {
    const repos = createRepositories(db);

    // TPAS-B: membership, business status, branch scope and effective permissions are read in ONE round trip (they are independent reads),
    // then decided below in exactly the original order, so every refusal happens at the same step with the same error.
    const access = await repos.tenantAccess.resolve(c.get('userId'), businessId, branchId);
    const membership = access.membership;
    if (membership.length === 0) {
      throw new AppError('You do not have access to this business.', 403, 'NOT_A_MEMBER');
    }

    // Order is load-bearing: membership FIRST, then status. Reversed, any
    // authenticated user could tell "this business exists and is suspended"
    // apart from "no such business" for an id they have no relationship
    // with. By running second, this only ever answers a confirmed member.
    // The status of a business the caller is not a member of is read together with the membership but never acted on or reported.
    // See rbac/business-access.ts for what the statuses mean.
    assertBusinessIsUsable(access.businessStatus === undefined ? undefined : { status: access.businessStatus });

    const businessWideAccess = membership.some((grant) => grant.branchId === null);
    if (!businessWideAccess) {
      if (!branchId) {
        throw new AppError(
          'A branch context is required for this role.',
          403,
          'BRANCH_CONTEXT_REQUIRED',
        );
      }
      if (!membership.some((grant) => grant.branchId === branchId)) {
        throw new AppError('You do not have access to this branch.', 403, 'BRANCH_ACCESS_DENIED');
      }
      // A role grant references a branch by id, but the schema cannot express
      // the composite invariant that the branch belongs to the same business.
      // Enforce it here before the branch becomes trusted request context.
    }

    // Even a business-wide role must not supply a branch belonging to a
    // different tenant. Validate every supplied selector before trusting it.
    if (branchId && !access.branchFound) {
      throw new AppError('You do not have access to this branch.', 403, 'BRANCH_ACCESS_DENIED');
    }

    c.set('businessId', businessId);
    if (branchId) c.set('branchId', branchId);
    c.set('businessWideAccess', businessWideAccess);
    c.set('permissions', access.permissionKeys);
  } finally {
    release();
  }

  await next();
});
