import { Hono } from 'hono';
import { z } from 'zod';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { Bindings } from '../config/env';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import { requirePermission } from '../middleware/require-permission';
import { createDb } from '../db/client';
import { b2bParticipations, businessCategories, businessPublicProfiles, businesses } from '../db/schema';
import { ok } from '../lib/response';
import { parseJsonBody } from '../lib/validate';
import { parseListPagination } from '../lib/list-pagination';
import { AppError } from '../lib/errors';
import { B2bNetworkService } from './b2b-network.service';
import { B2bActivitiesService } from './b2b-activities.service';
import { B2bDiscoveryService } from './b2b-discovery.service';
import { B2bParticipationService } from './b2b-participation.service';
import { B2B_RESEARCH_RESPONSE_CONSENT_VERSION, B2bResearchService } from './b2b-research.service';
import { B2bPartnerMarketingService } from './b2b-partner-marketing.service';
import { assertCounterpartyEntitled, entitledCommercialBusinesses, hasFullDirectoryAccess, requireCommercialCaller, requireCommercialPartnership } from './b2b-commercial-entitlement';
import { readB2bOverview } from './b2b-overview.service';
import { b2bInquiryRoutes } from './b2b-inquiries.routes';
import { inquiriesEnabled, requireNotCommerciallyBlocked } from './b2b-engagement-policy';
import { b2bCatalogueRoutes } from './b2b-catalogue.routes';
import { catalogueEnabled } from './b2b-catalogue.service';
import { previewEntry, previewSearch } from './b2b-preview-allowlist';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };

/**
 * Split 09 participation read surface. This exposes only the caller's own
 * business enrollment state. Participation remains unavailable until the
 * platform has an active terms version and the business has completed the
 * approved acceptance and enrollment flow; this route cannot change state.
 */
export const b2bRoutes = new Hono<Env>();

b2bRoutes.use('*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store');
  await next();
}, authenticate, resolveTenantContext, requireBusinessWideAccess);
b2bRoutes.route('/catalogue', b2bCatalogueRoutes);
b2bRoutes.route('/inquiries', b2bInquiryRoutes);

b2bRoutes.get('/overview', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await readB2bOverview(db, {
      businessId: c.get('businessId'), userId: c.get('userId'),
      catalogue: catalogueEnabled(c.env), inquiries: inquiriesEnabled(c.env),
      canMessage: c.get('permissions').has('b2b:message'),
    }));
  } finally { c.executionCtx.waitUntil(close()); }
});

/**
 * B2B-ACTIVATION-01 (01E): the authoritative business category catalogue for the discovery filters, readable before enrollment
 * so the filter shows real category names (never raw identifiers). Category names only; no business data.
 */
