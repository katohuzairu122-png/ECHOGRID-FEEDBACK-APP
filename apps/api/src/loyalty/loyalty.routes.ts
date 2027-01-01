import { prepareRedemptionAvailability, programmeRedemptionSchedule, redemptionSchedulingEnabled, redemptionScopeSchema, saveProgrammeRedemptionSchedule } from './redemption-schedule.service';
import { evaluateRedemptionSchedule, redemptionScheduleSchema } from './redemption-schedule';
import { eq } from 'drizzle-orm';
import { businesses } from '../db/schema/businesses';
import { verifyCustomerLookupToken } from './customer-lookup-token';
import { TcsaService } from '../campaigns/tcsa/tcsa.service';
import { isTcsaEnabled } from '../campaigns/tcsa/tcsa.flag';
import { Hono, type Context } from 'hono';
import {
  recordPurchaseSchema,
  adjustPointsSchema,
  createTierSchema,
  updateTierSchema,
  createRewardSchema,
  updateRewardSchema,
  updateLoyaltySettingsSchema,
  resolveCustomerQrSchema,
  lookupCustomerSchema,
  lookupCandidatesSchema,
  resolveCandidateSchema,
  lookupPurchaseSchema,
  purchasePreviewSchema,
  starterSetupSchema,
  STARTER_COST_ACCEPTANCE_VERSION,
} from '@echo-grid-feedback/shared-types';
import type { Bindings } from '../config/env';
import { acquireReadDb } from '../middleware/request-db';
import { createDb, type Database } from '../db/client';
import type { LoyaltyPurchaseChannel } from '../db/schema/loyalty-purchase-events';
import type { CashierSessionBinding } from '../cashier-sessions/session-binding';
import { createRepositories, type LoyaltySettings } from '../repositories';
import { authenticate, type AuthVariables } from '../middleware/authenticate';
import { resolveTenantContext, type TenantVariables } from '../middleware/tenant-context';
import { requirePermission } from '../middleware/require-permission';
import { requireBusinessWideAccess } from '../middleware/require-business-wide-access';
import type { AuditVariables } from '../middleware/audit';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { runInBackground } from '../lib/background-db';
import { LoyaltyAccountService } from './loyalty-account.service';
import { readLoyaltyOverview } from './loyalty-overview.service';
import { listTemplates } from './templates/programme-templates';
import { LoyaltyTierService } from './loyalty-tier.service';
import { LoyaltyRewardService } from './loyalty-reward.service';
import { accountReportSchema, listAccountReports, submitAccountReport } from './account-report.service';
import { businessAccountRewards } from './customer-reward-wallet.service';
import { LoyaltyRedemptionService } from './loyalty-redemption.service';
import { NotificationService } from '../notifications/notification.service';
import { syncRewardNotifications } from './reward-notifications.service';
import { LoyaltyActionResolver } from './loyalty-action-resolver';
import { LoyaltyProgramService, resolveActiveProgramme } from './programs/program.service';
import { StarterLoyaltyService } from './programs/starter-loyalty.service';
import { isLoyaltyTransitionsEnabled } from './programs/transition-flag';
import { StaffMfaService, TRANSITION_MFA_ACTION } from '../staff-mfa/staff-mfa.service';
import { createDurableObjectPbkdf2Worker } from '../auth/pbkdf2-worker';
import { ManagedCashierService } from '../cashier-accounts/managed-cashier.service';
import { adminReauthRateLimit } from '../middleware/rate-limit';
import { createMiddleware } from 'hono/factory';
import { isCardDesignsEnabled } from './card-design/card-design-flag';
import { publishedCashierCardAsset, publishedFace, readyImageSlots } from './programs/programme-card.service';
import { isCashierCardMediaSlot } from './programs/programme-media';
import { isBusinessAssetsEnabled } from '../assets/business-asset-flag';
import { IMAGE_TYPES } from '../assets/image-validation';
import { R2AssetStore } from '../assets/r2-asset-store';
import { listAvailableEntitlements, redeemAccountEntitlement } from './programs/entitlement.service';
import { moneyScaleFor } from './money-storage';
import { assertRewardCanChange } from './programs/reward-usage.service';
import { getPurchase, listPurchases } from './programs/purchase-history.service';
import { previewPurchases, isProgramAvailable } from '@echo-grid-feedback/shared-types';
import { z } from 'zod';
import { KioskService, KIOSK_FEED_MAX_AGE_MS } from '../kiosk-terminal/kiosk.service';
import { isKioskEnabled } from '../kiosk-terminal/kiosk-flag';
import { signCustomerLookupToken } from './customer-lookup-token';
import { hasVerifiedPhone } from '../lib/customer-verification';
import { CustomerLookupService, LOOKUP_AUDIT_HIT, LOOKUP_PURCHASE_AUDIT, maskPhone } from './customer-lookup.service';
import { AppError } from '../lib/errors';

type Env = {
  Bindings: Bindings;
  Variables: AuthVariables & TenantVariables & AuditVariables;
};

/**
 * Staff-facing loyalty management -- every route needs tenant context, same
 * shape as feedbackRoutes/branchRoutes. Split from loyalty-customer.routes.ts
 * (mounted separately at /loyalty/me) because the two use entirely different
 * auth: staff JWT + RBAC here, customer JWT there.
 */
export const loyaltyRoutes = new Hono<Env>();

loyaltyRoutes.use('*', authenticate, resolveTenantContext);

/**
 * TPAS-B: for READ-ONLY GET handlers only. Reuses the request's shared read connection (the one authenticate and resolveTenantContext already
 * opened) instead of opening another, which saves a connection handshake per request. Never use it for a write or a transaction: those keep
 * `withDb`, which gives them a connection of their own so a transaction cannot interleave with another query.
 */
async function withReadDb<T>(c: Context<Env>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, release } = await acquireReadDb(c);
  try {
    return await fn(db);
  } finally {
    release();
  }
}

async function withDb<T>(c: Context<Env>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(db);
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

// ---- Core QR action resolution (Split 03) ---------------------------------

loyaltyRoutes.post('/actions/resolve-customer', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, resolveCustomerQrSchema);
  const mediaSlot = c.req.query('cardMediaSlot');
  if (mediaSlot !== undefined) return readCashierCardMedia(c, mediaSlot, body.customerQrToken);
  return withDb(c, async (db) => {
    const result = await new LoyaltyActionResolver(createRepositories(db), {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).resolveCustomerForStaff({
      customerQrToken: body.customerQrToken,
      businessId: c.get('businessId'),
      permissions: c.get('permissions'),
      ...(c.get('branchId') ? { branchId: c.get('branchId') } : {}),
    });
    // LPC-06: the card also lists the programme rewards this member has earned and not yet received, so the cashier can hand them over.
    if (result.card && result.loyaltyAccountId) {
      return ok(c, { ...result, card: await decorateStaffCard(c, db, result.card, result.loyaltyAccountId) });
    }
    return ok(c, result);
  });
});

/**
 * Adds the business-scoped extras to a staff card: earned rewards, card design, image slots, redemption availability and
 * (CASHIER-CX-02B) the business currency with its programme view. Shared by the QR and phone identification paths so both
 * show the same card. The business and branch come from the verified cashier session, never from the request.
 */
