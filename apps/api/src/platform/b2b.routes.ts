import { Hono } from 'hono';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { requirePlatformRole, type PlatformVariables } from '../middleware/require-platform-role';
import { createDb } from '../db/client';
import {
  auditLog,
  b2bAbuseReports,
  b2bMessages,
  b2bModerationActions,
  b2bParticipations,
  b2bPartnershipEvents,
  b2bPartnerships,
  b2bPartnershipRequests,
  b2bProposals,
  businesses,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { ok } from '../lib/response';
import { parseJsonBody } from '../lib/validate';
import { B2bParticipationService } from '../b2b/b2b-participation.service';
import { B2bResearchService } from '../b2b/b2b-research.service';
import {
  B2bModerationService,
  type B2bPartnershipModerationAction,
} from '../b2b/b2b-moderation.service';
import { B2bCatalogueService, requireCatalogueEnabled, versionSchema } from '../b2b/b2b-catalogue.service';
import { parseListPagination } from '../lib/list-pagination';
import { requireB2bPlatformPermission } from './b2b-permissions';

type Env = { Bindings: Bindings; Variables: AuthVariables & PlatformVariables };

/** Platform oversight reads are purpose-bound; every write remains admin-only. */
export const platformB2bRoutes = new Hono<Env>();
platformB2bRoutes.use('*', authenticate);

const requireOversightRead = requirePlatformRole(['support', 'admin']);
const requireB2bAdmin = requirePlatformRole(['admin']);
type OversightPurpose =
  | 'abuse_report_review'
  | 'participation_oversight'
  | 'partnership_investigation'
  | 'moderation_audit';

function readPurpose(c: { req: { url: string } }, expected: OversightPurpose) {
  const params = new URL(c.req.url).searchParams;
  const purpose = params.get('purpose');
  const details = params.get('purposeDetails')?.trim() ?? '';
  if (purpose !== expected || details.length < 10 || details.length > 500) {
    throw new AppError(
      'A valid access purpose and explanation are required.',
      400,
      'B2B_ACCESS_PURPOSE_INVALID',
    );
  }
  return details;
}

function oversightRole(role: string | undefined): 'support' | 'admin' {
  if (role !== 'support' && role !== 'admin') {
    throw new AppError(
      'Platform oversight access is not authorized.',
      403,
      'PLATFORM_ROLE_FORBIDDEN',
    );
  }
  return role;
}

platformB2bRoutes.get('/catalogue/review', requireB2bAdmin, requireB2bPlatformPermission('b2b:moderate'), async (c) => {
  requireCatalogueEnabled(c.env);
  const page = parseListPagination(new URL(c.req.url).searchParams, 100);
  const limit = page.limit ?? 20;
  const offset = page.offset ?? 0;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = await new B2bCatalogueService(db).listPending(limit + 1, offset);
    c.header('Cache-Control', 'no-store');
    return ok(c, { data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } });
  } finally { c.executionCtx.waitUntil(close()); }
});

platformB2bRoutes.post('/catalogue/:id/review', requireB2bAdmin, requireB2bPlatformPermission('b2b:moderate'), async (c) => {
  requireCatalogueEnabled(c.env);
  const id = c.req.param('id');
  if (!z.uuid().safeParse(id).success) throw new AppError('Commercial listing not found.', 404, 'B2B_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, z.strictObject({
    version: versionSchema, decision: z.enum(['approve', 'reject']), reason: z.string().trim().min(1).max(500),
  }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bCatalogueService(db).moderate(c.get('userId'), id, body.version, body.decision, body.reason);
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally { c.executionCtx.waitUntil(close()); }
});

const b2bTermsDraftSchema = z
  .object({
    version: z.string().min(1).max(64),
    termsText: z.string().min(1).max(100_000),
  })
  .strict();
const b2bTermsReviewSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();

