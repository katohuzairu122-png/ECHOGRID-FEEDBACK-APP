import { Hono, type Context } from 'hono';
import {
  linkFromCustomerSchema,
  linkFromStaffSchema,
  unlinkAccountSchema,
} from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { createDb } from '../db/client';
import { createRepositories } from '../repositories';
import { createDurableObjectPbkdf2Worker } from '../auth/pbkdf2-worker';
import { AuthService } from '../auth/auth.service';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer, staffLoginRateLimit } from '../middleware/rate-limit';
import type { AuditVariables } from '../middleware/audit';
import { CustomerCredentialVerifier } from '../customer-auth/customer-credential-verifier';
import { isCustomerEmailAuthEnabled } from '../customer-auth/customer-email-auth.config';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { IdentityLinkService, type IdentityLinkVerifiers } from './identity-link.service';

/**
 * CX-27: HTTP surface for linking. Two routers because the two sides authenticate differently, but both only ever act on the
 * SIGNED-IN identity from the verified session (never an id from the request) and both require the OTHER account's password.
 * The password-accepting endpoints share the strict staff sign-in rate limit, so a stolen session cannot be used to guess the
 * other account's password faster than signing in would allow.
 */
type Runtime = { service: IdentityLinkService; close: () => Promise<void> };

async function openRuntime(env: Bindings): Promise<Runtime> {
  const { db, close } = await createDb(env.HYPERDRIVE);
  const repos = createRepositories(db);
  const hasher = createDurableObjectPbkdf2Worker(env.PASSWORD_HASHER);
  const staffAuth = new AuthService(repos, { JWT_ACCESS_SECRET: env.JWT_ACCESS_SECRET, JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET }, hasher);
  // Customer linking exists only where customer email sign-in is switched on (it is the only password a customer has).
  const customerAuth = isCustomerEmailAuthEnabled(env) ? new CustomerCredentialVerifier(db, hasher) : null;
  const verify: IdentityLinkVerifiers = {
    staff: (email, password) => staffAuth.verifyCredentials(email, password),
    ownStaff: (userId, password) => staffAuth.verifyOwnPassword(userId, password),
    // When customer email sign-in is not available, no customer can be proven: every attempt is the same generic failure.
    customer: async (email, password) => (customerAuth ? customerAuth.verifyEmailPassword({ email, password }) : null),
    ownCustomer: async (customerId, password) => (customerAuth ? customerAuth.verifyOwnPassword(customerId, password) : false),
  };
  const service = new IdentityLinkService(repos.identityLinks, verify, {
    userEmail: async (userId) => (await repos.users.findById(userId))?.email ?? null,
    customerEmail: async (customerId) => (await repos.customerCredentials.findByCustomerId(customerId))?.loginEmail ?? null,
  });
  return { service, close };
}

async function withRuntime<T>(c: Context, fn: (service: IdentityLinkService) => Promise<T>): Promise<T> {
  const runtime = await openRuntime(c.env as Bindings);
  try {
    return await fn(runtime.service);
  } finally {
    c.executionCtx.waitUntil(runtime.close());
  }
}

export const customerIdentityLinkRoutes = new Hono<{ Bindings: Bindings; Variables: CustomerAuthVariables }>();
customerIdentityLinkRoutes.use('*', customerAuthenticate, rateLimitByCustomer());
customerIdentityLinkRoutes.get('/', async (c) => ok(c, await withRuntime(c, (s) => s.statusForCustomer(c.get('customerId')))));
customerIdentityLinkRoutes.post('/', staffLoginRateLimit(), async (c) => {
  const input = await parseJsonBody(c.req.raw, linkFromCustomerSchema);
  await withRuntime(c, (s) => s.linkFromCustomer({ customerId: c.get('customerId'), ...input }));
  return ok(c, { linked: true });
});
customerIdentityLinkRoutes.post('/unlink', staffLoginRateLimit(), async (c) => {
  const input = await parseJsonBody(c.req.raw, unlinkAccountSchema);
  await withRuntime(c, (s) => s.unlinkFromCustomer({ customerId: c.get('customerId'), currentPassword: input.currentPassword }));
  return ok(c, { linked: false });
});

export const staffIdentityLinkRoutes = new Hono<{ Bindings: Bindings; Variables: AuthVariables & AuditVariables }>();
staffIdentityLinkRoutes.use('*', authenticate);
staffIdentityLinkRoutes.get('/', async (c) => ok(c, await withRuntime(c, (s) => s.statusForUser(c.get('userId')))));
staffIdentityLinkRoutes.post('/', staffLoginRateLimit(), async (c) => {
  const input = await parseJsonBody(c.req.raw, linkFromStaffSchema);
  await withRuntime(c, (s) => s.linkFromStaff({ userId: c.get('userId'), ...input }));
  c.set('auditMetadata', { action: 'identity_link.created', entityType: 'user', entityId: c.get('userId'), details: { via: 'staff_session' } });
  return ok(c, { linked: true });
});
staffIdentityLinkRoutes.post('/unlink', staffLoginRateLimit(), async (c) => {
  const input = await parseJsonBody(c.req.raw, unlinkAccountSchema);
  await withRuntime(c, (s) => s.unlinkFromStaff({ userId: c.get('userId'), currentPassword: input.currentPassword }));
  c.set('auditMetadata', { action: 'identity_link.revoked', entityType: 'user', entityId: c.get('userId'), details: { via: 'staff_session' } });
  return ok(c, { linked: false });
});