async function decorateStaffCard<T extends { rewards: Array<{ id: string }> }>(c: Context<Env>, db: Database, card: T, accountId: string) {
  const businessId = c.get('businessId');
  const branchId = c.get('branchId');
  const earned = await listAvailableEntitlements(db, {
    businessId, accountId, branchId, enforceSchedule: redemptionSchedulingEnabled(c.env),
  });
  // Use the verified cashier business, never the QR or a caller-supplied programme. Do not
  // expose drafts, media asset IDs, or any card design before the existing membership gate.
  const programme = isCardDesignsEnabled(c.env) ? await resolveActiveProgramme(db, businessId) : null;
  const design = programme?.kind === 'programme' ? await publishedFace(db, businessId, programme.programId) : null;
  const imageSlots = design && programme?.kind === 'programme' && c.get('cashier') && isBusinessAssetsEnabled(c.env) && c.env.ASSET_BUCKET
    ? (await readyImageSlots(db, businessId, programme.programId)).filter(isCashierCardMediaSlot)
    : [];
  const schedule = redemptionSchedulingEnabled(c.env) ? await prepareRedemptionAvailability(db, businessId) : undefined;
  const [business] = await db.select({ name: businesses.name, currency: businesses.defaultCurrency }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
  return { ...card, design, imageSlots,
    businessName: business?.name ?? null,
    currency: business?.currency ?? null,
    ...(schedule ? {
      redemptionAvailability: schedule({ branchId }),
      rewards: card.rewards.map((reward) => ({ ...reward, redemptionAvailability: schedule({ branchId, rewardId: reward.id }) })),
    } : {}),
    earnedRewards: earned.map((e) => ({ id: e.id, name: e.rewardName, expiresAt: e.expiresAt,
      ...(e.redemptionAvailability ? { redemptionAvailability: e.redemptionAvailability } : {}),
    })) };
}

// The customer's signed QR stays in the POST body, never the URL or an image source. No generic asset lookup.
async function readCashierCardMedia(c: Context<Env>, slot: string, customerQrToken: string) {
  const bucket = c.env.ASSET_BUCKET;
  const missing = () => new AppError('Not found.', 404, 'NOT_FOUND');
  if (!c.get('cashier') || !isCashierCardMediaSlot(slot) || !isCardDesignsEnabled(c.env) || !isBusinessAssetsEnabled(c.env) || !bucket) throw missing();
  if (customerQrToken.length > 4096) throw missing();
  const businessId = c.get('businessId');
  const asset = await withDb(c, async (db) => {
    const member = await new LoyaltyActionResolver(createRepositories(db), {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET, QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).resolveCustomerForStaff({ customerQrToken, businessId, permissions: c.get('permissions'), branchId: c.get('branchId') });
    if (!member.card || member.membershipStatus !== 'active') return null;
    return publishedCashierCardAsset(db, businessId, slot);
  });
  if (!asset || !(IMAGE_TYPES as readonly string[]).includes(asset.contentType)) throw missing();
  const object = await new R2AssetStore(bucket).get({ businessId: asset.businessId, assetId: asset.id }).catch(() => null);
  if (!object || object.checksum !== asset.sha256) throw missing();
  return c.body(object.bytes as unknown as ArrayBuffer, 200, {
    'Content-Type': asset.contentType, 'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
  });
}

// CASHIER-FINAL-RECONCILIATION: the cashier-issued onboarding-invite route was withdrawn (Invite Customers is not a cashier function).
// Customer acceptance of an invitation (customer-memberships/join-assisted) is unchanged.

// ---- Accounts & points engine (Block 3) ---------------------------------

// TPAS-R03: same business-wide account/reward read authority as accounts/:id/rewards; no new permissions or writes.
loyaltyRoutes.get('/overview-summary', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withReadDb(c, async (db) => ok(c, await readLoyaltyOverview(db, c.get('businessId'))));
});

loyaltyRoutes.get('/accounts', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const url = new URL(c.req.url);
  const limit = Number(url.searchParams.get('limit')) || undefined;
  const offset = Number(url.searchParams.get('offset')) || undefined;
  return withReadDb(c, async (db) => {
    const items = await new LoyaltyAccountService(db).listForBusiness(c.get('businessId'), { limit, offset });
    return ok(c, items);
  });
});

loyaltyRoutes.get('/accounts/:id', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  return withReadDb(c, async (db) => {
    const account = await new LoyaltyAccountService(db).getAccount(c.req.param('id'), c.get('businessId'));
    return ok(c, account);
  });
});

// LOY-CAM-01A: account management is business-wide, never a cashier lookup.
loyaltyRoutes.get('/accounts/:id/workspace', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success) throw new AppError('Loyalty account not found.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  return withDb(c, async (db) => {
    const businessId = c.get('businessId');
    const account = await new LoyaltyAccountService(db).getAccount(id.data, businessId);
    const repos = createRepositories(db);
    const membership = await repos.customerMemberships.findByCustomerAndBusiness(account.customerId, businessId);
    if (!membership) throw new AppError('Membership not found.', 404, 'CUSTOMER_MEMBERSHIP_NOT_FOUND');
    if (account.membershipId && account.membershipId !== membership.id) {
      throw new AppError('Loyalty membership mapping is inconsistent.', 409, 'MEMBERSHIP_MAPPING_CONFLICT');
    }
    const customer = await repos.customers.findById(account.customerId);
    return ok(c, {
      account: { id: account.id, businessId: account.businessId, customerId: account.customerId,
        points: account.points, visitCount: account.visitCount, lastVisitAt: account.lastVisitAt,
        status: account.status },
      membershipStatus: membership.status,
      // Existing lifecycle timestamps, not a complete transition/audit log.
      membershipDates: {
        joined: membership.joinedAt.toISOString(),
        left: membership.leftAt?.toISOString() ?? null,
        suspended: membership.suspendedAt?.toISOString() ?? null,
        business_exited: membership.businessExitedAt?.toISOString() ?? null,
        closed: membership.closedAt?.toISOString() ?? null,
      },
      customerName: customer?.fullName ?? null,
    });
  });
});

// LOY-CAM-01B: read-only reward preview, no reservation or redemption credential.
loyaltyRoutes.get('/accounts/:id/rewards', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const id = z.uuid().safeParse(c.req.param('id'));
  if (!id.success) throw new AppError('Loyalty account not found.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  return withDb(c, async (db) => ok(c, await businessAccountRewards(db, c.get('businessId'), id.data, redemptionSchedulingEnabled(c.env))));
});

// LOY-CAM-01DE: an allegation is not a sanction. No global identity or loyalty balance changes.
loyaltyRoutes.get('/accounts/:id/reports', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  if (c.env.LOYALTY_ACCOUNT_REPORTS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (c.get('impersonatedBy') || c.get('cashier')) throw new AppError('Not permitted.', 403, 'PERMISSION_DENIED');
  const id = z.uuid().parse(c.req.param('id'));
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await listAccountReports(db, c.get('businessId'), id)));
});
loyaltyRoutes.post('/accounts/:id/reports', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  if (c.env.LOYALTY_ACCOUNT_REPORTS_ENABLED !== 'true') throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (c.get('impersonatedBy') || c.get('cashier')) throw new AppError('Not permitted.', 403, 'PERMISSION_DENIED');
  const id = z.uuid().parse(c.req.param('id'));
  const body = await parseJsonBody(c.req.raw, accountReportSchema);
  const result = await withDb(c, (db) => submitAccountReport(db, { ...body, businessId: c.get('businessId'), accountId: id, actorId: c.get('userId') }));
  c.set('auditAlreadyRecorded', true);
  return ok(c, result);
});

loyaltyRoutes.get('/accounts/:id/transactions', requirePermission('loyalty:accounts:view'), requireBusinessWideAccess, async (c) => {
  const url = new URL(c.req.url);
  const limit = Number(url.searchParams.get('limit')) || undefined;
  const offset = Number(url.searchParams.get('offset')) || undefined;
  return withReadDb(c, async (db) => {
    const items = await new LoyaltyAccountService(db).listTransactions(
      c.get('businessId'),
      c.req.param('id'),
      { limit, offset },
    );
    return ok(c, items);
  });
});

/** CASHIER-AUTH-02C: the verified session binding of a cashier token (absent for any other caller), for the in-transaction ordering guard. */
function sessionBindingOf(c: Context<Env>): { cashierSession?: CashierSessionBinding } {
  const cashier = c.get('cashier');
  return cashier?.sessionId ? { cashierSession: { userId: c.get('userId'), sessionId: cashier.sessionId, branchId: cashier.branchId } } : {};
}

type PurchaseInput = {
  purchaseAmount: number | string;
  idempotencyKey: string;
  externalReference?: string | undefined;
  channel: LoyaltyPurchaseChannel;
};

/**
 * Records one purchase and fires the post-commit notifications. Shared by the account-id route (customer
 * identified by a scanned QR) and the lookup route (customer identified by phone lookup), so the two can never
 * drift apart. Only the audit entry differs.
 */