platformB2bRoutes.get('/terms', requireB2bAdmin, requireB2bPlatformPermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new B2bParticipationService(db).listTerms(c.get('userId')));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformB2bRoutes.post('/terms/drafts', requireB2bAdmin, requireB2bPlatformPermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, b2bTermsDraftSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(
      c,
      await new B2bParticipationService(db).createDraft({
        platformAdminId: c.get('userId'),
        version: body.version,
        termsText: body.termsText,
      }),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformB2bRoutes.post('/terms/:version/submit', requireB2bAdmin, requireB2bPlatformPermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(
      c,
      await new B2bParticipationService(db).submitForReview({
        platformAdminId: c.get('userId'),
        version: c.req.param('version'),
      }),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformB2bRoutes.post('/terms/:version/review', requireB2bAdmin, requireB2bPlatformPermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, b2bTermsReviewSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(
      c,
      await new B2bParticipationService(db).reviewTerms({
        platformAdminId: c.get('userId'),
        version: c.req.param('version'),
        decision: body.decision,
        reason: body.reason,
      }),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

const b2bTermsActivationSchema = z
  .object({
    confirmDigest: z.string().regex(/^[a-f0-9]{64}$/),
    supersedesVersion: z.string().min(1).max(64).nullable(),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

/** B2B-ACTIVATION-01: separate, audited activation of an independently approved version. Hidden unless the Owner turns the control on. */
platformB2bRoutes.post('/terms/:version/activate', requireB2bAdmin, requireB2bPlatformPermission('b2b:manage'), async (c) => {
  if (c.env.B2B_TERMS_ACTIVATION_ENABLED !== 'true') {
    throw new AppError('B2B terms activation is not enabled on this deployment.', 404, 'B2B_TERMS_ACTIVATION_DISABLED');
  }
  const body = await parseJsonBody(c.req.raw, b2bTermsActivationSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(
      c,
      await new B2bParticipationService(db).activateTerms({
        platformAdminId: c.get('userId'),
        version: c.req.param('version'),
        confirmDigest: body.confirmDigest,
        supersedesVersion: body.supersedesVersion,
        reason: body.reason,
      }),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/** B2B-ACTIVATION-01: acceptances waiting for platform enrollment (read-only; enrollment itself stays POST /participations/:businessId/enroll). */
platformB2bRoutes.get('/enrollments/pending', requireB2bAdmin, requireB2bPlatformPermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new B2bParticipationService(db).listPendingEnrollments(c.get('userId')));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/** Lets the console show whether the activation step is available, without exposing configuration values. */
platformB2bRoutes.get('/terms/controls', requireB2bAdmin, requireB2bPlatformPermission('b2b:manage'), async (c) => {
  c.header('Cache-Control', 'no-store');
  return ok(c, { activationEnabled: c.env.B2B_TERMS_ACTIVATION_ENABLED === 'true' });
});

const researchRequestSchema = z
  .object({ surveyVersionId: z.string().uuid(), title: z.string().trim().min(1).max(160) })
  .strict();

platformB2bRoutes.post(
  '/research/requests',
  requireB2bAdmin,
  requireB2bPlatformPermission('b2b:manage'),
  async (c) => {
    const body = await parseJsonBody(c.req.raw, researchRequestSchema);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      return ok(
        c,
        await new B2bResearchService(db).createRequest({ ...body, actorUserId: c.get('userId') }),
      );
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

for (const action of ['open', 'close'] as const) {
  platformB2bRoutes.post(
    `/research/requests/:id/${action}`,
    requireB2bAdmin,
    requireB2bPlatformPermission('b2b:manage'),
    async (c) => {
      const requestId = c.req.param('id');
      if (!z.string().uuid().safeParse(requestId).success)
        throw new AppError('Research request not found.', 404, 'B2B_RESEARCH_REQUEST_NOT_FOUND');
      const { db, close } = await createDb(c.env.HYPERDRIVE);
      try {
        return ok(
          c,
          await new B2bResearchService(db).transitionRequest({
            requestId,
            actorUserId: c.get('userId'),
            action,
          }),
        );
      } finally {
        c.executionCtx.waitUntil(close());
      }
    },
  );
}

platformB2bRoutes.post(
  '/research/requests/:id/report',
  requireB2bAdmin,
  requireB2bPlatformPermission('b2b:manage'),
  async (c) => {
    const requestId = c.req.param('id');
    if (!z.string().uuid().safeParse(requestId).success)
      throw new AppError('Research request not found.', 404, 'B2B_RESEARCH_REQUEST_NOT_FOUND');
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      c.header('Cache-Control', 'no-store');
      return ok(
        c,
        await new B2bResearchService(db).releaseReport({
          requestId,
          actorUserId: c.get('userId'),
          env: c.env,
        }),
      );
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

const b2bEnrollmentSchema = z
  .object({
    termsVersion: z.string().min(1).max(64),
    acceptanceRef: z.string().uuid(),
    consentingUserId: z.string().uuid(),
  })
  .strict();
platformB2bRoutes.post(
  '/participations/:businessId/enroll',
  requireB2bAdmin,
  requireB2bPlatformPermission('b2b:manage'),
  async (c) => {
    const body = await parseJsonBody(c.req.raw, b2bEnrollmentSchema);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      return ok(
        c,
        await new B2bParticipationService(db).enroll({
          businessId: c.req.param('businessId'),
          platformAdminId: c.get('userId'),
          ...body,
        }),
      );
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

async function recordOversightRead(
  db: Awaited<ReturnType<typeof createDb>>['db'],
  input: {
    actorUserId: string;
    actorRole: 'support' | 'admin';
    purpose: OversightPurpose;
    details: string;
    resourceType: string;
    resourceId: string | null;
    scope?: Record<string, unknown>;
  },
) {
  await db.insert(auditLog).values({
    businessId: null,
    actorUserId: input.actorUserId,
    action: 'b2b.oversight_accessed',
    entityType: input.resourceType,
    entityId: input.resourceId,
    metadata: {
      actorRole: input.actorRole,
      accessPurpose: input.purpose,
      purposeDetails: input.details,
      resourceIdentity: { type: input.resourceType, id: input.resourceId, ...input.scope },
    },
  });
}

platformB2bRoutes.get('/participations', requireOversightRead, async (c) => {
  const purposeDetails = readPurpose(c, 'participation_oversight');
  const params = new URL(c.req.url).searchParams;
  const rawLimit = params.get('limit');
  const rawOffset = params.get('offset');
  const limit = rawLimit === null ? 50 : Number(rawLimit);
  const offset = rawOffset === null ? 0 : Number(rawOffset);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 10_000
  ) {
    throw new AppError('Invalid pagination.', 400, 'B2B_PAGINATION_INVALID');
  }

  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = await db
      .select({
        businessId: b2bParticipations.businessId,
        businessName: businesses.name,
        businessStatus: businesses.status,
        participationStatus: b2bParticipations.status,
        termsVersionId: b2bParticipations.termsVersionId,
        enrolledAt: b2bParticipations.enrolledAt,
        suspendedAt: b2bParticipations.suspendedAt,
      })
      .from(b2bParticipations)
      .innerJoin(businesses, eq(businesses.id, b2bParticipations.businessId))
      .where(isNull(businesses.deletedAt))
      .orderBy(desc(b2bParticipations.enrolledAt), b2bParticipations.businessId)
      .limit(limit + 1)
      .offset(offset);
    await recordOversightRead(db, {
      actorUserId: c.get('userId'),
      actorRole: oversightRole(c.get('platformRole')),
      purpose: 'participation_oversight',
      details: purposeDetails,
      resourceType: 'b2b_participation_page',
      resourceId: null,
      scope: { limit, offset },
    });
    const hasMore = rows.length > limit;
    const data = rows.slice(0, limit).map((row) => ({
      ...row,
      enrolledAt: row.enrolledAt.toISOString(),
      suspendedAt: row.suspendedAt?.toISOString() ?? null,
      eligible: row.participationStatus === 'active' && row.businessStatus === 'active',
    }));
    c.header('Cache-Control', 'no-store');
    return ok(c, { data, page: { limit, offset, hasMore } });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformB2bRoutes.get('/reports', requireOversightRead, async (c) => {
  const purposeDetails = readPurpose(c, 'abuse_report_review');
  const params = new URL(c.req.url).searchParams;
  const limit = Number(params.get('limit') ?? 50);
  const offset = Number(params.get('offset') ?? 0);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > 10_000
  )
    throw new AppError('Invalid pagination.', 400, 'B2B_PAGINATION_INVALID');
  const status = params.get('status') ?? 'open';
  if (!['open', 'reviewing', 'resolved', 'dismissed', 'all'].includes(status))
    throw new AppError('Invalid report status.', 400, 'B2B_REPORT_STATUS_INVALID');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const where = status === 'all' ? undefined : eq(b2bAbuseReports.status, status);
    const rows = await db
      .select()
      .from(b2bAbuseReports)
      .where(where)
      .orderBy(desc(b2bAbuseReports.createdAt), desc(b2bAbuseReports.id))
      .limit(limit + 1)
      .offset(offset);
    await recordOversightRead(db, {
      actorUserId: c.get('userId'),
      actorRole: oversightRole(c.get('platformRole')),
      purpose: 'abuse_report_review',
      details: purposeDetails,
      resourceType: 'b2b_abuse_report_page',
      resourceId: null,
      scope: { status, limit, offset },
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, {
      data: rows.slice(0, limit),
      page: { limit, offset, hasMore: rows.length > limit },
    });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

platformB2bRoutes.get('/reports/:id', requireOversightRead, async (c) => {
  const purposeDetails = readPurpose(c, 'abuse_report_review');
  const params = new URL(c.req.url).searchParams;
  const limit = Number(params.get('limit') ?? 50);
  const offset = Number(params.get('auditOffset') ?? 0);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(offset) || offset < 0 || offset > 10_000)
    throw new AppError('Invalid pagination.', 400, 'B2B_PAGINATION_INVALID');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const [report] = await db
      .select()
      .from(b2bAbuseReports)
      .where(eq(b2bAbuseReports.id, c.req.param('id')))
      .limit(1);
    if (!report) throw new AppError('Report not found.', 404, 'B2B_REPORT_NOT_FOUND');
    let resource: unknown = null;
    if (report.resourceType === 'message') {
      const [row] = await db
        .select({
          id: b2bMessages.id,
          partnershipId: b2bMessages.partnershipId,
          senderBusinessId: b2bMessages.senderBusinessId,
          body: b2bMessages.body,
          createdAt: b2bMessages.createdAt,
        })
        .from(b2bMessages)
        .innerJoin(b2bPartnerships, eq(b2bPartnerships.id, b2bMessages.partnershipId))
        .where(
          and(
            eq(b2bMessages.id, report.resourceId),
            sql`${report.targetBusinessId} IN (${b2bMessages.senderBusinessId}, ${b2bPartnerships.businessAId}, ${b2bPartnerships.businessBId})`,
          ),
        )
        .limit(1);
      resource = row ?? null;
    } else if (report.resourceType === 'request') {
      const [row] = await db
        .select({
          id: b2bPartnershipRequests.id,
          requesterBusinessId: b2bPartnershipRequests.requesterBusinessId,
          targetBusinessId: b2bPartnershipRequests.targetBusinessId,
          reason: b2bPartnershipRequests.reason,
          status: b2bPartnershipRequests.status,
          createdAt: b2bPartnershipRequests.createdAt,
        })
        .from(b2bPartnershipRequests)
        .where(
          and(
            eq(b2bPartnershipRequests.id, report.resourceId),
            or(
              eq(b2bPartnershipRequests.requesterBusinessId, report.targetBusinessId),
              eq(b2bPartnershipRequests.targetBusinessId, report.targetBusinessId),
            ),
          ),
        )
        .limit(1);
      resource = row ?? null;
    } else if (report.resourceType === 'proposal') {
      const [row] = await db
        .select({
          id: b2bProposals.id,
          partnershipId: b2bProposals.partnershipId,
          proposerBusinessId: b2bProposals.proposerBusinessId,
          title: b2bProposals.title,
          description: b2bProposals.description,
          status: b2bProposals.status,
          createdAt: b2bProposals.createdAt,
        })
        .from(b2bProposals)
        .innerJoin(b2bPartnerships, eq(b2bPartnerships.id, b2bProposals.partnershipId))
        .where(
          and(
            eq(b2bProposals.id, report.resourceId),
            sql`${report.targetBusinessId} IN (${b2bPartnerships.businessAId}, ${b2bPartnerships.businessBId})`,
          ),
        )
        .limit(1);
      resource = row ?? null;
    } else if (report.resourceType === 'partnership') {
      const [row] = await db
        .select({
          id: b2bPartnerships.id,
          businessAId: b2bPartnerships.businessAId,
          businessBId: b2bPartnerships.businessBId,
          status: b2bPartnerships.status,
          createdAt: b2bPartnerships.createdAt,
        })
        .from(b2bPartnerships)
        .where(
          and(
            eq(b2bPartnerships.id, report.resourceId),
            sql`${report.targetBusinessId} IN (${b2bPartnerships.businessAId}, ${b2bPartnerships.businessBId})`,
          ),
        )
        .limit(1);
      resource = row ?? null;
    } else if (report.resourceType === 'business') {
      const [row] = await db
        .select({ id: businesses.id, name: businesses.name, status: businesses.status })
        .from(businesses)
        .where(and(eq(businesses.id, report.targetBusinessId), isNull(businesses.deletedAt)))
        .limit(1);
      resource = row ?? null;
    }
    const auditTrail = await db
      .select({
        actorUserId: auditLog.actorUserId,
        action: auditLog.action,
        metadata: auditLog.metadata,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityType, 'b2b_abuse_report'),
          eq(auditLog.entityId, report.id),
          eq(auditLog.action, 'b2b.report_reviewed'),
        ),
      )
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(limit + 1)
      .offset(offset);
    await recordOversightRead(db, {
      actorUserId: c.get('userId'),
      actorRole: oversightRole(c.get('platformRole')),
      purpose: 'abuse_report_review',
      details: purposeDetails,
      resourceType: 'b2b_abuse_report',
      resourceId: report.id,
      scope: { limit, auditOffset: offset },
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, { report, resource, auditTrail: { data: auditTrail.slice(0, limit), page: { limit, offset, hasMore: auditTrail.length > limit } } });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

const reportReviewSchema = z
  .object({
    status: z.enum(['reviewing', 'resolved', 'dismissed']),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
platformB2bRoutes.post(
  '/reports/:id/review',
  requireB2bAdmin,
  requireB2bPlatformPermission('b2b:moderate'),
  async (c) => {
    const body = await parseJsonBody(c.req.raw, reportReviewSchema);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const [report] = await db
        .select()
        .from(b2bAbuseReports)
        .where(eq(b2bAbuseReports.id, c.req.param('id')))
        .limit(1);
      if (!report) throw new AppError('Report not found.', 404, 'B2B_REPORT_NOT_FOUND');
      if (report.status === 'resolved' || report.status === 'dismissed')
        throw new AppError('This report is already closed.', 409, 'B2B_REPORT_STATE_CONFLICT');
      const result = await db.transaction(async (tx) => {
        const [updated] = await tx
          .update(b2bAbuseReports)
          .set({ status: body.status })
          .where(
            and(
              eq(b2bAbuseReports.id, report.id),
              or(eq(b2bAbuseReports.status, 'open'), eq(b2bAbuseReports.status, 'reviewing')),
            ),
          )
          .returning();
        if (!updated)
          throw new AppError(
            'The report changed before review was saved.',
            409,
            'B2B_REPORT_STATE_CONFLICT',
          );
        await tx.insert(auditLog).values({
          businessId: report.targetBusinessId,
          actorUserId: c.get('userId'),
          action: 'b2b.report_reviewed',
          entityType: 'b2b_abuse_report',
          entityId: report.id,
          metadata: {
            status: body.status,
            reason: body.reason,
            reporterBusinessId: report.reporterBusinessId,
          },
        });
        return updated;
      });
      return ok(c, result);
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

platformB2bRoutes.get('/moderation/actions', requireOversightRead, async (c) => {
  const purposeDetails = readPurpose(c, 'moderation_audit');
  const businessId = c.req.query('businessId');
  if (!businessId || !z.string().uuid().safeParse(businessId).success)
    throw new AppError('A valid businessId is required.', 400, 'B2B_MODERATION_FILTER_INVALID');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await db
      .select()
      .from(b2bModerationActions)
      .where(eq(b2bModerationActions.targetBusinessId, businessId))
      .orderBy(desc(b2bModerationActions.createdAt), desc(b2bModerationActions.id))
      .limit(100);
    await recordOversightRead(db, {
      actorUserId: c.get('userId'),
      actorRole: oversightRole(c.get('platformRole')),
      purpose: 'moderation_audit',
      details: purposeDetails,
      resourceType: 'b2b_moderation_actions',
      resourceId: null,
      scope: { businessId, limit: 100 },
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, { data });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

const moderationReason = z.object({ reason: z.string().trim().min(1).max(1000) }).strict();
platformB2bRoutes.get('/partnerships/:id/history', requireOversightRead, async (c) => {
  const purposeDetails = readPurpose(c, 'partnership_investigation');
  const params = new URL(c.req.url).searchParams;
  const limit = Number(params.get('limit') ?? 50);
  const eventOffset = Number(params.get('eventOffset') ?? 0);
  const moderationOffset = Number(params.get('moderationOffset') ?? 0);
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isInteger(eventOffset) ||
    eventOffset < 0 ||
    eventOffset > 10_000 ||
    !Number.isInteger(moderationOffset) ||
    moderationOffset < 0 ||
    moderationOffset > 10_000
  ) {
    throw new AppError('Invalid pagination.', 400, 'B2B_PAGINATION_INVALID');
  }
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const [partnership] = await db
      .select({
        id: b2bPartnerships.id,
        businessAId: b2bPartnerships.businessAId,
        businessBId: b2bPartnerships.businessBId,
        status: b2bPartnerships.status,
        createdAt: b2bPartnerships.createdAt,
        suspendedAt: b2bPartnerships.suspendedAt,
        terminatedAt: b2bPartnerships.terminatedAt,
      })
      .from(b2bPartnerships)
      .where(eq(b2bPartnerships.id, c.req.param('id')))
      .limit(1);
    if (!partnership)
      throw new AppError('Partnership not found.', 404, 'B2B_PARTNERSHIP_NOT_FOUND');
    const [events, actions] = await Promise.all([
      db
        .select()
        .from(b2bPartnershipEvents)
        .where(eq(b2bPartnershipEvents.partnershipId, partnership.id))
        .orderBy(desc(b2bPartnershipEvents.createdAt), desc(b2bPartnershipEvents.id))
        .limit(limit + 1)
        .offset(eventOffset),
      db
        .select()
        .from(b2bModerationActions)
        .where(eq(b2bModerationActions.partnershipId, partnership.id))
        .orderBy(desc(b2bModerationActions.createdAt), desc(b2bModerationActions.id))
        .limit(limit + 1)
        .offset(moderationOffset),
    ]);
    await recordOversightRead(db, {
      actorUserId: c.get('userId'),
      actorRole: oversightRole(c.get('platformRole')),
      purpose: 'partnership_investigation',
      details: purposeDetails,
      resourceType: 'b2b_partnership',
      resourceId: partnership.id,
      scope: { limit, eventOffset, moderationOffset },
    });
    c.header('Cache-Control', 'private, no-store');
    return ok(c, {
      partnership,
      events: {
        data: events.slice(0, limit),
        page: { limit, offset: eventOffset, hasMore: events.length > limit },
      },
      moderationActions: {
        data: actions.slice(0, limit),
        page: { limit, offset: moderationOffset, hasMore: actions.length > limit },
      },
    });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

const partnershipModerationSchema = z
  .object({
    action: z.enum(['suspend', 'reinstate', 'terminate']),
    reason: z.string().trim().min(1).max(1000),
    relatedReportId: z.string().uuid().optional(),
  })
  .strict();
platformB2bRoutes.post(
  '/partnerships/:id/moderate',
  requireB2bAdmin,
  requireB2bPlatformPermission('b2b:moderate'),
  async (c) => {
    const body = await parseJsonBody(c.req.raw, partnershipModerationSchema);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      return ok(
        c,
        await new B2bModerationService(db).moderatePartnership({
          partnershipId: c.req.param('id'),
          platformAdminId: c.get('userId'),
          action: body.action as B2bPartnershipModerationAction,
          reason: body.reason,
          ...(body.relatedReportId ? { relatedReportId: body.relatedReportId } : {}),
        }),
      );
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

platformB2bRoutes.post(
  '/participations/:businessId/suspend',
  requireB2bAdmin,
  requireB2bPlatformPermission('b2b:moderate'),
  async (c) => {
    const body = await parseJsonBody(c.req.raw, moderationReason);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      return ok(
        c,
        await new B2bParticipationService(db).suspend({
          businessId: c.req.param('businessId'),
          platformAdminId: c.get('userId'),
          reason: body.reason,
        }),
      );
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

platformB2bRoutes.post(
  '/participations/:businessId/reinstate',
  requireB2bAdmin,
  requireB2bPlatformPermission('b2b:moderate'),
  async (c) => {
    const body = await parseJsonBody(c.req.raw, moderationReason);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      return ok(
        c,
        await new B2bParticipationService(db).reinstate({
          businessId: c.req.param('businessId'),
          platformAdminId: c.get('userId'),
          reason: body.reason,
        }),
      );
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

