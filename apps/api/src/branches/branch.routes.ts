import { Hono } from 'hono';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories } from '../repositories';
import { deleteBranchEndingSessions } from './branch-deletion';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import {
  requireAuthorizedBranchParam,
  requireBusinessWideAccess,
} from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { createBranchSchema, updateBranchSchema } from '@echo-grid-feedback/shared-types';
import { BranchService } from './branch.service';
import { selectB4BranchReadPath } from './branch-read-runtime-gate';
import { QrCodeService } from '../qr/qr-code.service';

type Env = {
  Bindings: Bindings;
  Variables: AuthVariables & TenantVariables & AuditVariables;
};

export const branchRoutes = new Hono<Env>();

/**
 * Every branch route needs tenant context -- unlike POST /businesses,
 * there is no "bootstrapping" branch action; a branch always belongs to an
 * existing business. All five routes below need the same
 * authenticate -> resolveTenantContext chain, so it's mounted once here
 * rather than repeated per route (business.routes.ts repeats it per-route
 * instead, because its POST / deliberately skips resolveTenantContext --
 * that exception doesn't apply to any branch route).
 */
branchRoutes.use('*', authenticate, resolveTenantContext);

branchRoutes.get('/', requireBusinessWideAccess, requirePermission('branches:view'), async (c) => {
  const url = new URL(c.req.url);
  const limit = Number(url.searchParams.get('limit')) || undefined;
  const offset = Number(url.searchParams.get('offset')) || undefined;

  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const service = new BranchService(createRepositories(db));
    const branches = await service.listBranches(c.get('businessId'), { limit, offset });
    return ok(c, branches);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

branchRoutes.post('/', requireBusinessWideAccess, requirePermission('branches:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, createBranchSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    // One transaction: the creation lock, replay check and insert commit together (ONBOARDING-UX-01).
    const branch = await db.transaction((tx) =>
      new BranchService(createRepositories(tx)).createBranch(c.get('businessId'), body, c.get('userId')),
    );

    c.set('auditMetadata', {
      action: 'branch.created',
      entityType: 'branch',
      entityId: branch.id,
      details: { name: branch.name, slug: branch.slug },
    });

    return ok(c, branch, 201);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

branchRoutes.get('/:id', requireAuthorizedBranchParam(), requirePermission('branches:view'), async (c) => {
  // B4-04: explicit OFF boundary; existing route semantics remain unchanged.
  // Any proposed broker path must be rejected until full independent certification.
  selectB4BranchReadPath();
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const service = new BranchService(createRepositories(db));
    const branch = await service.getBranch(c.req.param('id'), c.get('businessId'));
    return ok(c, branch);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

// BRANCH-PRO-01: use the existing business-wide audit permission, with a narrower branch-only projection.
branchRoutes.get('/:id/administration-history', requireBusinessWideAccess, requireAuthorizedBranchParam(), requirePermission('audit:view'), async (c) => {
  const businessId = c.get('businessId');
  const id = c.req.param('id');
  c.header('Cache-Control', 'private, no-store');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    await new BranchService(repos).getBranch(id, businessId);
    return ok(c, await repos.auditLog.listBranchAdministration(businessId, id));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

branchRoutes.patch('/:id', requireAuthorizedBranchParam(), requirePermission('branches:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, updateBranchSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const service = new BranchService(createRepositories(db));
    const branch = await service.updateBranch(
      c.req.param('id'),
      c.get('businessId'),
      body,
      c.get('userId'),
    );

    c.set('auditMetadata', {
      action: 'branch.updated',
      entityType: 'branch',
      entityId: branch.id,
      details: { fields: Object.keys(body) },
    });

    return ok(c, branch);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

branchRoutes.delete('/:id', requireAuthorizedBranchParam(), requirePermission('branches:manage'), async (c) => {
  const id = c.req.param('id');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    // One transaction: lock the affected users, soft-delete the branch, end the sessions bound to it (SEC-CASHIER-02D-R2).
    await db.transaction((tx) =>
      deleteBranchEndingSessions(createRepositories(tx), id, c.get('businessId'), c.get('userId')),
    );

    c.set('auditMetadata', {
      action: 'branch.deleted',
      entityType: 'branch',
      entityId: id,
    });

    return c.body(null, 204);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/**
 * QR management is nested here (rather than in qr/qr.routes.ts, which owns
 * only the public /qr/:token surface) because these two routes are
 * URL-namespaced under /branches/:id -- route ownership follows URL
 * structure. Response is deliberately {id, token, status} only, no full
 * scannable URL: the web app knows its own base URL already, so building
 * "https://{domain}/feedback/{token}" is a frontend concern, keeping the
 * API from having to know its own frontend's deployed domain.
 */
branchRoutes.get('/:id/qr-code', requireAuthorizedBranchParam(), requirePermission('branches:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    await new BranchService(repos).getBranch(c.req.param('id'), c.get('businessId'));

    const { qrCode, token } = await new QrCodeService(repos, {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).getOrCreateActiveForBranch(c.req.param('id'), c.get('businessId'), c.get('userId'));
    return ok(c, { id: qrCode.id, token, status: qrCode.status });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

branchRoutes.post('/:id/qr-code/regenerate', requireAuthorizedBranchParam(), requirePermission('branches:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const repos = createRepositories(db);
    await new BranchService(repos).getBranch(c.req.param('id'), c.get('businessId'));

    const { qrCode, token } = await new QrCodeService(repos, {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).regenerate(c.req.param('id'), c.get('businessId'), c.get('userId'));

    c.set('auditMetadata', {
      action: 'qr_code.regenerated',
      entityType: 'qr_code',
      entityId: qrCode.id,
      details: { branchId: c.req.param('id') },
    });

    return ok(c, { id: qrCode.id, token, status: qrCode.status });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