async function recordPurchaseAndNotify(
  c: Context<Env>,
  db: Database,
  accountId: string,
  body: PurchaseInput,
  audit: { action: string; details?: unknown },
) {
  const businessId = c.get('businessId');

  // Fetched BEFORE the mutation so the tier comparison below has a real
  // "before" to compare against -- LoyaltyAccountService's return value is
  // only the "after" state, and tier-change detection needs both.
  const before = await new LoyaltyAccountService(db).getAccount(accountId, businessId);
  const purchase = await new LoyaltyAccountService(db).recordPurchase({
    businessId,
    ...(c.get('branchId') ? { branchId: c.get('branchId') } : {}),
    accountId,
    purchaseAmount: body.purchaseAmount,
    idempotencyKey: body.idempotencyKey,
    ...(body.externalReference !== undefined ? { externalReference: body.externalReference } : {}),
    channel: body.channel,
    staffUserId: c.get('userId'),
    ...sessionBindingOf(c),
  });
  const account = purchase.account;
  c.set('auditMetadata', {
    action: audit.action,
    entityType: 'loyalty_account',
    entityId: account.id,
    ...(audit.details !== undefined ? { details: audit.details } : {}),
  });

  // Notification triggers run AFTER recordPurchase's own transaction has
  // committed, never inside it -- LoyaltyAccountService owns a
  // db.transaction() directly (see its own class comment), and enqueueing
  // to an external queue has no atomicity with that transaction. Firing
  // here means we only ever notify about a purchase that really landed.
  // Uses its own fresh connection (runInBackground), not the outer
  // `repos` -- see that helper's doc comment for why reusing it races
  // withDb's own close().
  const pointsEarned = purchase.inserted ? account.points - before.points : 0;
  c.executionCtx.waitUntil(
    runInBackground(c.env.HYPERDRIVE, async (repos, db) => {
      // REWARD-NOTIFY-01: in-app inbox rows are derived from the committed ledger and entitlement rows; idempotent and never throws.
      await syncRewardNotifications(db, { customerId: account.customerId, businessId });
      const business = await repos.businesses.findById(businessId);
      if (!business || pointsEarned <= 0) return;
      const notifications = new NotificationService(repos, c.env.JOBS);
      await notifications.notify(
        businessId,
        { customerId: account.customerId },
        { eventType: 'points_earned', businessName: business.name, pointsEarned, newBalance: account.points },
      );
      if (account.tierId && account.tierId !== before.tierId) {
        const tier = await repos.loyaltyTiers.findById(account.tierId, businessId);
        if (tier) {
          await notifications.notify(
            businessId,
            { customerId: account.customerId },
            { eventType: 'tier_upgraded', businessName: business.name, tierName: tier.name },
          );
        }
      }
    }),
  );

  return account;
}

loyaltyRoutes.post('/accounts/:id/purchase', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, recordPurchaseSchema);
  return withDb(c, async (db) => {
    const account = await recordPurchaseAndNotify(c, db, c.req.param('id'), body, {
      action: 'loyalty.purchase_recorded',
    });
    return ok(c, account);
  });
});

// ---- LPC-05: cashier hands over earned programme rewards ---------------------------------------------------------
// The cashier works from the scanned customer's account; they can list and redeem earned rewards but never change a programme.
loyaltyRoutes.get('/accounts/:id/entitlements', requirePermission('loyalty:serve'), async (c) => {
  const accountId = z.uuid().parse(c.req.param('id'));
  return withDb(c, async (db) => ok(c, await listAvailableEntitlements(db, {
    businessId: c.get('businessId'), accountId, branchId: c.get('branchId'),
  })));
});

loyaltyRoutes.post('/accounts/:id/entitlements/:entitlementId/redeem', requirePermission('loyalty:serve'), async (c) => {
  const accountId = z.uuid().parse(c.req.param('id'));
  const entitlementId = z.uuid().parse(c.req.param('entitlementId'));
  return withDb(c, async (db) => {
    const redeemed = await redeemAccountEntitlement(db, {
      businessId: c.get('businessId'), accountId, entitlementId, redeemedBy: c.get('userId'), branchId: c.get('branchId'), enforceSchedule: redemptionSchedulingEnabled(c.env),
    });
    c.set('auditMetadata', { action: 'loyalty.entitlement_redeemed', entityType: 'loyalty_account', entityId: accountId, details: { entitlementId, rewardId: redeemed.rewardId } });
    // REWARD-NOTIFY-01: after commit, derive the customer's "Redeemed successfully" row from the persisted entitlement.
    c.executionCtx.waitUntil(runInBackground(c.env.HYPERDRIVE, async (repos, db) => {
      const account = await repos.loyaltyAccounts.findById(accountId, c.get('businessId'));
      if (account) await syncRewardNotifications(db, { customerId: account.customerId, businessId: c.get('businessId') });
    }));
    return ok(c, { id: redeemed.id, rewardId: redeemed.rewardId, status: 'redeemed' });
  });
});

// ---- Cashier phone lookup (D-C2) -------------------------------------------
// Finds an ACTIVE member of this business by exact phone number. Controls (design section 4): a dedicated rate
// limit keyed by business and cashier, a miss throttle, an audit row per lookup (HMAC of the phone, never the
// number), a short-lived signed token as the only handle, and no reward redemption through a lookup.

loyaltyRoutes.post('/actions/lookup-customer', requirePermission('loyalty:serve'), async (c) => {
  const { success } = await c.env.LOOKUP_RATE_LIMITER.limit({
    key: `${c.get('businessId')}:${c.get('userId')}`,
  });
  if (!success) throw new AppError('Too many requests. Please try again shortly.', 429, 'RATE_LIMITED');

  const body = await parseJsonBody(c.req.raw, lookupCustomerSchema);
  return withDb(c, async (db) => {
    const result = await new CustomerLookupService(createRepositories(db), {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).lookup({
      phone: body.phone,
      businessId: c.get('businessId'),
      staffUserId: c.get('userId'),
      ipAddress: c.req.header('cf-connecting-ip') ?? null,
      userAgent: c.req.header('user-agent') ?? null,
      cashier: c.get('cashier') ? { branchId: c.get('cashier')?.branchId ?? null } : undefined,
    });
    // The service wrote the audit row itself (hits and misses), so the generic request audit is skipped.
    c.set('auditAlreadyRecorded', true);
    // CASHIER-CX-02B: the same business-scoped card as the QR path, so the cashier works from the card on both.
    if (result.lookupToken) {
      const payload = await verifyCustomerLookupToken(result.lookupToken, c.env.QR_TOKEN_SECRET, c.env.QR_TOKEN_SECRET_PREVIOUS);
      const member = await new LoyaltyActionResolver(createRepositories(db), {
        QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
        QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
      }).cardForMember({ customerId: payload.sub, businessId: c.get('businessId'), branchId: c.get('branchId') });
      if (member) return ok(c, { ...result, card: await decorateStaffCard(c, db, member.card, member.loyaltyAccountId) });
    }
    return ok(c, result);
  });
});

// HFR-11-R02 progressive recognition. Candidates are this business's own active members only (no global directory), masked, at most five, each with a short-lived
// signed handle. Throttled per staff user and audited per query inside the service. Nothing is written to a balance or membership here.
loyaltyRoutes.post('/actions/lookup-candidates', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, lookupCandidatesSchema);
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => {
    const candidates = await new CustomerLookupService(createRepositories(db), {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).suggest({
      prefix: body.prefix,
      businessId: c.get('businessId'),
      staffUserId: c.get('userId'),
      ipAddress: c.req.header('cf-connecting-ip') ?? null,
      userAgent: c.req.header('user-agent') ?? null,
      cashier: c.get('cashier') ? { branchId: c.get('cashier')?.branchId ?? null } : undefined,
    });
    c.set('auditAlreadyRecorded', true);
    return ok(c, { candidates });
  });
});

