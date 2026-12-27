import { Hono, type Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { z } from 'zod';
import { RESTRICTED_FAMILIES, type RestrictedFamily } from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../../config/env';
import { createDb } from '../../db/client';
import type { Database } from '../../db/client';
import { authenticate, type AuthVariables } from '../../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../../middleware/tenant-context';
import { requirePermission } from '../../middleware/require-permission';
import { requireBusinessWideAccess } from '../../middleware/require-business-wide-access';
import type { AuditVariables } from '../../middleware/audit';
import { parseJsonBody } from '../../lib/validate';
import { ok } from '../../lib/response';
import { AppError } from '../../lib/errors';
import { FamilySettingsService } from './common';
import { ReferralService } from './referral.service';
import { CashbackService } from './cashback.service';
import { MembershipService } from './membership.service';
import { CoalitionService } from './coalition.service';
import { LoyaltyTransitionService } from './transition.service';

type Env = { Bindings: Bindings; Variables: AuthVariables & TenantVariables & AuditVariables };

/**
 * D12-MASTER-R02: HTTP surface of the restricted family runtimes and the transition service. Every path is a generic 404 unless ITS OWN control is exactly "true"
 * (checked before authentication; all five are disabled by default and independent of every other control). Staff with `rewards:manage` write, `loyalty:view`
 * reads, always business-wide; the Owner-only steps (activation, approval, execution, coalition governance) are re-checked against the database in the services.
 * No route moves money, pays out store credit, collects a payment or settles between businesses.
 */
export const CONTROL_KEYS = {
  transitions: 'LOYALTY_TRANSITIONS_ENABLED', referral: 'REFERRAL_LOYALTY_ENABLED', cashback: 'CASHBACK_LOYALTY_ENABLED', subscription: 'SUBSCRIPTION_LOYALTY_ENABLED', coalition: 'COALITION_LOYALTY_ENABLED',
} as const;
export const isFamilyControlEnabled = (env: Bindings, key: keyof typeof CONTROL_KEYS): boolean => (env as unknown as Record<string, string | undefined>)[CONTROL_KEYS[key]] === 'true';

const gated = (key: keyof typeof CONTROL_KEYS) => {
  const router = new Hono<Env>();
  const gate = createMiddleware<{ Bindings: Bindings }>(async (c, next) => { if (!isFamilyControlEnabled(c.env, key)) throw new AppError('Not found.', 404, 'NOT_FOUND'); await next(); });
  router.use('*', gate, authenticate, resolveTenantContext, requireBusinessWideAccess);
  return router;
};
async function withDb<T>(c: Context<Env>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try { return await fn(db); } finally { c.executionCtx.waitUntil(close()); }
}
const uuid = (c: Context<Env>, name: string) => { const p = z.uuid().safeParse(c.req.param(name)); if (!p.success) throw new AppError('Not found.', 404, 'NOT_FOUND'); return p.data; };
const audit = (c: Context<Env>, action: string, entityType: string, entityId: string) => c.set('auditMetadata', { action, entityType, entityId });
const key = z.string().trim().min(8).max(100);
const manage = requirePermission('rewards:manage');
const view = requirePermission('loyalty:view');

// ---- settings (all four families) ----
export const familySettingsRoutes = new Hono<Env>();
familySettingsRoutes.use('*', createMiddleware<{ Bindings: Bindings }>(async (c, next) => {
  const parts = c.req.path.split('/').filter(Boolean);
  const family = parts[parts.indexOf('loyalty-families') + 1] as RestrictedFamily | undefined;
  if (!family || !(RESTRICTED_FAMILIES as readonly string[]).includes(family) || !isFamilyControlEnabled(c.env, family)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
}), authenticate, resolveTenantContext, requireBusinessWideAccess);
const familyOf = (c: Context<Env>) => c.req.param('family') as RestrictedFamily;
familySettingsRoutes.get('/:family', view, (c) => withDb(c, async (db) => ok(c, await new FamilySettingsService(db).get(c.get('businessId'), familyOf(c)))));
familySettingsRoutes.put('/:family', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ config: z.record(z.string(), z.unknown()) }).strict());
  return withDb(c, async (db) => { const row = await new FamilySettingsService(db).save(c.get('businessId'), c.get('userId'), familyOf(c), body.config); audit(c, 'loyalty.family_saved', 'loyalty_family', row.id); return ok(c, row); });
});
familySettingsRoutes.post('/:family/activate', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ accept: z.string().max(100) }).strict());
  return withDb(c, async (db) => { const row = await new FamilySettingsService(db).activate(c.get('businessId'), c.get('userId'), familyOf(c), body.accept); audit(c, 'loyalty.family_activated', 'loyalty_family', row.id); return ok(c, row); });
});
familySettingsRoutes.post('/:family/pause', manage, (c) =>
  withDb(c, async (db) => { const row = await new FamilySettingsService(db).pause(c.get('businessId'), c.get('userId'), familyOf(c)); audit(c, 'loyalty.family_paused', 'loyalty_family', row.id); return ok(c, row); }));

