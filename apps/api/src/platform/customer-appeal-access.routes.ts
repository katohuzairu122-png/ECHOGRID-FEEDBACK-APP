import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { requestOtpSchema, verifyOtpSchema } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories } from '../repositories';
import { createDurableObjectPbkdf2Worker } from '../auth/pbkdf2-worker';
import { CustomerAuthError, CustomerAuthService } from '../customer-auth/customer-auth.service';
import { createSmsService } from '../customer-auth/sms.service';
import { TwilioVerifyService } from '../customer-auth/twilio-verify.service';
import { signCustomerAppealAccessToken, verifyCustomerAppealAccessToken, CUSTOMER_APPEAL_ACCESS_TOKEN_TTL_SECONDS } from '../customer-auth/customer-jwt';
import type { CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimit, rateLimitByCustomer } from '../middleware/rate-limit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { listOwnSanctions, submitSanctionAppeal, submitSanctionAppealSchema } from './customer-appeals.service';
import { appealMessageSchema, listAppealMessages, postCustomerAppealMessage, requireRestrictedCustomer } from './customer-appeal-access.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

/**
 * MASTER-03E: restricted appeals access for a suspended or banned customer. Fail-closed 404 unless CUSTOMER_APPEALS_ENABLED is exactly "true".
 * Identity is proven with the same phone one-time code as ordinary sign-in; the credential it yields is appeal-only (see customer-jwt.ts) and is
 * accepted by nothing but the routes below. An active customer, an unknown number and a wrong code all answer the same generic 401 (no account probing).
 */
const generic = () => new CustomerAuthError('Code is invalid or has expired.', 'OTP_INVALID');

async function phoneKey(request: Request): Promise<string> {
  const body = (await request.json().catch(() => ({}))) as { phone?: unknown };
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  return phone ? `appeal-phone:${phone}` : 'appeal-phone:invalid';
}

function twilio(c: Context<Env>): TwilioVerifyService {
  return new TwilioVerifyService({ accountSid: c.env.TWILIO_ACCOUNT_SID, authToken: c.env.TWILIO_AUTH_TOKEN, serviceSid: c.env.TWILIO_VERIFY_SERVICE_SID });
}

function appealAuthenticate() {
  return createMiddleware<Env>(async (c, next) => {
    const header = c.req.header('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null;
    if (!token) throw new AppError('Missing or malformed Authorization header.', 401, 'UNAUTHENTICATED');
    let sub: string;
    try { sub = (await verifyCustomerAppealAccessToken(token, c.env.CUSTOMER_JWT_SECRET)).sub; } catch { throw new AppError('Invalid or expired access token.', 401, 'UNAUTHENTICATED'); }
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { await requireRestrictedCustomer(db, sub); } finally { c.executionCtx.waitUntil(close()); }
    c.set('customerId', sub);
    await next();
  });
}

export function createCustomerAppealAccessRoutes() {
  const r = new Hono<Env>();
  r.use('*', async (c, next) => {
    if (c.env.CUSTOMER_APPEALS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
    c.header('Cache-Control', 'private, no-store');
    await next();
  });

  r.post('/otp/request', rateLimit('OTP_RATE_LIMITER', phoneKey), async (c) => {
    const body = await parseJsonBody(c.req.raw, requestOtpSchema);
    if (c.env.ENVIRONMENT === 'production') {
      await twilio(c).request(body.phone);
    } else {
      const { db, close } = await createDb(c.env.HYPERDRIVE);
      try {
        const sms = createSmsService(c.env.ENVIRONMENT, { accountSid: c.env.TWILIO_ACCOUNT_SID, authToken: c.env.TWILIO_AUTH_TOKEN, fromNumber: c.env.TWILIO_FROM_NUMBER });
        await new CustomerAuthService(createRepositories(db), sms, { CUSTOMER_JWT_SECRET: c.env.CUSTOMER_JWT_SECRET }, createDurableObjectPbkdf2Worker(c.env.PASSWORD_HASHER)).requestOtp(body.phone);
      } finally { c.executionCtx.waitUntil(close()); }
    }
    return c.body(null, 204);
  });

  r.post('/otp/verify', rateLimit('OTP_RATE_LIMITER', phoneKey), async (c) => {
    const body = await parseJsonBody(c.req.raw, verifyOtpSchema);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const repos = createRepositories(db);
      if (c.env.ENVIRONMENT === 'production') {
        if (!(await twilio(c).check(body.phone, body.code))) throw generic();
      } else {
        const sms = createSmsService(c.env.ENVIRONMENT, { accountSid: c.env.TWILIO_ACCOUNT_SID, authToken: c.env.TWILIO_AUTH_TOKEN, fromNumber: c.env.TWILIO_FROM_NUMBER });
        await new CustomerAuthService(repos, sms, { CUSTOMER_JWT_SECRET: c.env.CUSTOMER_JWT_SECRET }, createDurableObjectPbkdf2Worker(c.env.PASSWORD_HASHER)).consumeOtp(body.phone, body.code);
      }
      const customer = await repos.customers.findVerifiedByPhone(body.phone);
      if (!customer || (customer.status !== 'suspended' && customer.status !== 'banned')) throw generic();
      await repos.auditLog.record({ actorUserId: null, action: 'customer.appeal_access_granted', entityType: 'customer', entityId: customer.id, metadata: { status: customer.status } });
      const accessToken = await signCustomerAppealAccessToken(customer.id, c.env.CUSTOMER_JWT_SECRET);
      return ok(c, { accessToken, expiresInSeconds: CUSTOMER_APPEAL_ACCESS_TOKEN_TTL_SECONDS, status: customer.status });
    } finally { c.executionCtx.waitUntil(close()); }
  });

  const authed = new Hono<Env>();
  authed.use('*', appealAuthenticate(), rateLimitByCustomer());
  authed.get('/me', async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      const me = await requireRestrictedCustomer(db, c.get('customerId'));
      return ok(c, { status: me.status, sanctions: await listOwnSanctions(db, me.id) });
    } finally { c.executionCtx.waitUntil(close()); }
  });
  authed.post('/appeals', async (c) => {
    const body = await parseJsonBody(c.req.raw, submitSanctionAppealSchema);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { return ok(c, await submitSanctionAppeal(db, c.get('customerId'), body), 201); } finally { c.executionCtx.waitUntil(close()); }
  });
  authed.get('/appeals/:id/messages', async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { return ok(c, await listAppealMessages(db, c.get('customerId'), c.req.param('id'))); } finally { c.executionCtx.waitUntil(close()); }
  });
  authed.post('/appeals/:id/messages', async (c) => {
    const body = await parseJsonBody(c.req.raw, appealMessageSchema);
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try { return ok(c, await postCustomerAppealMessage(db, c.get('customerId'), c.req.param('id'), body), 201); } finally { c.executionCtx.waitUntil(close()); }
  });
  /** The credential is stateless and 30 minutes long; sign-out is recorded and the client discards it. */
  authed.post('/logout', async (c) => {
    const { db, close } = await createDb(c.env.HYPERDRIVE);
    try {
      await createRepositories(db).auditLog.record({ actorUserId: null, action: 'customer.appeal_access_signed_out', entityType: 'customer', entityId: c.get('customerId') });
    } finally { c.executionCtx.waitUntil(close()); }
    return c.body(null, 204);
  });
  r.route('/', authed);
  return r;
}
export const customerAppealAccessRoutes = createCustomerAppealAccessRoutes();