// HFR-11-R02: resolves one candidate handle into the same business-scoped card as a phone lookup. The handle must be bound to this staff user and this
// business; the membership is re-checked (still active) and the card is rebuilt server-side. An invalid, expired or foreign handle is a generic 404.
loyaltyRoutes.post('/actions/resolve-candidate', requirePermission('loyalty:serve'), async (c) => {
  const { success } = await c.env.LOOKUP_RATE_LIMITER.limit({ key: `${c.get('businessId')}:${c.get('userId')}` });
  if (!success) throw new AppError('Too many requests. Please try again shortly.', 429, 'RATE_LIMITED');
  const body = await parseJsonBody(c.req.raw, resolveCandidateSchema);
  c.header('Cache-Control', 'private, no-store');
  const gone = () => new AppError('This match is no longer available. Search again.', 404, 'MEMBER_NOT_FOUND');
  const payload = await verifyCustomerLookupToken(body.handle, c.env.QR_TOKEN_SECRET, c.env.QR_TOKEN_SECRET_PREVIOUS).catch(() => null);
  if (!payload || payload.bid !== c.get('businessId') || payload.uid !== c.get('userId')) throw gone();
  return withDb(c, async (db) => {
    const member = await new LoyaltyActionResolver(createRepositories(db), {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).cardForMember({ customerId: payload.sub, businessId: c.get('businessId'), branchId: c.get('branchId') });
    if (!member) throw gone();
    c.set('auditMetadata', { action: LOOKUP_AUDIT_HIT, entityType: 'customer_lookup', entityId: payload.sub });
    const customer = await createRepositories(db).customers.findById(payload.sub);
    const firstName = customer?.fullName?.trim().split(/\s+/)[0];
    return ok(c, {
      lookupToken: await signCustomerLookupToken({ customerId: payload.sub, businessId: c.get('businessId'), staffUserId: c.get('userId') }, c.env.QR_TOKEN_SECRET),
      displayName: firstName ? firstName : 'Member',
      phoneMasked: customer?.phone ? maskPhone(customer.phone) : '',
      phoneVerified: customer ? hasVerifiedPhone(customer) : false,
      membershipStatus: 'active',
      actions: ['VIEW_ALLOWED_MEMBERSHIP_STATE', 'VALIDATE_PURCHASE', 'GRANT_LOYALTY_PROGRESS'],
      card: await decorateStaffCard(c, db, member.card, member.loyaltyAccountId),
    });
  });
});

// NGMP-06: customers who just identified at a kiosk, for the Serve Customers workspace. Read-only. Scope: the session's branch when it has one (a cashier
// token or a branch-granted staff member), otherwise the business. Never exposes contact details, never writes a balance.
loyaltyRoutes.get('/kiosk-checkins', requirePermission('loyalty:serve'), async (c) => {
  if (!isKioskEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => {
    const items = await new KioskService(db).recentCheckins(c.get('businessId'), { now: new Date(), ...(c.get('branchId') ? { branchId: c.get('branchId') } : {}) });
    return ok(c, { items: items.map(({ customer, ...rest }) => ({ ...rest, displayName: customer.displayName })), windowMs: KIOSK_FEED_MAX_AGE_MS });
  });
});

// NGMP-06: opens a kiosk check-in in the EXISTING serving workflow. It re-verifies the check-in (this business, this branch scope, still recent, customer / membership /
// account still active) and returns exactly the shape of a phone lookup (a signed lookup token bound to this staff user, plus the business-scoped card), so the
// existing preview / purchase / redemption screens and their server-side validation do the rest. Nothing is written here.
loyaltyRoutes.post('/actions/resolve-kiosk-checkin', requirePermission('loyalty:serve'), async (c) => {
  if (!isKioskEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const { success } = await c.env.LOOKUP_RATE_LIMITER.limit({ key: `${c.get('businessId')}:${c.get('userId')}` });
  if (!success) throw new AppError('Too many requests. Please try again shortly.', 429, 'RATE_LIMITED');
  const body = await parseJsonBody(c.req.raw, z.strictObject({ checkinId: z.uuid() }));
  c.header('Cache-Control', 'no-store');
  return withDb(c, async (db) => {
    const gone = () => new AppError('This check-in is no longer available.', 404, 'KIOSK_CHECKIN_UNAVAILABLE');
    const [item] = await new KioskService(db).recentCheckins(c.get('businessId'), { now: new Date(), checkinId: body.checkinId, ...(c.get('branchId') ? { branchId: c.get('branchId') } : {}) });
    if (!item) throw gone();
    const member = await new LoyaltyActionResolver(createRepositories(db), {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).cardForMember({ customerId: item.customer.id, businessId: c.get('businessId'), branchId: c.get('branchId') });
    if (!member) throw gone();
    c.set('auditMetadata', { action: 'kiosk.checkin_opened', entityType: 'kiosk_checkin', entityId: item.id });
    const firstName = item.customer.displayName?.trim().split(/\s+/)[0];
    return ok(c, {
      lookupToken: await signCustomerLookupToken({ customerId: item.customer.id, businessId: c.get('businessId'), staffUserId: c.get('userId') }, c.env.QR_TOKEN_SECRET),
      displayName: firstName || 'Member',
      phoneMasked: '',
      phoneVerified: true,
      membershipStatus: 'active',
      actions: ['VIEW_ALLOWED_MEMBERSHIP_STATE', 'VALIDATE_PURCHASE', 'GRANT_LOYALTY_PROGRESS'],
      card: await decorateStaffCard(c, db, member.card, member.loyaltyAccountId),
    });
  });
});

// TCSA (cashier counter): the identified customer's active campaign tickets, and redeeming one against the purchase just recorded. Flag-gated (generic 404 while
// TCSA_COMMERCIAL_ENABLED is off), `loyalty:serve`, the customer comes from the signed lookup token and the branch from the cashier session. Nothing here touches points.
const tcsaCounterBody = z.strictObject({ lookupToken: z.string().min(1).max(2048) });
const tcsaRedeemBody = z.strictObject({ lookupToken: z.string().min(1).max(2048), ticketId: z.uuid(), purchaseKey: z.string().min(1).max(128) });
async function tcsaCounter<T>(c: Context<Env>, lookupToken: string, fn: (s: TcsaService, customerId: string) => Promise<T>): Promise<T> {
  if (!isTcsaEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const { success } = await c.env.LOOKUP_RATE_LIMITER.limit({ key: `${c.get('businessId')}:${c.get('userId')}` });
  if (!success) throw new AppError('Too many requests. Please try again shortly.', 429, 'RATE_LIMITED');
  const payload = await verifyCustomerLookupToken(lookupToken, c.env.QR_TOKEN_SECRET, c.env.QR_TOKEN_SECRET_PREVIOUS);
  if (payload.bid !== c.get('businessId') || payload.uid !== c.get('userId')) throw new AppError('Not found.', 404, 'NOT_FOUND');
  c.header('Cache-Control', 'no-store');
  return withDb(c, (db) => fn(new TcsaService(db), payload.sub));
}
loyaltyRoutes.post('/actions/customer-tickets', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, tcsaCounterBody);
  return ok(c, await tcsaCounter(c, body.lookupToken, (s, customerId) => s.activeTicketsAtCounter(c.get('businessId'), c.get('branchId') ?? null, customerId)));
});
loyaltyRoutes.post('/actions/redeem-ticket', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, tcsaRedeemBody);
  const result = await tcsaCounter(c, body.lookupToken, (s, customerId) => s.redeemAtCounterByKey(c.get('businessId'), c.get('branchId') ?? null, customerId, body.ticketId, body.purchaseKey));
  c.set('auditMetadata', { action: 'tcsa.ticket_redeemed', entityType: 'tcsa_ticket', entityId: body.ticketId });
  return ok(c, result);
});

