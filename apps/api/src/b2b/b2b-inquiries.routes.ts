import { Hono } from 'hono';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import type { AuthVariables } from '../middleware/authenticate';
import type { TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { AppError } from '../lib/errors';
import { parseJsonBody } from '../lib/validate';
import { parseListPagination } from '../lib/list-pagination';
import { ok } from '../lib/response';
import { B2bInquiriesService } from './b2b-inquiries.service';
import { inquiriesEnabled } from './b2b-engagement-policy';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };
export const b2bInquiryRoutes = new Hono<Env>();
b2bInquiryRoutes.use('*', async (c, next) => {
  if (!inquiriesEnabled(c.env)) throw new AppError('Commercial engagement is unavailable.', 404, 'B2B_NOT_FOUND');
  await next();
});

const messageSchema = z.string().trim().min(1).max(4000);
const reportSchema = z.strictObject({
  reasonCode: z.enum(['spam', 'harassment', 'misrepresentation', 'unauthorized_content', 'other']),
  details: z.string().trim().max(1000).optional(),
});
const idOf = (value: string) => {
  if (!z.uuid().safeParse(value).success) throw new AppError('Commercial conversation not found.', 404, 'B2B_NOT_FOUND');
  return value;
};

b2bInquiryRoutes.get('/preference', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await new B2bInquiriesService(db).preference(c.get('businessId'))); }
  finally { c.executionCtx.waitUntil(close()); }
});
b2bInquiryRoutes.put('/preference', requirePermission('b2b:manage'), async (c) => {
  const { accepting } = await parseJsonBody(c.req.raw, z.strictObject({ accepting: z.boolean() }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await new B2bInquiriesService(db).setPreference({ businessId: c.get('businessId'), userId: c.get('userId') }, accepting)); }
  finally { c.executionCtx.waitUntil(close()); }
});
b2bInquiryRoutes.get('/inbox', requirePermission('b2b:message'), async (c) => {
  const params = new URL(c.req.url).searchParams;
  const { limit = 20, offset = 0 } = parseListPagination(params, 100);
  const direction = z.enum(['incoming', 'outgoing', 'all']).safeParse(params.get('direction') ?? 'all');
  if (!direction.success) throw new AppError('Invalid inbox filter.', 400, 'B2B_DISCOVERY_FILTER_INVALID');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bInquiriesService(db).inbox({ businessId: c.get('businessId'), userId: c.get('userId') }, limit, offset, direction.data));
  } finally { c.executionCtx.waitUntil(close()); }
});
b2bInquiryRoutes.get('/exits', requirePermission('b2b:manage'), async (c) => {
  const { limit = 20, offset = 0 } = parseListPagination(new URL(c.req.url).searchParams, 100);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await new B2bInquiriesService(db).exits({ businessId: c.get('businessId'), userId: c.get('userId') }, limit, offset)); }
  finally { c.executionCtx.waitUntil(close()); }
});
b2bInquiryRoutes.post('/', requirePermission('b2b:message'), async (c) => {
  const input = await parseJsonBody(c.req.raw, z.strictObject({
    handle: z.string().regex(/^[A-Za-z0-9_-]{22}$/), listingId: z.uuid().nullable().optional(), body: messageSchema,
  }));
  const key = c.req.header('Idempotency-Key') ?? '';
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(key)) throw new AppError('An idempotency key is required.', 400, 'B2B_IDEMPOTENCY_REQUIRED');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const row = await new B2bInquiriesService(db).open({ businessId: c.get('businessId'), userId: c.get('userId') }, input.handle, input.listingId ?? null, key, input.body);
    return ok(c, row, row.created ? 201 : 200);
  } finally { c.executionCtx.waitUntil(close()); }
});
b2bInquiryRoutes.get('/:id', requirePermission('b2b:message'), async (c) => {
  const id = idOf(c.req.param('id'));
  const { limit = 50, offset = 0 } = parseListPagination(new URL(c.req.url).searchParams, 100);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await new B2bInquiriesService(db).read({ businessId: c.get('businessId'), userId: c.get('userId') }, id, limit, offset)); }
  finally { c.executionCtx.waitUntil(close()); }
});
b2bInquiryRoutes.post('/:id/read', requirePermission('b2b:message'), async (c) => {
  const id = idOf(c.req.param('id'));
  const { messageIds } = await parseJsonBody(c.req.raw, z.strictObject({ messageIds: z.array(z.uuid()).max(100) }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await new B2bInquiriesService(db).markRead({ businessId: c.get('businessId'), userId: c.get('userId') }, id, messageIds)); }
  finally { c.executionCtx.waitUntil(close()); }
});
b2bInquiryRoutes.post('/:id/reply', requirePermission('b2b:message'), async (c) => {
  const id = idOf(c.req.param('id'));
  const { body } = await parseJsonBody(c.req.raw, z.strictObject({ body: messageSchema }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return ok(c, await new B2bInquiriesService(db).reply({ businessId: c.get('businessId'), userId: c.get('userId') }, id, body), 201); }
  finally { c.executionCtx.waitUntil(close()); }
});
for (const action of ['close', 'block', 'report'] as const) {
  b2bInquiryRoutes.post(`/:id/${action}`, requirePermission('b2b:manage'), async (c) => {
    const id = idOf(c.req.param('id'));
    const body = action === 'report' ? await parseJsonBody(c.req.raw, reportSchema) : null;
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    const actor = { businessId: c.get('businessId'), userId: c.get('userId') };
    const service = new B2bInquiriesService(db);
    try {
      return body ? ok(c, await service.report(actor, id, body.reasonCode, body.details), 201)
        : ok(c, await service.closeOrBlock(actor, id, action === 'block'));
    } finally { c.executionCtx.waitUntil(close()); }
  });
}
