import { Hono, type Context } from 'hono';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { createRepositories } from '../repositories';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { isUuid } from '../lib/uuid';
import { parseListPagination } from '../lib/list-pagination';
import { toCustomerConsentDto } from './consent-dto';
import { ConsentWithdrawalService } from './consent-withdrawal.service';
import { z } from 'zod';
import { LEGAL_LOCALES } from '../db/schema/legal-documents';
import { LegalAcceptanceService, isLegalAcceptanceEnabled } from '../legal/legal-acceptance.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

export const consentRoutes = new Hono<Env>();
consentRoutes.use('*', customerAuthenticate, rateLimitByCustomer());

async function withDb<T>(c: Context<Env>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(db);
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

consentRoutes.get('/', async (c) => {
  const { limit = 100, offset = 0 } = parseListPagination(new URL(c.req.url).searchParams, 100);
  return withDb(c, async (db) => {
    const rows = await createRepositories(db).consentGrants.listForCustomer(c.get('customerId'), { limit, offset });
    return ok(c, rows.map(toCustomerConsentDto));
  });
});

const grantNotActive = () => new AppError('Active consent grant not found.', 404, 'CONSENT_GRANT_NOT_ACTIVE');

consentRoutes.post('/:id/revoke', async (c) => {
  const grantId: string | undefined = c.req.param('id');
  // A malformed id cannot name a grant: answer as for any grant that is not
  // active, instead of letting the database reject it (a 500).
  if (grantId === undefined || !isUuid(grantId)) throw grantNotActive();
  return withDb(c, async (db) => {
    // Withdrawing the join_loyalty consent also ends that loyalty membership
    // (Split 01); every other purpose is a plain revoke.
    const revoked = await new ConsentWithdrawalService(db).revoke(grantId, c.get('customerId'));
    // DEV-70: a nonexistent, cross-customer, expired or already revoked
    // grant must not be represented as a successful state transition.
    if (!revoked) throw grantNotActive();
    return ok(c, { revoked: true });
  });
});

// ---- LEGAL-CENTER-01D: re-acceptance of the platform Terms / Privacy presentation (inert unless the gate is on and texts are published) ----
const localeQuery = z.enum(LEGAL_LOCALES);
const acceptanceBody = z.object({
  termsVersionId: z.uuid(), privacyVersionId: z.uuid(), marketing: z.boolean().optional(), locale: localeQuery.optional(),
}).strict();

consentRoutes.get('/legal-acceptance', async (c) => {
  const locale = localeQuery.safeParse(c.req.query('locale') ?? 'en');
  if (!locale.success) throw new AppError('Invalid locale.', 422, 'LEGAL_CONTENT_INVALID');
  return withDb(c, async (db) => {
    c.header('Cache-Control', 'no-store');
    return ok(c, await new LegalAcceptanceService(db, { enabled: isLegalAcceptanceEnabled(c.env) }).statusFor(c.get('customerId'), locale.data));
  });
});

consentRoutes.post('/legal-acceptance', async (c) => {
  const body = acceptanceBody.safeParse(await c.req.json().catch(() => null));
  if (!body.success) throw new AppError('Invalid request.', 400, 'VALIDATION_ERROR');
  const locale = body.data.locale ?? 'en';
  return withDb(c, async (db) => {
    const service = new LegalAcceptanceService(db, { enabled: isLegalAcceptanceEnabled(c.env) });
    const validated = await service.validate({ termsVersionId: body.data.termsVersionId, privacyVersionId: body.data.privacyVersionId, marketing: body.data.marketing === true }, locale);
    if (!validated) throw new AppError('Legal acceptance is not active.', 409, 'LEGAL_ACCEPTANCE_INACTIVE');
    await db.transaction((tx) => service.recordInTx(tx, c.get('customerId'), validated, 're_acceptance', new Date()));
    return ok(c, await service.statusFor(c.get('customerId'), locale));
  });
});
