import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { isKioskEnabled } from './kiosk-flag';
import { parseCredential } from './kiosk-credential';
import { KioskService, type KioskPrincipal } from './kiosk.service';

const flagGate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  if (!isKioskEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
const pepperOf = (env: Bindings): string => {
  const pepper = env.KIOSK_CREDENTIAL_PEPPER;
  if (!pepper || pepper.length < 32) throw new AppError('Kiosk terminals are not available.', 503, 'KIOSK_NOT_CONFIGURED');
  return pepper;
};

type StaffEnv = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * CONT-16: terminal registration and revocation by staff. A generic 404 unless KIOSK_ENABLED is exactly "true" (before authentication). Needs `cashier:manage`
 * and business-wide access (so a cashier token, which is on no allow-list for these paths, never reaches them). The credential is returned ONCE at registration.
 */
export const kioskTerminalRoutes = new Hono<StaffEnv>();
kioskTerminalRoutes.use('*', flagGate, authenticate, resolveTenantContext);
const registerBody = z.strictObject({ label: z.string().min(1).max(60), branchId: z.uuid() });
const confirmBody = z.strictObject({ confirm: z.literal(true) });
async function withStaffService<T>(c: Context<StaffEnv>, fn: (s: KioskService) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(new KioskService(db as Database)); } finally { c.executionCtx.waitUntil(close()); }
}
const audit = (c: Context<StaffEnv>, action: string, entityId: string) => c.set('auditMetadata', { action, entityType: 'kiosk_terminal', entityId });

kioskTerminalRoutes.get('/', requirePermission('cashier:manage'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  return withStaffService(c, async (s) => ok(c, await s.list(c.get('businessId'))));
});
/**
 * NGMP-06: recent kiosk check-ins for staff ("who just identified at the kiosk"), so a person at the counter can serve them through the existing scan and
 * redemption screens. Read-only and business-wide staff only (a cashier token is on no allow-list for this path). The shared kiosk screen is unchanged and still
 * shows no customer detail. Declared before `/:id/revoke` so it is never read as an id.
 */
kioskTerminalRoutes.get('/checkins', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const branch = z.uuid().optional().safeParse(new URL(c.req.url).searchParams.get('branchId') ?? undefined);
  if (!branch.success) throw new AppError('Invalid branch.', 400, 'VALIDATION_ERROR');
  c.header('Cache-Control', 'private, no-store');
  return withStaffService(c, async (s) => ok(c, { items: await s.recentCheckins(c.get('businessId'), { branchId: branch.data, now: new Date() }) }));
});
kioskTerminalRoutes.post('/', requirePermission('cashier:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, registerBody);
  const pepper = pepperOf(c.env);
  c.header('Cache-Control', 'no-store');
  return withStaffService(c, async (s) => {
    const { terminal, credential } = await s.register(c.get('businessId'), c.get('userId'), body, pepper);
    audit(c, 'kiosk.terminal_registered', terminal.id);
    return ok(c, { terminal, credential, credentialNote: 'Shown once. It cannot be retrieved again; revoke and register a new terminal to rotate.' }, 201);
  });
});
kioskTerminalRoutes.post('/revoke-all', requirePermission('cashier:manage'), requireBusinessWideAccess, async (c) => {
  await parseJsonBody(c.req.raw, confirmBody);
  return withStaffService(c, async (s) => {
    const revoked = await s.revokeAll(c.get('businessId'), c.get('userId'), new Date());
    audit(c, 'kiosk.terminals_revoked_all', c.get('businessId'));
    return ok(c, { revoked });
  });
});
kioskTerminalRoutes.post('/:id/revoke', requirePermission('cashier:manage'), requireBusinessWideAccess, async (c) => {
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await parseJsonBody(c.req.raw, confirmBody);
  return withStaffService(c, async (s) => {
    const row = await s.revoke(c.get('businessId'), id.data, c.get('userId'), new Date());
    audit(c, 'kiosk.terminal_revoked', id.data);
    return ok(c, row);
  });
});

type KioskEnv = { Bindings: Bindings; Variables: { kiosk: KioskPrincipal } };

/**
 * CONT-16: the terminal's own routes. The terminal authenticates with `Authorization: Kiosk <credential>` ONLY; this middleware never produces a user, cashier or
 * customer principal, and no other middleware accepts the Kiosk scheme, so a terminal credential authenticates nothing outside `/kiosk/*`. A revoked terminal is
 * refused on its next request. Every refusal before the handler is the same generic 401.
 */
export const kioskRoutes = new Hono<KioskEnv>();
kioskRoutes.use('*', flagGate, createMiddleware<KioskEnv>(async (c, next) => {
  const deny = () => new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  const parsed = parseCredential(c.req.header('authorization'));
  if (!parsed) throw deny();
  const pepper = pepperOf(c.env);
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    const principal = await new KioskService(db as Database).authenticate(parsed, pepper);
    if (!principal) throw deny();
    // Per-terminal throttle (separate key space from the global per-source limiter).
    const { success } = await c.env.API_RATE_LIMITER.limit({ key: `kiosk:${principal.terminalId}` });
    if (!success) throw new AppError('Too many requests. Please try again shortly.', 429, 'RATE_LIMITED');
    c.set('kiosk', principal);
  } finally {
    c.executionCtx.waitUntil(close());
  }
  await next();
}));
const checkinBody = z.strictObject({ customerQrToken: z.string().min(20).max(2048), nonce: z.string().min(16).max(64) });
kioskRoutes.post('/checkin', async (c) => {
  const body = await parseJsonBody(c.req.raw, checkinBody);
  c.header('Cache-Control', 'no-store');
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return ok(c, await new KioskService(db as Database).checkin(c.get('kiosk'), body, new Date(), { QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET, QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS }), 201);
  } finally {
    c.executionCtx.waitUntil(close());
  }
});