b2bRoutes.get('/categories', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await db
      .select({ id: businessCategories.id, name: businessCategories.name, groupKey: businessCategories.groupKey })
      .from(businessCategories)
      .where(eq(businessCategories.isActive, true))
      .orderBy(asc(businessCategories.sortOrder), asc(businessCategories.name));
    c.header('Cache-Control', 'private, max-age=300');
    return ok(c, { data });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/commercial-access', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, { allowed: await hasFullDirectoryAccess(c.env, db, c.get('businessId')) });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

/** Research invitation preference only. This does not grant access to surveys, responses, or published results. */
b2bRoutes.get('/research/preference', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new B2bResearchService(db).getPreference(c.get('businessId')));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/research/preference/opt-in', requirePermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(
    c.req.raw,
    z.object({ consentVersion: z.string().min(1).max(80) }),
  );
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bResearchService(db).setPreference({
      businessId: c.get('businessId'),
      actorUserId: c.get('userId'),
      optedIn: true,
      consentVersion: body.consentVersion,
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/research/preference/withdraw', requirePermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bResearchService(db).setPreference({
      businessId: c.get('businessId'),
      actorUserId: c.get('userId'),
      optedIn: false,
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

const researchResponseSchema = z
  .object({
    consentVersion: z.literal(B2B_RESEARCH_RESPONSE_CONSENT_VERSION),
    answers: z.record(z.string(), z.unknown()),
  })
  .strict();

b2bRoutes.get('/research/requests', requirePermission('b2b:view'), requireCommercialCaller(), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    c.header('Cache-Control', 'no-store');
    return ok(
      c,
      await new B2bResearchService(db).listAvailableRequests({ businessId: c.get('businessId') }),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/research/requests/:id/responses', requirePermission('b2b:manage'), requireCommercialCaller(), async (c) => {
  const requestId = c.req.param('id');
  if (!z.string().uuid().safeParse(requestId).success)
    throw new AppError('Research request not found.', 404, 'B2B_RESEARCH_REQUEST_NOT_FOUND');
  const body = await parseJsonBody(c.req.raw, researchResponseSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(
      c,
      await new B2bResearchService(db).submitResponse({
        requestId,
        businessId: c.get('businessId'),
        actorUserId: c.get('userId'),
        ...body,
      }),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post(
  '/research/requests/:id/responses/withdraw',
  requirePermission('b2b:manage'),
  async (c) => {
    const requestId = c.req.param('id');
    if (!z.string().uuid().safeParse(requestId).success)
      throw new AppError('Research response not found.', 404, 'B2B_RESEARCH_RESPONSE_NOT_FOUND');
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      return ok(
        c,
        await new B2bResearchService(db).withdrawResponse({
          requestId,
          businessId: c.get('businessId'),
          actorUserId: c.get('userId'),
        }),
      );
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

b2bRoutes.get(
  '/partnerships/:id/marketing-preference',
  requirePermission('b2b:view'),
  async (c) => {
    const partnershipId = c.req.param('id');
    if (!z.string().uuid().safeParse(partnershipId).success) {
      throw new AppError('Partnership not found.', 404, 'B2B_NOT_FOUND');
    }
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const result = await new B2bPartnerMarketingService(db).getPreference(
        partnershipId,
        c.get('businessId'),
      );
      c.header('Cache-Control', 'no-store');
      return ok(c, result);
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

b2bRoutes.post(
  '/partnerships/:id/marketing-preference/opt-in',
  requirePermission('b2b:manage'),
  requireCommercialPartnership(),
  async (c) => {
    const partnershipId = c.req.param('id');
    if (!z.string().uuid().safeParse(partnershipId).success) {
      throw new AppError('Partnership not found.', 404, 'B2B_NOT_FOUND');
    }
    const body = await parseJsonBody(
      c.req.raw,
      z.object({ consentVersion: z.string().min(1).max(80) }),
    );
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const result = await new B2bPartnerMarketingService(db).setPreference({
        partnershipId,
        businessId: c.get('businessId'),
        actorUserId: c.get('userId'),
        optedIn: true,
        consentVersion: body.consentVersion,
      });
      c.header('Cache-Control', 'no-store');
      return ok(c, result);
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

b2bRoutes.post(
  '/partnerships/:id/marketing-preference/withdraw',
  requirePermission('b2b:manage'),
  async (c) => {
    const partnershipId = c.req.param('id');
    if (!z.string().uuid().safeParse(partnershipId).success) {
      throw new AppError('Partnership not found.', 404, 'B2B_NOT_FOUND');
    }
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const result = await new B2bPartnerMarketingService(db).setPreference({
        partnershipId,
        businessId: c.get('businessId'),
        actorUserId: c.get('userId'),
        optedIn: false,
      });
      c.header('Cache-Control', 'no-store');
      return ok(c, result);
    } finally {
      c.executionCtx.waitUntil(close());
    }
  },
);

b2bRoutes.get('/participation', requirePermission('b2b:view'), async (c) => {
  const businessId = c.get('businessId');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const row = await db.query.b2bParticipations.findFirst({
      where: eq(b2bParticipations.businessId, businessId),
    });
    c.header('Cache-Control', 'no-store');
    return ok(
      c,
      row
        ? {
            businessId,
            status: row.status,
            termsVersionId: row.termsVersionId,
            enrolledAt: row.enrolledAt.toISOString(),
            suspendedAt: row.suspendedAt?.toISOString() ?? null,
          }
        : {
            businessId,
            status: 'not_enrolled' as const,
            termsVersionId: null,
            enrolledAt: null,
            suspendedAt: null,
          },
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/participation/withdraw', requirePermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bParticipationService(db).withdraw({
      businessId: c.get('businessId'),
      actorUserId: c.get('userId'),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, {
      businessId: result.businessId,
      status: result.status,
      withdrawnAt: result.withdrawnAt?.toISOString() ?? null,
    });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/participation/terms/current', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const terms = await new B2bParticipationService(db).getCurrentTerms();
    c.header('Cache-Control', 'no-store');
    return ok(c, {
      id: terms.id,
      version: terms.version,
      digest: terms.termsDigest,
      text: terms.termsText,
      effectiveAt: terms.effectiveAt?.toISOString() ?? null,
    });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/participation/terms/accept', requirePermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(
    c.req.raw,
    z.object({ version: z.string().min(1).max(64) }).strict(),
  );
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const receipt = await new B2bParticipationService(db).recordAcceptance({
      businessId: c.get('businessId'),
      authenticatedUserId: c.get('userId'),
      termsVersion: body.version,
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, {
      acceptanceRef: receipt.acceptanceRef,
      version: receipt.termsVersion,
      digest: receipt.termsDigest,
      acceptedAt: receipt.acceptedAt.toISOString(),
      expiresAt: receipt.expiresAt.toISOString(),
    });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/directory', requirePermission('b2b:view'), async (c) => {
  const params = new URL(c.req.url).searchParams;
  const pagination = parseListPagination(params, 100);
  const query = params.get('q')?.trim();
  const categoryId = params.get('categoryId') ?? undefined;
  const city = params.get('city')?.trim() ?? undefined;
  const region = params.get('region')?.trim() ?? undefined;
  const countryCode = params.get('countryCode')?.toUpperCase() ?? undefined;
  if (
    (query && query.length > 80) ||
    (city && city.length > 80) ||
    (region && region.length > 80) ||
    (categoryId && !z.string().uuid().safeParse(categoryId).success) ||
    (countryCode && !/^[A-Z]{2}$/.test(countryCode))
  ) {
    throw new AppError('Invalid business discovery filter.', 400, 'B2B_DISCOVERY_FILTER_INVALID');
  }
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bDiscoveryService(db).search({
      businessId: c.get('businessId'),
      requireCommercialOptIn: catalogueEnabled(c.env),
      limit: pagination.limit ?? 50,
      offset: pagination.offset ?? 0,
      ...(query ? { query } : {}),
      ...(categoryId ? { categoryId } : {}),
      ...(city ? { city } : {}),
      ...(region ? { region } : {}),
      ...(countryCode ? { countryCode } : {}),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, (await hasFullDirectoryAccess(c.env, db, c.get('businessId'))) ? result : previewSearch(result));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/directory/:handle', requirePermission('b2b:view'), async (c) => {
  const handle = c.req.param('handle');
  if (!/^[A-Za-z0-9_-]{22}$/.test(handle))
    throw new AppError('Business profile not found.', 404, 'B2B_NOT_FOUND');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const profile = await new B2bDiscoveryService(db).profile({
      businessId: c.get('businessId'),
      handle,
      requireCommercialOptIn: catalogueEnabled(c.env),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, (await hasFullDirectoryAccess(c.env, db, c.get('businessId'))) ? profile : previewEntry(profile));
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

const requestSchema = z
  .object({
    targetHandle: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    reason: z.string().trim().min(1).max(1000),
  })
  .strict();
const responseSchema = z
  .object({ note: z.string().trim().max(500).nullable().optional() })
  .strict();

b2bRoutes.post('/partnership-requests', requirePermission('b2b:manage'), requireCommercialCaller(), async (c) => {
  const body = await parseJsonBody(c.req.raw, requestSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const [target] = await db
      .select({ businessId: businesses.id })
      .from(businessPublicProfiles)
      .innerJoin(businesses, eq(businesses.id, businessPublicProfiles.businessId))
      .innerJoin(b2bParticipations, eq(b2bParticipations.businessId, businesses.id))
      .where(
        and(
          eq(businessPublicProfiles.profileHandle, body.targetHandle),
          eq(businessPublicProfiles.publicationState, 'published'),
          catalogueEnabled(c.env) ? sql`EXISTS (SELECT 1 FROM b2b_commercial_profiles cp WHERE cp.business_id = ${businesses.id} AND cp.discoverable)` : undefined,
          eq(b2bParticipations.status, 'active'),
          eq(businesses.status, 'active'),
          isNull(businesses.deletedAt),
        ),
      )
      .limit(1);
    if (!target) {
      throw new AppError('Eligible business not found.', 404, 'B2B_NOT_FOUND');
    }
    await assertCounterpartyEntitled(c.env, db, target.businessId);
    if (inquiriesEnabled(c.env)) await requireNotCommerciallyBlocked(db, c.get('businessId'), target.businessId);
    const service = new B2bNetworkService(db, inquiriesEnabled(c.env));
    const request = await service.createRequest({
      requesterBusinessId: c.get('businessId'),
      targetBusinessId: target.businessId,
      actorUserId: c.get('userId'),
      idempotencyKey: c.req.header('Idempotency-Key') ?? '',
      reason: body.reason,
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, request, 201);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

for (const direction of ['incoming', 'outgoing'] as const) {
  b2bRoutes.get(`/partnership-requests/${direction}`, requirePermission('b2b:view'), async (c) => {
    const pagination = parseListPagination(new URL(c.req.url).searchParams, 100);
    const limit = pagination.limit ?? 50;
    const offset = pagination.offset ?? 0;
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const rows = await new B2bNetworkService(db, inquiriesEnabled(c.env)).listRequests(c.get('businessId'), direction, {
        limit: limit + 1,
        offset,
      });
      const hasMore = rows.length > limit;
      const me = c.get('businessId');
      const page = rows.slice(0, limit);
      const allowed = await entitledCommercialBusinesses(db, [me, ...page.flatMap((request) => [request.requesterBusinessId, request.targetBusinessId])]);
      // Keep IDs/status and actionability for rejection/cancellation, without private notes.
      const data = page.map((request) => allowed.has(request.requesterBusinessId) && allowed.has(request.targetBusinessId)
        ? request
        : { ...request, reason: null, responseNote: null });
      c.header('Cache-Control', 'no-store');
      return ok(c, { data, page: { limit, offset, hasMore } });
    } finally {
      c.executionCtx.waitUntil(close());
    }
  });
}

b2bRoutes.post('/partnership-requests/:id/accept', requirePermission('b2b:manage'), requireCommercialCaller(), async (c) => {
  const body = await parseJsonBody(c.req.raw, responseSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bNetworkService(db, inquiriesEnabled(c.env)).respond({
      businessId: c.get('businessId'),
      actorUserId: c.get('userId'),
      requestId: c.req.param('id'),
      outcome: 'accepted',
      ...(body.note === undefined ? {} : { note: body.note }),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/partnership-requests/:id/reject', requirePermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, responseSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bNetworkService(db, inquiriesEnabled(c.env)).respond({
      businessId: c.get('businessId'),
      actorUserId: c.get('userId'),
      requestId: c.req.param('id'),
      outcome: 'rejected',
      ...(body.note === undefined ? {} : { note: body.note }),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, { id: result.request.id, status: result.request.status });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/partnership-requests/:id/cancel', requirePermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bNetworkService(db, inquiriesEnabled(c.env)).cancel({
      businessId: c.get('businessId'),
      actorUserId: c.get('userId'),
      requestId: c.req.param('id'),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, { id: result.id, status: result.status });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/partnerships', requirePermission('b2b:view'), async (c) => {
  const pagination = parseListPagination(new URL(c.req.url).searchParams, 100);
  const limit = pagination.limit ?? 50;
  const offset = pagination.offset ?? 0;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = await new B2bNetworkService(db, inquiriesEnabled(c.env)).listPartnerships(c.get('businessId'), {
      limit: limit + 1,
      offset,
    });
    const hasMore = rows.length > limit;
    c.header('Cache-Control', 'no-store');
    return ok(c, { data: rows.slice(0, limit), page: { limit, offset, hasMore } });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/partnership-requests/:id/history', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await new B2bNetworkService(db, inquiriesEnabled(c.env)).requestHistory(
      c.get('businessId'),
      c.req.param('id'),
    );
    c.header('Cache-Control', 'no-store');
    return ok(c, data);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/partnerships/:id/terminate', requirePermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bNetworkService(db, inquiriesEnabled(c.env)).terminate({
      businessId: c.get('businessId'),
      actorUserId: c.get('userId'),
      partnershipId: c.req.param('id'),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/partnerships/:id/history', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await new B2bNetworkService(db, inquiriesEnabled(c.env)).partnershipHistory(
      c.get('businessId'),
      c.req.param('id'),
    );
    c.header('Cache-Control', 'no-store');
    return ok(c, data);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

const messageSchema = z.object({ body: z.string().trim().min(1).max(4000) }).strict();
const proposalSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(2000),
  })
  .strict();
const reportSchema = z
  .object({
    targetBusinessId: z.string().uuid(),
    resourceType: z.enum(['business', 'request', 'partnership', 'message', 'proposal']),
    resourceId: z.string().uuid(),
    reasonCode: z.enum([
      'spam',
      'harassment',
      'misrepresentation',
      'unauthorized_content',
      'other',
    ]),
    details: z.string().max(1000).nullable().optional(),
  })
  .strict();

b2bRoutes.get('/notifications', requirePermission('b2b:view'), async (c) => {
  const pagination = parseListPagination(new URL(c.req.url).searchParams, 100);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const limit = pagination.limit ?? 50;
    const offset = pagination.offset ?? 0;
    const rows = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).listNotifications(
      c.get('businessId'),
      c.get('userId'),
      limit + 1,
      offset,
    );
    const hasMore = rows.length > limit;
    c.header('Cache-Control', 'no-store');
    return ok(c, { data: rows.slice(0, limit), page: { limit, offset, hasMore } });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/unread', requirePermission('b2b:message'), requireCommercialCaller(), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).unreadMessageCounts(
      c.get('businessId'),
      c.get('userId'),
    );
    c.header('Cache-Control', 'no-store');
    return ok(c, { data });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/notifications/:id/read', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const result = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).markNotificationRead({
      businessId: c.get('businessId'),
      userId: c.get('userId'),
      notificationId: c.req.param('id'),
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, result);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/partnerships/:id/messages', requirePermission('b2b:message'), requireCommercialCaller(), async (c) => {
  const params = new URL(c.req.url).searchParams;
  const pagination = parseListPagination(params, 100);
  const before = params.get('before') ?? undefined;
  const beforeId = params.get('beforeId') ?? undefined;
  if (
    (before && Number.isNaN(Date.parse(before))) ||
    (beforeId && !z.string().uuid().safeParse(beforeId).success) ||
    (beforeId && !before)
  )
    throw new AppError('Invalid message cursor.', 400, 'B2B_CURSOR_INVALID');
  const limit = pagination.limit ?? 50;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const service = new B2bActivitiesService(db, inquiriesEnabled(c.env));
    const rows = await service.listMessages({
      businessId: c.get('businessId'),
      userId: c.get('userId'),
      partnershipId: c.req.param('id'),
      limit,
      probeMore: true,
      ...(before ? { before } : {}),
      ...(beforeId ? { beforeId } : {}),
    });
    const hasMore = rows.length > limit;
    const data = rows.slice(0, limit);
    const lastMessage = data[data.length - 1];
    const nextCursor =
      hasMore && lastMessage
        ? { before: lastMessage.createdAt.toISOString(), beforeId: lastMessage.id }
        : null;
    const unread = await service.unreadMessageCounts(c.get('businessId'), c.get('userId'));
    c.header('Cache-Control', 'no-store');
    return ok(c, { data, unread, page: { limit, hasMore, nextCursor } });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
b2bRoutes.post('/partnerships/:id/messages', requirePermission('b2b:message'), requireCommercialPartnership(), async (c) => {
  const body = await parseJsonBody(c.req.raw, messageSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).sendMessage({
      businessId: c.get('businessId'),
      userId: c.get('userId'),
      partnershipId: c.req.param('id'),
      body: body.body,
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, data, 201);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.get('/partnerships/:id/proposals', requirePermission('b2b:view'), requireCommercialCaller(), async (c) => {
  const pagination = parseListPagination(new URL(c.req.url).searchParams, 100);
  const limit = pagination.limit ?? 20;
  const offset = pagination.offset ?? 0;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).listProposals(
      c.get('businessId'),
      c.req.param('id'),
      limit + 1,
      offset,
    );
    const hasMore = rows.length > limit;
    c.header('Cache-Control', 'no-store');
    return ok(c, { data: rows.slice(0, limit), page: { limit, offset, hasMore } });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
b2bRoutes.get('/partnerships/:id/proposal-exits', requirePermission('b2b:manage'), async (c) => {
  const pagination = parseListPagination(new URL(c.req.url).searchParams, 100);
  const limit = pagination.limit ?? 20;
  const offset = pagination.offset ?? 0;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).listProposalExits(c.get('businessId'), c.req.param('id'), limit + 1, offset);
    return ok(c, { data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/partnerships/:id/proposals', requirePermission('b2b:manage'), requireCommercialPartnership(), async (c) => {
  const body = await parseJsonBody(c.req.raw, proposalSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).createProposal({
      businessId: c.get('businessId'),
      userId: c.get('userId'),
      partnershipId: c.req.param('id'),
      title: body.title,
      description: body.description,
    });
    c.header('Cache-Control', 'no-store');
    return ok(c, data, 201);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/proposals/:id/accept', requirePermission('b2b:manage'), requireCommercialCaller(), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(
      c,
      await new B2bActivitiesService(db, inquiriesEnabled(c.env)).respondProposal({
        businessId: c.get('businessId'),
        userId: c.get('userId'),
        proposalId: c.req.param('id'),
        outcome: 'accepted',
      }),
    );
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/proposals/:id/decline', requirePermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const proposal = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).respondProposal({
        businessId: c.get('businessId'),
        userId: c.get('userId'),
        proposalId: c.req.param('id'),
        outcome: 'declined',
      });
    return ok(c, { id: proposal.id, status: proposal.status });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/proposals/:id/withdraw', requirePermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const proposal = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).withdrawProposal({
        businessId: c.get('businessId'),
        userId: c.get('userId'),
        proposalId: c.req.param('id'),
      });
    return ok(c, { id: proposal.id, status: proposal.status });
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

b2bRoutes.post('/reports', requirePermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, reportSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const data = await new B2bActivitiesService(db, inquiriesEnabled(c.env)).report({
      businessId: c.get('businessId'),
      userId: c.get('userId'),
      targetBusinessId: body.targetBusinessId,
      resourceType: body.resourceType,
      resourceId: body.resourceId,
      reasonCode: body.reasonCode,
      ...(body.details === undefined ? {} : { details: body.details }),
    });
    return ok(c, data, 201);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});