// TCSA-06-R01 native product promotions (merchant-attested). Offers for the identified customer, and confirming a sale of the promoted product. The server decides
// price, window, branch, allocation and conditions from the stored campaign; the cashier supplies only units and the promotional price it believes applies.
const tcsaProductSaleBody = z.strictObject({ lookupToken: z.string().min(1).max(2048), ticketId: z.uuid(), units: z.number().int().min(1).max(10_000), promoUnitMinor: z.number().int().min(0).max(1e12), idempotencyKey: z.string().min(8).max(128) });
loyaltyRoutes.post('/actions/customer-product-offers', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, tcsaCounterBody);
  return ok(c, await tcsaCounter(c, body.lookupToken, (s, customerId) => s.productOffersAtCounter(c.get('businessId'), c.get('branchId') ?? null, customerId)));
});
loyaltyRoutes.post('/actions/confirm-product-sale', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, tcsaProductSaleBody);
  const result = await tcsaCounter(c, body.lookupToken, (s, customerId) => s.confirmProductSaleAtCounter(c.get('businessId'), c.get('branchId') ?? null, c.get('userId'), customerId, { ticketId: body.ticketId, units: body.units, promoUnitMinor: body.promoUnitMinor, idempotencyKey: body.idempotencyKey }));
  c.set('auditMetadata', { action: 'tcsa.product_sale_confirmed', entityType: 'tcsa_product_sale', entityId: result.saleId });
  return ok(c, result);
});

// CASHIER-CX-02C: what a purchase would earn, computed by the real purchase rules in a rolled-back transaction. Nothing is written; the cashier
// never decides points. Same identification, branch and cashier-session checks as the purchase itself; it consumes no purchase cap.
loyaltyRoutes.post('/actions/purchase-preview', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, purchasePreviewSchema);
  c.header('Cache-Control', 'no-store');
  return withDb(c, async (db) => {
    const businessId = c.get('businessId');
    const secrets = { QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET, QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS };
    let accountId: string;
    if (body.lookupToken !== undefined) {
      ({ accountId } = await new CustomerLookupService(createRepositories(db), secrets).resolvePurchaseTarget({
        lookupToken: body.lookupToken, businessId, staffUserId: c.get('userId'),
      }));
    } else {
      const resolved = await new LoyaltyActionResolver(createRepositories(db), secrets).resolveCustomerForStaff({
        customerQrToken: body.customerQrToken as string, businessId, permissions: c.get('permissions'), branchId: c.get('branchId'),
      });
      if (!resolved.loyaltyAccountId || !resolved.actions.includes('GRANT_LOYALTY_PROGRESS')) {
        throw new AppError('This customer cannot earn here.', 404, 'CUSTOMER_QR_NOT_FOUND');
      }
      accountId = resolved.loyaltyAccountId;
    }
    const [business] = await db.select({ currency: businesses.defaultCurrency }).from(businesses).where(eq(businesses.id, businessId)).limit(1);
    const preview = await new LoyaltyAccountService(db).previewPurchase({
      businessId,
      ...(c.get('branchId') ? { branchId: c.get('branchId') } : {}),
      accountId,
      purchaseAmount: body.purchaseAmount,
      channel: 'other',
      staffUserId: c.get('userId'),
      ...sessionBindingOf(c),
    });
    c.set('auditAlreadyRecorded', true);
    return ok(c, { currency: business?.currency ?? null, ...preview });
  });
});

loyaltyRoutes.post('/actions/lookup-purchase', requirePermission('loyalty:serve'), async (c) => {
  const body = await parseJsonBody(c.req.raw, lookupPurchaseSchema);
  return withDb(c, async (db) => {
    const { accountId } = await new CustomerLookupService(createRepositories(db), {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).resolvePurchaseTarget({
      lookupToken: body.lookupToken,
      businessId: c.get('businessId'),
      staffUserId: c.get('userId'),
    });
    // The loyalty account id is never returned to the cashier on this path: the token is the only handle.
    await recordPurchaseAndNotify(
      c,
      db,
      accountId,
      {
        purchaseAmount: body.purchaseAmount,
        idempotencyKey: body.idempotencyKey,
        channel: 'other',
      },
      { action: LOOKUP_PURCHASE_AUDIT, details: { identifiedBy: 'lookup' } },
    );
    // CASHIER-CX-02E: the updated card, read back from the server after the write (the lookup token is still the only handle).
    let card: Awaited<ReturnType<typeof decorateStaffCard>> | null = null;
    try {
      const payload = await verifyCustomerLookupToken(body.lookupToken, c.env.QR_TOKEN_SECRET, c.env.QR_TOKEN_SECRET_PREVIOUS);
      const member = await new LoyaltyActionResolver(createRepositories(db), {
        QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET, QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
      }).cardForMember({ customerId: payload.sub, businessId: c.get('businessId'), branchId: c.get('branchId') });
      if (member) card = await decorateStaffCard(c, db, member.card, member.loyaltyAccountId);
    } catch {
      card = null; // The purchase is committed; a missing card only means the web asks the cashier to look the customer up again.
    }
    return ok(c, { success: true, card });
  });
});

// Manual balance changes are an administrative correction, not counter service. They need the dedicated
// `loyalty:adjust` permission, which the front-counter Staff role never holds (D-C1). Role reconciliation
// grants it only to roles that held BOTH loyalty:manage and rewards:manage before, which is exactly who could
// adjust balances before D-C1, so no existing administrator loses the capability and no cashier gains it.
loyaltyRoutes.post(
  '/accounts/:id/adjust',
  requirePermission('loyalty:adjust'),
  requireBusinessWideAccess,
  async (c) => {
    const body = await parseJsonBody(c.req.raw, adjustPointsSchema);
    return withDb(c, async (db) => {
      const account = await new LoyaltyAccountService(db).adjustPoints(
        c.get('businessId'),
        c.req.param('id'),
        body.points,
        body.notes,
        c.get('userId'),
      );
      c.set('auditMetadata', { action: 'loyalty.points_adjusted', entityType: 'loyalty_account', entityId: account.id });
      return ok(c, account);
    });
  },
);

// LPC-08: reverse one confirmed purchase (refund or mistaken receipt). Owner and managers only (loyalty:adjust, business-wide); a cashier token is
// refused by the cashier route allow-list. Owner-approved rules: the balance never goes below zero, unused rewards are revoked, and a reward already
// handed over stays given and is flagged for review.
// LPC-10: the Owner's purchase history, one purchase with its reversal state, and an exact preview of a reversal. Same authority as the reversal
// itself (loyalty:adjust, business-wide); a cashier token is refused by the route allow-list. Reads only: nothing here changes any record.
const purchaseListQuery = z.object({
  status: z.enum(['confirmed', 'reversed']).optional(),
  accountId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
loyaltyRoutes.get('/purchases', requirePermission('loyalty:adjust'), requireBusinessWideAccess, async (c) => {
  const q = purchaseListQuery.parse(Object.fromEntries(new URL(c.req.url).searchParams));
  return withReadDb(c, async (db) => ok(c, await listPurchases(db, { businessId: c.get('businessId'), ...q })));
});
loyaltyRoutes.get('/purchases/:purchaseEventId', requirePermission('loyalty:adjust'), requireBusinessWideAccess, async (c) => {
  const purchaseEventId = z.uuid().parse(c.req.param('purchaseEventId'));
  return withReadDb(c, async (db) => ok(c, await getPurchase(db, c.get('businessId'), purchaseEventId)));
});
loyaltyRoutes.get('/purchases/:purchaseEventId/reversal-preview', requirePermission('loyalty:adjust'), requireBusinessWideAccess, async (c) => {
  const purchaseEventId = z.uuid().parse(c.req.param('purchaseEventId'));
  return withDb(c, async (db) => {
    const r = await new LoyaltyAccountService(db).previewPurchaseReversal({ businessId: c.get('businessId'), purchaseEventId, reason: 'preview', actorUserId: c.get('userId') });
    return ok(c, {
      purchaseEventId,
      pointsEarned: r.pointsEarned,
      pointsReversed: r.pointsReversed,
      pointsShortfall: r.pointsShortfall,
      rewardImpact: r.progress.rewardImpact,
      frozenProgrammes: r.progress.frozenProgrammes,
      needsReview: r.progress.usedEntitlementIds.length > 0 || r.pointsShortfall > 0,
    });
  });
});

const reversePurchaseSchema = z.object({ reason: z.string().trim().min(3).max(200) }).strict();
loyaltyRoutes.post('/purchases/:purchaseEventId/reverse', requirePermission('loyalty:adjust'), requireBusinessWideAccess, async (c) => {
  const purchaseEventId = z.uuid().parse(c.req.param('purchaseEventId'));
  const body = await parseJsonBody(c.req.raw, reversePurchaseSchema);
  return withDb(c, async (db) => {
    const result = await new LoyaltyAccountService(db).reversePurchase({
      businessId: c.get('businessId'), purchaseEventId, reason: body.reason, actorUserId: c.get('userId'),
    });
    c.set('auditMetadata', {
      action: 'loyalty.purchase_reversed',
      entityType: 'loyalty_account',
      entityId: result.accountId,
      details: {
        purchaseEventId,
        pointsReversed: result.pointsReversed,
        pointsShortfall: result.pointsShortfall,
        revokedRewards: result.progress.revokedEntitlements,
        rewardsAlreadyUsed: result.progress.usedEntitlementIds,
      },
    });
    return ok(c, {
      purchaseEventId,
      pointsReversed: result.pointsReversed,
      pointsShortfall: result.pointsShortfall,
      revokedRewards: result.progress.revokedEntitlements,
      rewardsAlreadyUsed: result.progress.usedEntitlementIds.length,
      rewardImpact: result.progress.rewardImpact,
      needsReview: result.progress.usedEntitlementIds.length > 0 || result.pointsShortfall > 0,
    });
  });
});

// ---- Program settings (Block 3) ------------------------------------------

// Drizzle types `numeric` columns as string (arbitrary precision, no float
// rounding surprises), but shared-types' loyaltySettingsSchema promises
// callers a number -- this boundary is where that conversion happens, once,
// rather than every frontend caller re-parsing pointsPerCurrencyUnit itself.
function serializeSettings(settings: LoyaltySettings) {
  return { ...settings, pointsPerCurrencyUnit: Number(settings.pointsPerCurrencyUnit) };
}

loyaltyRoutes.get('/settings', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  return withDb(c, async (db) => {
    const settings = await createRepositories(db).loyaltySettings.getOrCreateDefaults(c.get('businessId'));
    return ok(c, serializeSettings(settings));
  });
});

loyaltyRoutes.patch('/settings', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, updateLoyaltySettingsSchema);
  return withDb(c, async (db) => {
    const settings = await createRepositories(db).loyaltySettings.update(
      c.get('businessId'),
      { ...body, pointsPerCurrencyUnit: body.pointsPerCurrencyUnit?.toString() },
      c.get('userId'),
    );
    c.set('auditMetadata', { action: 'loyalty.settings_updated', entityType: 'loyalty_settings', entityId: settings.id });
    // An existing (legacy) business keeps earning under the rates it edits here: they become a new version of its legacy programme.
    await new LoyaltyProgramService(db).syncLegacySettings(c.get('businessId'), c.get('userId'), {
      pointsPerCurrencyUnit: settings.pointsPerCurrencyUnit,
      pointsPerCheckin: settings.pointsPerCheckin,
    });
    return ok(c, serializeSettings(settings));
  });
});