// ---- transitions ----
export const transitionRoutes = gated('transitions');
transitionRoutes.get('/', view, (c) => withDb(c, async (db) => ok(c, await new LoyaltyTransitionService(db).history(c.get('businessId')))));
transitionRoutes.post('/preview', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ toProgramId: z.uuid(), idempotencyKey: key }).strict());
  return withDb(c, async (db) => { const run = await new LoyaltyTransitionService(db).preview(c.get('businessId'), c.get('userId'), body); audit(c, 'loyalty.transition_previewed', 'loyalty_transition', run.id); return ok(c, run, 201); });
});
for (const step of ['approve', 'execute', 'recover'] as const) {
  transitionRoutes.post(`/:id/${step}`, manage, (c) => withDb(c, async (db) => {
    const s = new LoyaltyTransitionService(db); const id = uuid(c, 'id');
    const run = step === 'approve' ? await s.approve(c.get('businessId'), c.get('userId'), id) : step === 'execute' ? await s.execute(c.get('businessId'), c.get('userId'), id) : await s.recover(c.get('businessId'), c.get('userId'), id);
    audit(c, `loyalty.transition_${step}`, 'loyalty_transition', run.id); return ok(c, run);
  }));
}

// ---- referral ----
export const referralRoutes = gated('referral');
referralRoutes.get('/', view, (c) => withDb(c, async (db) => ok(c, await new ReferralService(db).list(c.get('businessId')))));
referralRoutes.post('/invite', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ referrerCustomerId: z.uuid() }).strict());
  return withDb(c, async (db) => { const row = await new ReferralService(db).invite(c.get('businessId'), c.get('userId'), body.referrerCustomerId); audit(c, 'loyalty.referral_invited', 'loyalty_referral', row.id); return ok(c, row, 201); });
});
referralRoutes.post('/attribute', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ code: z.string().regex(/^[A-Z2-9]{10}$/), inviteeCustomerId: z.uuid() }).strict());
  return withDb(c, async (db) => { const row = await new ReferralService(db).attribute(c.get('businessId'), body.code, body.inviteeCustomerId); audit(c, 'loyalty.referral_attributed', 'loyalty_referral', row.id); return ok(c, row); });
});
referralRoutes.post('/:id/qualify', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ purchaseEventId: z.uuid() }).strict());
  return withDb(c, async (db) => { const row = await new ReferralService(db).qualify(c.get('businessId'), uuid(c, 'id'), body.purchaseEventId); audit(c, 'loyalty.referral_qualified', 'loyalty_referral', row.id); return ok(c, row); });
});

// ---- cashback ----
export const cashbackRoutes = gated('cashback');
cashbackRoutes.get('/liability', view, (c) => withDb(c, async (db) => ok(c, await new CashbackService(db).liability(c.get('businessId')))));
cashbackRoutes.get('/balance', view, (c) => withDb(c, async (db) => {
  const customerId = z.uuid().safeParse(c.req.query('customerId')); if (!customerId.success) throw new AppError('customerId is required.', 422, 'VALIDATION_ERROR');
  return ok(c, { balanceMinor: await new CashbackService(db).balance(c.get('businessId'), customerId.data) });
}));
const money = z.number().int().positive().max(100_000_000);
cashbackRoutes.post('/accrue', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ customerId: z.uuid(), purchaseMinor: money, reference: z.string().max(100).optional(), idempotencyKey: key }).strict());
  return withDb(c, async (db) => { const row = await new CashbackService(db).accrue(c.get('businessId'), c.get('userId'), body); if (row) audit(c, 'loyalty.cashback_accrued', 'loyalty_cashback', row.id); return ok(c, row); });
});
cashbackRoutes.post('/redeem', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ customerId: z.uuid(), amountMinor: money, reference: z.string().max(100).optional(), idempotencyKey: key }).strict());
  return withDb(c, async (db) => { const row = await new CashbackService(db).redeem(c.get('businessId'), c.get('userId'), body); audit(c, 'loyalty.cashback_redeemed', 'loyalty_cashback', row.id); return ok(c, row); });
});
cashbackRoutes.post('/reverse', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ entryId: z.uuid(), idempotencyKey: key }).strict());
  return withDb(c, async (db) => { const row = await new CashbackService(db).reverse(c.get('businessId'), c.get('userId'), body); audit(c, 'loyalty.cashback_reversed', 'loyalty_cashback', row.id); return ok(c, row); });
});

