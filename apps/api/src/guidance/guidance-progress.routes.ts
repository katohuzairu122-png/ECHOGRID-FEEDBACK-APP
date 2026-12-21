import { Hono } from 'hono';
import { and, eq, sql } from 'drizzle-orm';
import { saveGuidanceProgressSchema, guidanceProgressSchema, type GuidanceProgress, type GuidanceProgressDto } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { createDb, type Db } from '../db/client';
import { customerGuidanceProgress, staffGuidanceProgress } from '../db/schema';
import { authenticate as defaultAuthenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext as defaultResolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { customerAuthenticate as defaultCustomerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';

/**
 * UGS-02: guidance progress that follows the signed-in account across devices.
 *
 * Only the caller's own row is read or written: the staff key is the verified user and the business whose active grant the tenant
 * middleware confirmed; the customer key is the verified customer. Nothing in the body can name another account. Writes are
 * optimistic: a write must name the revision it was based on, and a stale write is refused with the current copy, so two devices
 * merge instead of overwriting each other. An impersonated staff session can read but never write, so an administrator's view
 * never changes the person's progress. Cashier tokens never reach these routes (global cashier route guard).
 */
type SaveResult = GuidanceProgressDto & { saved: boolean };

interface ProgressStore {
  read(db: Db): Promise<GuidanceProgressDto>;
  insert(db: Db, state: GuidanceProgress): Promise<number | null>;
  update(db: Db, state: GuidanceProgress, baseRevision: number): Promise<number | null>;
}

function toDto(row: { state: unknown; revision: number } | undefined): GuidanceProgressDto {
  if (!row) return { state: null, revision: null };
  // A stored copy that no longer matches the contract is treated as absent rather than sent on.
  const parsed = guidanceProgressSchema.safeParse(row.state);
  return parsed.success ? { state: parsed.data, revision: row.revision } : { state: null, revision: row.revision };
}

function staffStore(userId: string, businessId: string): ProgressStore {
  const key = and(eq(staffGuidanceProgress.userId, userId), eq(staffGuidanceProgress.businessId, businessId));
  return {
    async read(db) {
      const [row] = await db.select({ state: staffGuidanceProgress.state, revision: staffGuidanceProgress.revision }).from(staffGuidanceProgress).where(key).limit(1);
      return toDto(row);
    },
    async insert(db, state) {
      const [row] = await db.insert(staffGuidanceProgress).values({ userId, businessId, state }).onConflictDoNothing().returning({ revision: staffGuidanceProgress.revision });
      return row?.revision ?? null;
    },
    async update(db, state, baseRevision) {
      const [row] = await db.update(staffGuidanceProgress)
        .set({ state, revision: sql`${staffGuidanceProgress.revision} + 1`, updatedAt: sql`now()` })
        .where(and(key, eq(staffGuidanceProgress.revision, baseRevision)))
        .returning({ revision: staffGuidanceProgress.revision });
      return row?.revision ?? null;
    },
  };
}

function customerStore(customerId: string): ProgressStore {
  const key = eq(customerGuidanceProgress.customerId, customerId);
  return {
    async read(db) {
      const [row] = await db.select({ state: customerGuidanceProgress.state, revision: customerGuidanceProgress.revision }).from(customerGuidanceProgress).where(key).limit(1);
      return toDto(row);
    },
    async insert(db, state) {
      const [row] = await db.insert(customerGuidanceProgress).values({ customerId, state }).onConflictDoNothing().returning({ revision: customerGuidanceProgress.revision });
      return row?.revision ?? null;
    },
    async update(db, state, baseRevision) {
      const [row] = await db.update(customerGuidanceProgress)
        .set({ state, revision: sql`${customerGuidanceProgress.revision} + 1`, updatedAt: sql`now()` })
        .where(and(key, eq(customerGuidanceProgress.revision, baseRevision)))
        .returning({ revision: customerGuidanceProgress.revision });
      return row?.revision ?? null;
    },
  };
}

export async function saveProgress(db: Db, store: ProgressStore, state: GuidanceProgress, baseRevision: number | null): Promise<SaveResult> {
  const revision = baseRevision === null ? await store.insert(db, state) : await store.update(db, state, baseRevision);
  if (revision !== null) return { saved: true, state, revision };
  return { saved: false, ...(await store.read(db)) };
}

export function createStaffGuidanceProgressRoutes(
  authenticate = defaultAuthenticate,
  resolveTenantContext = defaultResolveTenantContext,
  openDatabase = createDb,
) {
  const routes = new Hono<{ Bindings: Bindings; Variables: AuthVariables & TenantVariables }>();
  routes.use('*', authenticate, resolveTenantContext);

  routes.get('/', async (c) => {
    const { db, close } = await openDatabase(c.env.HYPERDRIVE);
    try {
      return ok(c, await staffStore(c.get('userId'), c.get('businessId')).read(db));
    } finally {
      c.executionCtx.waitUntil(close());
    }
  });

  routes.put('/', async (c) => {
    if (c.get('impersonatedBy')) throw new AppError('Guidance progress cannot be changed while viewing as another person.', 403, 'IMPERSONATION_READ_ONLY');
    const input = await parseJsonBody(c.req.raw, saveGuidanceProgressSchema);
    const { db, close } = await openDatabase(c.env.HYPERDRIVE);
    try {
      return ok(c, await saveProgress(db, staffStore(c.get('userId'), c.get('businessId')), input.state, input.baseRevision));
    } finally {
      c.executionCtx.waitUntil(close());
    }
  });
  return routes;
}

export function createCustomerGuidanceProgressRoutes(customerAuthenticate = defaultCustomerAuthenticate, openDatabase = createDb) {
  const routes = new Hono<{ Bindings: Bindings; Variables: CustomerAuthVariables }>();
  // The read runs with every customer page the layout renders, so it does not spend the per-customer request budget other customer features
  // share (the global API limit still applies); only writes do.
  routes.use('*', customerAuthenticate);

  routes.get('/', async (c) => {
    const { db, close } = await openDatabase(c.env.HYPERDRIVE);
    try {
      return ok(c, await customerStore(c.get('customerId')).read(db));
    } finally {
      c.executionCtx.waitUntil(close());
    }
  });

  routes.put('/', rateLimitByCustomer(), async (c) => {
    const input = await parseJsonBody(c.req.raw, saveGuidanceProgressSchema);
    const { db, close } = await openDatabase(c.env.HYPERDRIVE);
    try {
      return ok(c, await saveProgress(db, customerStore(c.get('customerId')), input.state, input.baseRevision));
    } finally {
      c.executionCtx.waitUntil(close());
    }
  });
  return routes;
}

export const staffGuidanceProgressRoutes = createStaffGuidanceProgressRoutes();
export const customerGuidanceProgressRoutes = createCustomerGuidanceProgressRoutes();