// ---- Primary loyalty programmes (LOYALTY-PROGRAMME-COMPLETION, Group 01) ---------------------------------------------------------------
// Configuration needs rewards:manage and business-wide access (a cashier holds neither). Activating, pausing, switching and retiring are
// additionally limited to the business Owner by the service. Programme resolution for earning is server-side and never reads these routes.

const programmeIdParam = z.uuid();
const createProgrammeSchema = z.strictObject({ type: z.string().min(1).max(10), config: z.record(z.string(), z.unknown()) });
const saveProgrammeConfigSchema = z.strictObject({ config: z.record(z.string(), z.unknown()) });
const previewProgrammeSchema = z.strictObject({
  type: z.string().min(1).max(10),
  config: z.record(z.string(), z.unknown()),
  amounts: z.array(z.string().min(1).max(20)).min(1).max(10),
});
const confirmSchema = z.strictObject({ confirm: z.literal(true) });

loyaltyRoutes.get('/programmes', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  return withReadDb(c, async (db) => {
    const service = new LoyaltyProgramService(db);
    // TPAS-B R02: one shared read connection serialises queries, so the programme list answers the "any programme?" question itself.
    const programmes = await service.list(c.get('businessId'));
    const setupState = await service.setupStateGiven(c.get('businessId'), programmes.length > 0);
    return ok(c, { registry: service.registry(), setupState, programmes });
  });
});

// CONT-02: programme templates (a starting point for a draft; the draft is created and validated by the existing programme service).
const templateParam = z.string().regex(/^[a-z_]{1,40}$/);
const instantiateTemplateSchema = z.strictObject({ input: z.record(z.string(), z.unknown()).default({}) });

loyaltyRoutes.get('/programme-templates', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  return ok(c, listTemplates().map((t) => ({ id: t.id, programType: t.programType, suggested: t.suggested, requiredInputs: t.requiredInputs, overridable: t.overridable })));
});

loyaltyRoutes.post('/programme-templates/:templateId/draft', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const parsedTemplate = templateParam.safeParse(c.req.param('templateId'));
  if (!parsedTemplate.success) throw new AppError('Template not found.', 404, 'NOT_FOUND');
  const templateId = parsedTemplate.data;
  const body = await parseJsonBody(c.req.raw, instantiateTemplateSchema);
  return withDb(c, async (db) => {
    const programme = await new LoyaltyProgramService(db).createDraftFromTemplate(c.get('businessId'), c.get('userId'), templateId, body.input);
    c.set('auditMetadata', { action: 'loyalty.programme_created_from_template', entityType: 'loyalty_program', entityId: programme.id });
    return ok(c, programme, 201);
  });
});

loyaltyRoutes.post('/programmes', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, createProgrammeSchema);
  return withDb(c, async (db) => {
    const programme = await new LoyaltyProgramService(db).createDraft(c.get('businessId'), c.get('userId'), body);
    c.set('auditMetadata', { action: 'loyalty.programme_created', entityType: 'loyalty_program', entityId: programme.id });
    return ok(c, programme, 201);
  });
});

loyaltyRoutes.post('/programmes/preview', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, previewProgrammeSchema);
  return withDb(c, async (db) => {
    const service = new LoyaltyProgramService(db);
    const checked = await service.checkConfig(c.get('businessId'), body.type, body.config);
    return ok(c, { config: checked.config, currency: checked.currency, examples: isProgramAvailable(body.type) ? previewPurchases(body.type, checked.config, checked.currency, body.amounts) : [] });
  });
});

// TENTASHIP-D12: Tentaship Starter Loyalty (see StarterLoyaltyService): saves an inactive draft, or activates with the approved cost acceptance. Owner-only activation.
const starterSetupBodySchema = starterSetupSchema.extend({ programmeId: z.uuid().optional(), rewardId: z.uuid().optional() }).strict();
loyaltyRoutes.post('/starter', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, starterSetupBodySchema);
  return withDb(c, async (db) => {
    const result = await new StarterLoyaltyService(db, (id) => moneyScaleFor(db, id), isCardDesignsEnabled(c.env)).save(c.get('businessId'), c.get('userId'), body);
    c.set('auditMetadata', {
      action: result.status === 'active' ? 'loyalty.starter_activated' : 'loyalty.starter_saved',
      entityType: 'loyalty_program',
      entityId: result.programmeId,
      details: {
        rewardId: result.rewardId, pointsPerCurrencyUnit: body.pointsPerCurrencyUnit, pointsPerCheckin: body.pointsPerCheckin, rewardThresholdPoints: body.reward.pointsCost,
        identity: result.identity, step: body.step ?? 'earning',
        ...(body.estimatedRewardCost !== undefined ? { estimatedRewardCost: body.estimatedRewardCost } : {}),
        ...(result.status === 'active' ? { costAcceptance: STARTER_COST_ACCEPTANCE_VERSION } : {}),
      },
    });
    return ok(c, result, 201);
  });
});