// ---- subscription (membership) ----
export const membershipRoutes = gated('subscription');
membershipRoutes.get('/plans', view, (c) => withDb(c, async (db) => ok(c, await new MembershipService(db).listPlans(c.get('businessId')))));
membershipRoutes.post('/plans', manage, async (c) => {
  const body = await c.req.json().catch(() => null);
  return withDb(c, async (db) => { const row = await new MembershipService(db).createPlan(c.get('businessId'), c.get('userId'), body); audit(c, 'loyalty.membership_plan_created', 'loyalty_membership_plan', row.id); return ok(c, row, 201); });
});
membershipRoutes.get('/entitlement', view, (c) => withDb(c, async (db) => {
  const customerId = z.uuid().safeParse(c.req.query('customerId')); if (!customerId.success) throw new AppError('customerId is required.', 422, 'VALIDATION_ERROR');
  return ok(c, await new MembershipService(db).entitlement(c.get('businessId'), customerId.data));
}));
membershipRoutes.post('/', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ planId: z.uuid(), customerId: z.uuid(), idempotencyKey: key }).strict());
  return withDb(c, async (db) => { const row = await new MembershipService(db).start(c.get('businessId'), c.get('userId'), body); audit(c, 'loyalty.membership_started', 'loyalty_membership', row.id); return ok(c, row, 201); });
});
membershipRoutes.post('/expire-due', manage, (c) => withDb(c, async (db) => ok(c, { expired: await new MembershipService(db).expireDue(c.get('businessId')) })));
membershipRoutes.post('/:id/renew', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ idempotencyKey: key }).strict());
  return withDb(c, async (db) => { const row = await new MembershipService(db).renew(c.get('businessId'), { membershipId: uuid(c, 'id'), idempotencyKey: body.idempotencyKey }); audit(c, 'loyalty.membership_renewed', 'loyalty_membership', row.id); return ok(c, row); });
});
membershipRoutes.post('/:id/cancel', manage, (c) => withDb(c, async (db) => { const row = await new MembershipService(db).cancel(c.get('businessId'), uuid(c, 'id')); audit(c, 'loyalty.membership_cancelled', 'loyalty_membership', row.id); return ok(c, row); }));

// ---- coalition ----
export const coalitionRoutes = gated('coalition');
coalitionRoutes.get('/', view, (c) => withDb(c, async (db) => ok(c, await new CoalitionService(db).mine(c.get('businessId')))));
coalitionRoutes.post('/', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ name: z.string().min(1).max(80) }).strict());
  return withDb(c, async (db) => { const row = await new CoalitionService(db).create(c.get('businessId'), c.get('userId'), body.name); audit(c, 'loyalty.coalition_created', 'loyalty_coalition', row.id); return ok(c, row, 201); });
});
coalitionRoutes.post('/:id/invite', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ businessId: z.uuid() }).strict());
  return withDb(c, async (db) => { const row = await new CoalitionService(db).invite(c.get('businessId'), c.get('userId'), uuid(c, 'id'), body.businessId); audit(c, 'loyalty.coalition_invited', 'loyalty_coalition', row.coalitionId); return ok(c, row, 201); });
});
coalitionRoutes.post('/:id/consent', manage, (c) => withDb(c, async (db) => { const row = await new CoalitionService(db).consent(c.get('businessId'), c.get('userId'), uuid(c, 'id')); audit(c, 'loyalty.coalition_consented', 'loyalty_coalition', row.coalitionId); return ok(c, row); }));
coalitionRoutes.post('/:id/withdraw', manage, (c) => withDb(c, async (db) => { const row = await new CoalitionService(db).withdraw(c.get('businessId'), c.get('userId'), uuid(c, 'id')); audit(c, 'loyalty.coalition_withdrawn', 'loyalty_coalition', row.coalitionId); return ok(c, row); }));
coalitionRoutes.put('/:id/shares', manage, async (c) => {
  const body = await c.req.json().catch(() => null);
  return withDb(c, async (db) => { const rows = await new CoalitionService(db).setShares(c.get('businessId'), c.get('userId'), uuid(c, 'id'), body); audit(c, 'loyalty.coalition_shares_set', 'loyalty_coalition', uuid(c, 'id')); return ok(c, rows); });
});
coalitionRoutes.post('/:id/activate', manage, (c) => withDb(c, async (db) => { const row = await new CoalitionService(db).activate(c.get('businessId'), c.get('userId'), uuid(c, 'id')); audit(c, 'loyalty.coalition_activated', 'loyalty_coalition', row.id); return ok(c, row); }));
coalitionRoutes.post('/:id/allocate', manage, async (c) => {
  const body = await parseJsonBody(c.req.raw, z.object({ allocationKey: key, totalMinor: money, currency: z.string().regex(/^[A-Z]{3}$/) }).strict());
  return withDb(c, async (db) => { const rows = await new CoalitionService(db).allocate(c.get('businessId'), c.get('userId'), uuid(c, 'id'), body); audit(c, 'loyalty.coalition_liability_allocated', 'loyalty_coalition', uuid(c, 'id')); return ok(c, rows, 201); });
});
coalitionRoutes.get('/:id/entries', view, (c) => withDb(c, async (db) => ok(c, await new CoalitionService(db).ownEntries(c.get('businessId'), uuid(c, 'id')))));
