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
import {
  B2bCatalogueService, classification, listingKind, listingSchema, profileSettingsSchema, requireCatalogueEnabled, versionSchema,
} from './b2b-catalogue.service';

import { inquiriesEnabled } from './b2b-engagement-policy';
import { B2bCommercialContactsService, contactSettingsSchema } from './b2b-commercial-contacts';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables };
export const b2bCatalogueRoutes = new Hono<Env>();
// Mounted beneath the existing authenticated, business-wide B2B router.
b2bCatalogueRoutes.use('*', async (c, next) => {
  requireCatalogueEnabled(c.env);
  await next();
});

const filterSchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  kind: listingKind.optional(),
  categoryId: z.uuid().optional(),
  classification: classification.optional(),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  coverage: z.string().trim().min(1).max(80).optional(),
  handle: z.string().regex(/^[A-Za-z0-9_-]{22}$/).optional(),
});
const listingRef = (value: string) => {
  if (!z.uuid().safeParse(value).success) throw new AppError('Commercial listing not found.', 404, 'B2B_NOT_FOUND');
  return value;
};

b2bCatalogueRoutes.get('/search', requirePermission('b2b:view'), async (c) => {
  const params = new URL(c.req.url).searchParams;
  const filters = filterSchema.safeParse(Object.fromEntries(params));
  if (!filters.success) throw new AppError('Invalid catalogue filter.', 400, 'B2B_DISCOVERY_FILTER_INVALID');
  const pagination = parseListPagination(params, 100);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCatalogueService(db).search(c.get('businessId'), {
      ...filters.data, limit: pagination.limit ?? 20, offset: pagination.offset ?? 0,
    }));
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.get('/profile', requirePermission('b2b:view'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCatalogueService(db).profile(c.get('businessId')));
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.put('/profile', requirePermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, profileSettingsSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCatalogueService(db).updateProfile({ businessId: c.get('businessId'), userId: c.get('userId') }, body));
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.get('/listings', requirePermission('b2b:view'), async (c) => {
  const page = parseListPagination(new URL(c.req.url).searchParams, 100);
  const limit = page.limit ?? 20;
  const offset = page.offset ?? 0;
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const rows = await new B2bCatalogueService(db).listMine(c.get('businessId'), limit + 1, offset);
    return ok(c, { data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } });
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.post('/listings', requirePermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, listingSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCatalogueService(db).create({ businessId: c.get('businessId'), userId: c.get('userId') }, body), 201);
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.put('/listings/:id', requirePermission('b2b:manage'), async (c) => {
  const id = listingRef(c.req.param('id'));
  const { version, ...listing } = await parseJsonBody(c.req.raw, listingSchema.extend({ version: versionSchema }));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCatalogueService(db).edit({ businessId: c.get('businessId'), userId: c.get('userId') }, id, version, listing));
  } finally { c.executionCtx.waitUntil(close()); }
});

for (const action of ['submit', 'withdraw', 'archive'] as const) {
  b2bCatalogueRoutes.post(`/listings/:id/${action}`, requirePermission('b2b:manage'), async (c) => {
    const id = listingRef(c.req.param('id'));
    const { version } = await parseJsonBody(c.req.raw, z.strictObject({ version: versionSchema }));
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      return ok(c, await new B2bCatalogueService(db).change({ businessId: c.get('businessId'), userId: c.get('userId') }, id, version, action));
    } finally { c.executionCtx.waitUntil(close()); }
  });
}

b2bCatalogueRoutes.get('/contacts', requirePermission('b2b:manage'), async (c) => {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCommercialContactsService(db, inquiriesEnabled(c.env)).own(c.get('businessId')));
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.put('/contacts', requirePermission('b2b:manage'), async (c) => {
  const body = await parseJsonBody(c.req.raw, contactSettingsSchema);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCommercialContactsService(db, inquiriesEnabled(c.env)).publish(c.get('businessId'), c.get('userId'), body));
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.get('/contacts/:handle', requirePermission('b2b:view'), async (c) => {
  const handle = c.req.param('handle');
  if (!/^[A-Za-z0-9_-]{22}$/.test(handle)) throw new AppError('Commercial contact card not found.', 404, 'B2B_NOT_FOUND');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCommercialContactsService(db, inquiriesEnabled(c.env)).read(c.get('businessId'), handle));
  } finally { c.executionCtx.waitUntil(close()); }
});

b2bCatalogueRoutes.get('/partner-contacts/:id', requirePermission('b2b:message'), async (c) => {
  const id = listingRef(c.req.param('id'));
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new B2bCommercialContactsService(db, inquiriesEnabled(c.env)).readPartner(c.get('businessId'), id));
  } finally { c.executionCtx.waitUntil(close()); }
});