// D12-MASTER-R01: the open (unfinished) Starter set-up of this business, to resume at the exact stage. Same permission as saving it; nothing else is exposed.
loyaltyRoutes.get('/starter/draft', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) =>
  withDb(c, async (db) => ok(c, await new StarterLoyaltyService(db, (id) => moneyScaleFor(db, id)).openDraft(c.get('businessId')))));

loyaltyRoutes.get('/programmes/:id', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  return withReadDb(c, async (db) => ok(c, await new LoyaltyProgramService(db).get(c.get('businessId'), id)));
});

loyaltyRoutes.get('/programmes/:id/history', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  return withReadDb(c, async (db) => ok(c, await new LoyaltyProgramService(db).history(c.get('businessId'), id)));
});

loyaltyRoutes.get('/programmes/:id/redemption-schedule', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  if (!redemptionSchedulingEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const id = programmeIdParam.parse(c.req.param('id'));
  const scope = redemptionScopeSchema.parse(c.req.query());
  return withDb(c, async (db) => ok(c, await programmeRedemptionSchedule(db, c.get('businessId'), id, scope)));
});

loyaltyRoutes.post('/programmes/:id/redemption-schedule/preview', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  if (!redemptionSchedulingEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const id = programmeIdParam.parse(c.req.param('id'));
  const scope = redemptionScopeSchema.parse(c.req.query());
  const schedule = await parseJsonBody(c.req.raw, redemptionScheduleSchema);
  return withDb(c, async (db) => {
    await programmeRedemptionSchedule(db, c.get('businessId'), id, scope);
    return ok(c, evaluateRedemptionSchedule(schedule, new Date()));
  });
});

loyaltyRoutes.put('/programmes/:id/redemption-schedule', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  if (!redemptionSchedulingEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const id = programmeIdParam.parse(c.req.param('id'));
  const scope = redemptionScopeSchema.parse(c.req.query());
  const schedule = await parseJsonBody(c.req.raw, redemptionScheduleSchema.nullable());
  return withDb(c, async (db) => {
    const updated = await db.transaction((tx) => saveProgrammeRedemptionSchedule(tx, c.get('businessId'), id, schedule, scope));
    c.set('auditMetadata', { action: 'loyalty.redemption_schedule_saved', entityType: 'loyalty_program', entityId: id,
      details: { mode: schedule?.mode ?? 'inherit', ...scope } });
    return ok(c, updated);
  });
});

loyaltyRoutes.put('/programmes/:id/config', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  const body = await parseJsonBody(c.req.raw, saveProgrammeConfigSchema);
  return withDb(c, async (db) => {
    const programme = await new LoyaltyProgramService(db).saveConfig(c.get('businessId'), c.get('userId'), id, body.config);
    c.set('auditMetadata', { action: 'loyalty.programme_config_saved', entityType: 'loyalty_program', entityId: id });
    return ok(c, programme);
  });
});

loyaltyRoutes.post('/programmes/:id/validate', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  return withDb(c, async (db) => {
    const programme = await new LoyaltyProgramService(db).validate(c.get('businessId'), c.get('userId'), id);
    c.set('auditMetadata', { action: 'loyalty.programme_validated', entityType: 'loyalty_program', entityId: id });
    return ok(c, programme);
  });
});

loyaltyRoutes.post('/programmes/:id/activate', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  await parseJsonBody(c.req.raw, confirmSchema);
  return withDb(c, async (db) => {
    const result = await new LoyaltyProgramService(db).activate(c.get('businessId'), c.get('userId'), id, { transitionsEnabled: isLoyaltyTransitionsEnabled(c.env) });
    c.set('auditMetadata', { action: 'loyalty.programme_activated', entityType: 'loyalty_program', entityId: id, details: { replaced: result.previous?.id ?? null } });
    return ok(c, result);
  });
});

// D12-MASTER-R02 (R03): executable programme transition. Owner-only inside the service (the permission here is only the route gate); no conversion of balances, ever.
const transitionExecuteSchema = z.strictObject({
  idempotencyKey: z.string().regex(/^[A-Za-z0-9._:-]{8,100}$/),
  ownerAcknowledged: z.boolean(),
  impactDigest: z.string().regex(/^[a-f0-9]{64}$/),
});

/**
 * D12-TRANSITION-FINAL-R02: ONE transition runtime. Dark (generic 404) unless `LOYALTY_TRANSITIONS_ENABLED` is exactly "true". Execution needs a genuine second factor:
 * the Owner confirms with their password AND a current authenticator (TOTP) code for the exact previewed digest (`POST .../transition/mfa`), which yields a one-time proof
 * (2 minutes) bound to user, business, action and digest, sent as `X-Mfa-Proof` and spent inside the transition's own transaction. With no encryption key or no enrolled
 * factor the action fails closed.
 */
const transitionGate = createMiddleware<Env>(async (c, next) => {
  if (!isLoyaltyTransitionsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  await next();
});
const mfaService = (c: Context<Env>, db: Database) => new StaffMfaService(db, c.env.MFA_ENCRYPTION_KEY);

/** State for the interface: whether the control is open, the caller's second-factor status and the transition audit history. Closed control answers `{ enabled: false }` and nothing else. */
loyaltyRoutes.get('/transitions', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  c.header('Cache-Control', 'no-store');
  if (!isLoyaltyTransitionsEnabled(c.env)) return ok(c, { enabled: false });
  return withDb(c, async (db) => ok(c, {
    enabled: true,
    mfa: await mfaService(c, db).status(c.get('userId')),
    history: await new LoyaltyProgramService(db).transitionHistory(c.get('businessId')),
  }));
});

loyaltyRoutes.post('/programmes/:id/transition/mfa', transitionGate, adminReauthRateLimit(), requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  if (c.get('impersonatedBy')) throw new AppError('Confirmation is not available in an impersonation session.', 403, 'MFA_REQUIRED');
  programmeIdParam.parse(c.req.param('id'));
  const body = await parseJsonBody(c.req.raw, z.strictObject({ impactDigest: z.string().regex(/^[a-f0-9]{64}$/), password: z.string().min(1).max(256), code: z.string().regex(/^\d{6}$/) }));
  return withDb(c, async (db) => {
    await new LoyaltyProgramService(db).assertOwner(c.get('businessId'), c.get('userId'));
    const good = await new ManagedCashierService(db, createDurableObjectPbkdf2Worker(c.env.PASSWORD_HASHER)).verifyAdministratorPassword(c.get('userId'), body.password);
    if (!good) throw new AppError('The password is incorrect.', 401, 'INVALID_CREDENTIALS');
    const issued = await mfaService(c, db).issueProof(c.get('userId'), c.get('businessId'), TRANSITION_MFA_ACTION, body.impactDigest, body.code);
    c.header('Cache-Control', 'no-store');
    return ok(c, { proof: issued.proofId, expiresAt: issued.expiresAt });
  });
});

loyaltyRoutes.post('/programmes/:id/transition/preview', transitionGate, requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  await parseJsonBody(c.req.raw, z.strictObject({}));
  return withDb(c, async (db) => ok(c, await new LoyaltyProgramService(db).previewTransition(c.get('businessId'), c.get('userId'), id)));
});

loyaltyRoutes.post('/programmes/:id/transition', transitionGate, requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  const body = await parseJsonBody(c.req.raw, transitionExecuteSchema);
  if (c.get('impersonatedBy')) throw new AppError('Transitions are not available in an impersonation session.', 403, 'MFA_REQUIRED');
  return withDb(c, async (db) => {
    const result = await new LoyaltyProgramService(db).executeTransition(c.get('businessId'), c.get('userId'), { targetProgramId: id, ...body }, { service: mfaService(c, db), proofId: c.req.header('x-mfa-proof') });
    c.set('auditMetadata', { action: 'loyalty.programme_transitioned', entityType: 'loyalty_program', entityId: id, details: { replayed: result.replayed, replaced: result.previous?.id ?? null, secondFactor: 'totp', liabilityReconciled: result.reconciliation ? true : null } });
    return ok(c, result);
  });
});

loyaltyRoutes.post('/programmes/:id/deactivate', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  await parseJsonBody(c.req.raw, confirmSchema);
  return withDb(c, async (db) => {
    const programme = await new LoyaltyProgramService(db).deactivate(c.get('businessId'), c.get('userId'), id);
    c.set('auditMetadata', { action: 'loyalty.programme_deactivated', entityType: 'loyalty_program', entityId: id });
    return ok(c, programme);
  });
});

loyaltyRoutes.post('/programmes/:id/retire', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = programmeIdParam.parse(c.req.param('id'));
  await parseJsonBody(c.req.raw, confirmSchema);
  return withDb(c, async (db) => {
    const programme = await new LoyaltyProgramService(db).retire(c.get('businessId'), c.get('userId'), id);
    c.set('auditMetadata', { action: 'loyalty.programme_retired', entityType: 'loyalty_program', entityId: id });
    return ok(c, programme);
  });
});

// ---- Tiers (Block 4 -- program configuration) -----------------------------

loyaltyRoutes.get('/tiers', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  return withReadDb(c, async (db) => {
    const tiers = await new LoyaltyTierService(createRepositories(db)).list(c.get('businessId'));
    return ok(c, tiers);
  });
});

loyaltyRoutes.post('/tiers', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, createTierSchema);
  return withDb(c, async (db) => {
    const tier = await new LoyaltyTierService(createRepositories(db)).create(c.get('businessId'), body, c.get('userId'));
    c.set('auditMetadata', { action: 'loyalty.tier_created', entityType: 'loyalty_tier', entityId: tier.id });
    return ok(c, tier, 201);
  });
});

loyaltyRoutes.patch('/tiers/:id', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, updateTierSchema);
  return withDb(c, async (db) => {
    const tier = await new LoyaltyTierService(createRepositories(db)).update(
      c.req.param('id'),
      c.get('businessId'),
      body,
      c.get('userId'),
    );
    c.set('auditMetadata', { action: 'loyalty.tier_updated', entityType: 'loyalty_tier', entityId: tier.id });
    return ok(c, tier);
  });
});

loyaltyRoutes.delete('/tiers/:id', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = c.req.param('id');
  return withDb(c, async (db) => {
    await new LoyaltyTierService(createRepositories(db)).remove(id, c.get('businessId'), c.get('userId'));
    c.set('auditMetadata', { action: 'loyalty.tier_removed', entityType: 'loyalty_tier', entityId: id });
    return c.body(null, 204);
  });
});

// ---- Rewards (Block 4) -----------------------------------------------------

loyaltyRoutes.get('/rewards', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  return withReadDb(c, async (db) => {
    const rewards = await new LoyaltyRewardService(createRepositories(db)).list(c.get('businessId'), {
      includeInactive: true,
    });
    return ok(c, rewards);
  });
});

loyaltyRoutes.post('/rewards', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, createRewardSchema);
  return withDb(c, async (db) => {
    const reward = await new LoyaltyRewardService(createRepositories(db), (id) => moneyScaleFor(db, id)).create(c.get('businessId'), body, c.get('userId'));
    c.set('auditMetadata', { action: 'loyalty.reward_created', entityType: 'loyalty_reward', entityId: reward.id });
    return ok(c, reward, 201);
  });
});

loyaltyRoutes.patch('/rewards/:id', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const body = await parseJsonBody(c.req.raw, updateRewardSchema);
  return withDb(c, async (db) => {
    // LPC-09: a reward the active programme pays out cannot be switched off, or changed to a type the programme does not allow, from under it.
    const current = await createRepositories(db).loyaltyRewards.findById(c.req.param('id'), c.get('businessId'));
    const switchedOff = body.status !== undefined && body.status !== 'active' && body.status !== current?.status;
    const retyped = body.type !== undefined && current !== undefined && body.type !== current.type;
    if (switchedOff || retyped) {
      await assertRewardCanChange(db, { businessId: c.get('businessId'), rewardId: c.req.param('id'), change: 'deactivate' });
    }
    const reward = await new LoyaltyRewardService(createRepositories(db), (id) => moneyScaleFor(db, id)).update(
      c.req.param('id'),
      c.get('businessId'),
      body,
      c.get('userId'),
    );
    c.set('auditMetadata', { action: 'loyalty.reward_updated', entityType: 'loyalty_reward', entityId: reward.id });
    return ok(c, reward);
  });
});

loyaltyRoutes.delete('/rewards/:id', requirePermission('rewards:manage'), requireBusinessWideAccess, async (c) => {
  const id = c.req.param('id');
  return withDb(c, async (db) => {
    await assertRewardCanChange(db, { businessId: c.get('businessId'), rewardId: id, change: 'remove' });
    await new LoyaltyRewardService(createRepositories(db)).remove(id, c.get('businessId'), c.get('userId'));
    c.set('auditMetadata', { action: 'loyalty.reward_removed', entityType: 'loyalty_reward', entityId: id });
    return c.body(null, 204);
  });
});

// ---- Campaign dashboard (Block 6.7.2, S6.3) --------------------------------

// Read-only, gated on loyalty:view (programme configuration) -- matches GET /rewards's own permission
// rather than rewards:manage, since this reports on a campaign but changes
// nothing. Returns the CampaignDashboard shape straight from the service
// with no serialization step, same as GET /rewards above: the reward row's
// Date/numeric-string fields already JSON-serialize correctly on their
// own, and stats' fields are already plain numbers by the time the
// service returns them (see campaignDashboardSchema's own comment in
// shared-types/src/loyalty.ts for why that split exists).
loyaltyRoutes.get('/rewards/:id/dashboard', requirePermission('loyalty:view'), requireBusinessWideAccess, async (c) => {
  return withReadDb(c, async (db) => {
    const dashboard = await new LoyaltyRewardService(createRepositories(db)).getCampaignDashboard(
      c.req.param('id'),
      c.get('businessId'),
    );
    return ok(c, dashboard);
  });
});

// ---- Redemption confirmation (Block 4) -------------------------------------

loyaltyRoutes.get('/redemptions/:code', requirePermission('loyalty:serve'), async (c) => {
  return withDb(c, async (db) => {
    const transaction = await new LoyaltyRedemptionService(db).lookup(c.get('businessId'), c.req.param('code'));
    return ok(c, transaction);
  });
});

loyaltyRoutes.post('/redemptions/:code/confirm', requirePermission('loyalty:serve'), async (c) => {
  const businessId = c.get('businessId');
  // Continuing Development Block 6.3 (S6.8 "eligible branch") -- optional,
  // same as resolveTenantContext's own c.get('branchId'): set only when the
  // confirming request carried X-Branch-Id, undefined for a business-wide
  // staff session. See LoyaltyRedemptionService.confirmRedemption's doc
  // comment for why this belongs here and not on redeem()/issue().
  const branchId = c.get('branchId');
  return withDb(c, async (db) => {
    const transaction = await new LoyaltyRedemptionService(db, redemptionSchedulingEnabled(c.env)).confirmRedemption(businessId, c.req.param('code'), branchId, sessionBindingOf(c).cashierSession);
    c.set('auditMetadata', { action: 'loyalty.redemption_confirmed', entityType: 'loyalty_transaction', entityId: transaction.id });

    // Same "after commit, not inside the service's transaction" ordering as
    // the purchase handler above, and the same runInBackground fresh-
    // connection reasoning.
    c.executionCtx.waitUntil(
      runInBackground(c.env.HYPERDRIVE, async (repos, db) => {
        if (!transaction.relatedRewardId) return;
        const [account, reward, business] = await Promise.all([
          repos.loyaltyAccounts.findById(transaction.loyaltyAccountId, businessId),
          repos.loyaltyRewards.findById(transaction.relatedRewardId, businessId),
          repos.businesses.findById(businessId),
        ]);
        if (account) await syncRewardNotifications(db, { customerId: account.customerId, businessId });
        if (!account || !reward || !business) return;
        const notifications = new NotificationService(repos, c.env.JOBS);
        await notifications.notify(
          businessId,
          { customerId: account.customerId },
          { eventType: 'reward_redeemed', businessName: business.name, rewardName: reward.name },
        );
      }),
    );

    return ok(c, transaction);
  });
});
