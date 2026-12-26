import { readActiveRedemptionAvailability, redemptionSchedulingEnabled } from './redemption-schedule.service';
import { isStarterCapacityEnforced } from '../entitlements/customer-capacity';
import { Hono, type Context } from 'hono';
import {
  joinLoyaltyProgramSchema,
  checkinSchema,
  redeemRewardSchema,
  issueRewardSchema,
  updateNotificationPreferencesSchema,
  CUSTOMER_NOTIFICATION_EVENT_TYPES,
  updateCustomerNotificationCategoriesSchema,
  resolveBusinessQrActionsSchema,
} from '@echo-grid-feedback/shared-types';
import { z } from 'zod';
import { RewardNotificationsService } from './reward-notifications.service';
import { listCustomerDeviceSessions } from '../customer-auth/customer-device-sessions.service';
import { CustomerNotificationCategoriesService } from '../notifications/customer-notification-categories.service';
import type { Bindings } from '../config/env';
import { createDb, type Database } from '../db/client';
import { createRepositories } from '../repositories';
import { customerAuthenticate, type CustomerAuthVariables } from '../middleware/customer-authenticate';
import { rateLimitByCustomer } from '../middleware/rate-limit';
import { customerPhoneRoutes } from '../customer-auth/customer-phone.routes';
import { parseJsonBody } from '../lib/validate';
import { ok } from '../lib/response';
import { AppError } from '../lib/errors';
import { runInBackground } from '../lib/background-db';
import { QrCodeService } from '../qr/qr-code.service';
import {
  VelocityTracker,
  CHECKIN_DEVICE_VELOCITY,
  CHECKIN_IP_VELOCITY,
  CHECKIN_COOLDOWN_SECONDS,
} from '../fraud/velocity-tracker';
import { VisitSessionService } from '../visits/visit-session.service';
import { LoyaltyAccountService } from './loyalty-account.service';
import { LoyaltyRewardService } from './loyalty-reward.service';
import { LoyaltyRedemptionService } from './loyalty-redemption.service';
import { LoyaltyTierService } from './loyalty-tier.service';
import { NotificationService } from '../notifications/notification.service';
import { CustomerMembershipService } from '../customer-relationships/customer-membership.service';
import { toCustomerLoyaltyAccountDto } from '../customer-relationships/membership-dto';
import { signCustomerQrToken, CUSTOMER_QR_TOKEN_TTL_SECONDS } from '../qr/customer-qr-token';
import { LoyaltyActionResolver } from './loyalty-action-resolver';
import { customerRecentActivity } from './customer-recent-activity.service';
import { customerProgrammeCard, programmeMediaAsset } from './programs/programme-card.service';
import { isMediaSlot } from './programs/programme-media';
import { isBusinessAssetsEnabled } from '../assets/business-asset-flag';
import { R2AssetStore } from '../assets/r2-asset-store';
import { CustomerRepository } from '../repositories/customer.repository';
import { CustomerCredentialRepository } from '../repositories/customer-credential.repository';
import { customerRewardWallet, CUSTOMER_REWARD_WALLET_MAX_OFFSET } from './customer-reward-wallet.service';
import { maskPhone } from './customer-lookup.service';

type Env = { Bindings: Bindings; Variables: CustomerAuthVariables };

/**
 * Customer-facing loyalty surface, mounted at /loyalty/me -- guarded by
 * customerAuthenticate (CUSTOMER_JWT_SECRET), never the staff authenticate/
 * resolveTenantContext pair. Also carries PUBLIC_RATE_LIMITER: a
 * compromised/leaked customer token shouldn't be able to hammer these
 * endpoints any harder than the anonymous QR surface can.
 */
export const loyaltyCustomerRoutes = new Hono<Env>();

loyaltyCustomerRoutes.use('*', customerAuthenticate, rateLimitByCustomer());

// Phone verification for the signed-in customer (CUSTOMER-PHONE-01 stage 4): /loyalty/me/phone/*
loyaltyCustomerRoutes.route('/phone', customerPhoneRoutes);

const profileSchema = z.object({ name: z.string().trim().min(1).max(120) }).strict();

/** Customer-owned profile and security summary. Identity is always taken from the authenticated session. */
loyaltyCustomerRoutes.get('/profile', async (c) => withDb(c, async (db) => {
  c.header('Cache-Control', 'private, no-store');
  const customerId = c.get('customerId');
  const customer = await new CustomerRepository(db).findById(customerId);
  if (!customer) throw new AppError('Customer not found.', 404, 'NOT_FOUND');
  const credential = await new CustomerCredentialRepository(db).findByCustomerId(customerId);
  return ok(c, {
    name: customer.fullName,
    email: credential?.loginEmail ?? customer.email,
    emailVerified: Boolean(credential?.loginEmailVerifiedAt),
    phoneMasked: customer.phone ? maskPhone(customer.phone) : null,
    phoneVerified: Boolean(customer.phone && customer.phoneVerifiedAt),
  });
}));

loyaltyCustomerRoutes.patch('/profile', async (c) => {
  const body = await parseJsonBody(c.req.raw, profileSchema);
  return withDb(c, async (db) => {
    const customer = await new CustomerRepository(db).updateProfile(c.get('customerId'), { fullName: body.name });
    if (!customer) throw new AppError('Customer not found.', 404, 'NOT_FOUND');
    c.header('Cache-Control', 'private, no-store');
    return ok(c, { name: customer.fullName });
  });
});

async function withDb<T>(c: Context<Env>, fn: (db: Database) => Promise<T>): Promise<T> {
  const { db, close } = await createDb(c.env.HYPERDRIVE);
  try {
    return await fn(db);
  } finally {
    c.executionCtx.waitUntil(close());
  }
}

const rewardNotificationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).optional(),
  cursor: z.string().min(1).max(300).regex(/^[A-Za-z0-9_-]+$/).optional(),
  unread: z.enum(['true', 'false']).optional(),
}).strict();

/** REWARD-NOTIFY-01 customer loyalty inbox: /loyalty/me/notifications. Always the signed-in customer's own rows; in-app only. */
loyaltyCustomerRoutes.get('/notifications', async (c) => {
  const q = rewardNotificationQuery.safeParse(c.req.query());
  if (!q.success) throw new AppError('Invalid query.', 400, 'VALIDATION_ERROR');
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await new RewardNotificationsService(db).list(c.get('customerId'), { limit: q.data.limit, cursor: q.data.cursor, unreadOnly: q.data.unread === 'true' })));
});
loyaltyCustomerRoutes.get('/notifications/unread-count', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await new RewardNotificationsService(db).unreadCount(c.get('customerId'))));
});
loyaltyCustomerRoutes.post('/notifications/read-all', async (c) => withDb(c, async (db) => ok(c, await new RewardNotificationsService(db).markAllRead(c.get('customerId')))));
loyaltyCustomerRoutes.post('/notifications/:id/read', async (c) => withDb(c, async (db) => ok(c, await new RewardNotificationsService(db).markRead(c.get('customerId'), c.req.param('id')))));

function customerQrResponse(token: string) {
  return {
    token,
    expiresAt: new Date(Date.now() + CUSTOMER_QR_TOKEN_TTL_SECONDS * 1000).toISOString(),
  };
}

/** Issues (or re-issues, on rotation) a 24h identity QR bound to the customer's current revocation epoch. */
loyaltyCustomerRoutes.get('/customer-qr', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => {
    const customer = await createRepositories(db).customers.findById(c.get('customerId'));
    if (!customer) throw new AppError('Customer not found.', 404, 'NOT_FOUND');
    return ok(c, customerQrResponse(await signCustomerQrToken(customer.id, c.env.QR_TOKEN_SECRET, customer.qrRevocationEpoch)));
  });
});

/**
 * Revokes every customer QR issued so far (lost phone, screenshot shared) and returns a fresh one. Atomic epoch
 * increment: earlier tokens stop resolving immediately, the returned token is valid for the new epoch.
 */
loyaltyCustomerRoutes.post('/customer-qr/revoke', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => {
    const epoch = await createRepositories(db).customers.bumpQrRevocationEpoch(c.get('customerId'));
    if (epoch === undefined) throw new AppError('Customer not found.', 404, 'NOT_FOUND');
    return ok(c, customerQrResponse(await signCustomerQrToken(c.get('customerId'), c.env.QR_TOKEN_SECRET, epoch)));
  });
});

loyaltyCustomerRoutes.post('/actions/resolve-business', async (c) => {
  const body = await parseJsonBody(c.req.raw, resolveBusinessQrActionsSchema);
  return withDb(c, async (db) => {
    const repos = createRepositories(db);
    const result = await new LoyaltyActionResolver(repos, {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).resolveBusinessForCustomer({
      businessQrToken: body.businessQrToken,
      customerId: c.get('customerId'),
    });
    return ok(c, result);
  });
});

loyaltyCustomerRoutes.get('/recent-activity', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await customerRecentActivity(db, c.get('customerId'))));
});

loyaltyCustomerRoutes.get('/reward-wallet', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  const offset = z.string().regex(/^\d{1,6}$/).transform(Number)
    .pipe(z.number().int().min(0).max(CUSTOMER_REWARD_WALLET_MAX_OFFSET)).safeParse(c.req.query('offset') ?? '0');
  if (!offset.success) throw new AppError('Invalid wallet page.', 400, 'VALIDATION_ERROR');
  return withDb(c, async (db) => ok(c, await customerRewardWallet(db, c.get('customerId'), offset.data, redemptionSchedulingEnabled(c.env))));
});

loyaltyCustomerRoutes.get('/accounts', async (c) => {
  return withDb(c, async (db) => {
    const accounts = await new LoyaltyAccountService(db).listForCustomer(c.get('customerId'));
    return ok(c, accounts);
  });
});

loyaltyCustomerRoutes.get('/accounts/:businessId', async (c) => {
  return withDb(c, async (db) => {
    const summary = await new LoyaltyAccountService(db).getSummary(c.get('customerId'), c.req.param('businessId'));
    if (!summary) {
      throw new AppError('You are not enrolled in this loyalty program yet.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');
    }
    return ok(c, summary);
  });
});

// LPC-07: the customer's own view of this business's active programme (progress, public terms, rewards earned and waiting).
loyaltyCustomerRoutes.get('/accounts/:businessId/programme', async (c) => {
  const businessId = z.uuid().parse(c.req.param('businessId'));
  return withDb(c, async (db) => {
    const card = await customerProgrammeCard(db, { customerId: c.get('customerId'), businessId });
    return ok(c, redemptionSchedulingEnabled(c.env)
      ? { ...card, redemptionAvailability: await readActiveRedemptionAvailability(db, businessId) }
      : card);
  });
});

/**
 * OD-37: one image of the business's PUBLISHED card design (logo, background or product), for the customer's own card. The customer names a slot, never an
 * asset: the server resolves it from the active programme's published design, tenant-scoped, ready assets only, checksum re-verified. Same switch as the
 * business image routes (a generic 404 when off); private and nosniff.
 */
loyaltyCustomerRoutes.get('/accounts/:businessId/programme/media/:slot', async (c) => {
  if (!isBusinessAssetsEnabled(c.env)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const businessId = z.uuid().safeParse(c.req.param('businessId'));
  const slot = c.req.param('slot');
  if (!businessId.success || !isMediaSlot(slot)) throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (!c.env.ASSET_BUCKET) throw new AppError('Image storage is not configured.', 503, 'STORAGE_NOT_CONFIGURED');
  const store = new R2AssetStore(c.env.ASSET_BUCKET);
  const asset = await withDb(c, (db) => programmeMediaAsset(db, { customerId: c.get('customerId'), businessId: businessId.data, slot }));
  if (!asset) throw new AppError('Not found.', 404, 'NOT_FOUND');
  const object = await store.get({ businessId: asset.businessId, assetId: asset.id }).catch(() => { throw new AppError('Image storage failed.', 503, 'STORAGE_FAILED'); });
  if (!object) throw new AppError('Not found.', 404, 'NOT_FOUND');
  if (object.checksum !== asset.sha256) throw new AppError('Image storage failed.', 500, 'STORAGE_FAILED');
  return c.body(object.bytes as unknown as ArrayBuffer, 200, { 'Content-Type': asset.contentType, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
});

// Second entry point to the same join as POST /customer-memberships/join, which
// is the one to use (it also returns the membership). Kept for existing clients.
loyaltyCustomerRoutes.post('/join', async (c) => {
  const body = await parseJsonBody(c.req.raw, joinLoyaltyProgramSchema);
  return withDb(c, async (db) => {
    const repos = createRepositories(db);
    const qrCode = await new QrCodeService(repos, {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).resolveToken(body.qrToken);

    const result = await new CustomerMembershipService(db, { capacityEnforced: isStarterCapacityEnforced(c.env) }).join({
      customerId: c.get('customerId'),
      businessId: qrCode.businessId,
      onboardingSource: 'business_qr',
      onboardingReference: qrCode.id,
      attribution: { source: 'business_qr', branchId: qrCode.branchId, reference: qrCode.id },
      consentVersion: body.consentVersion,
      ...(body.idempotencyKey !== undefined ? { idempotencyKey: body.idempotencyKey } : {}),
    });

    return ok(c, toCustomerLoyaltyAccountDto(result.loyaltyAccount), 201);
  });
});

/** The one loyalty action reached via an anonymous QR token rather than a
 * businessId path param -- a customer scans the same physical code used for
 * feedback, so the token (not a business selection screen) is the natural
 * input here. */
loyaltyCustomerRoutes.post('/checkin', async (c) => {
  const body = await parseJsonBody(c.req.raw, checkinSchema);
  return withDb(c, async (db) => {
    const repos = createRepositories(db);
    const qrCode = await new QrCodeService(repos, {
      QR_TOKEN_SECRET: c.env.QR_TOKEN_SECRET,
      QR_TOKEN_SECRET_PREVIOUS: c.env.QR_TOKEN_SECRET_PREVIOUS,
    }).resolveToken(body.qrToken);
    const customerId = c.get('customerId');

    // Split 01: gate on an active, consistent membership BEFORE any check-in
    // side effect (velocity counters, visit-proof verification, the KV
    // cooldown below). A non-member's scan must not consume the cooldown, or
    // the "join, then check in" call that follows is answered with the new
    // account unchanged and zero points. recordCheckin re-checks inside its
    // transaction; this is a gate, not the authoritative guard.
    await new LoyaltyAccountService(db).assertCheckinReady(customerId, qrCode.businessId);

    // Continuing Development Block 4.1 (S5.4/S5.5). Same velocity pattern as
    // qr.routes.ts's feedback submit -- see fraud/velocity-tracker.ts for why
    // this is a KV layer distinct from this router's own PUBLIC_RATE_LIMITER.
    const velocity = new VelocityTracker(c.env.CACHE, c.env.FRAUD_DETECTION_SALT);
    // This is an authenticated route reached through the web Worker. Key the
    // velocity signal by the verified customer instead of the network hop;
    // otherwise every customer can share the web Worker's address and trip
    // one platform-wide counter.
    const ip = `customer:${customerId}`;

    const breach = await velocity.checkVelocity({
      eventType: 'loyalty_checkin',
      ip,
      deviceSignal: body.deviceSignal,
      deviceLimits: CHECKIN_DEVICE_VELOCITY,
      ipLimits: CHECKIN_IP_VELOCITY,
    });
    if (breach) {
      await repos.fraudSignals.create({
        businessId: qrCode.businessId,
        branchId: qrCode.branchId,
        feedbackId: null,
        signalType: 'velocity',
        reasonCode: `${breach.subjectType}_velocity_exceeded`,
        severity: 'medium',
        metadata: {
          subjectType: breach.subjectType,
          subjectHash: breach.subjectHash,
          count: breach.count,
          windowSeconds: breach.windowSeconds,
          threshold: breach.threshold,
        },
      });
      throw new AppError('Too many check-in attempts. Please try again later.', 429, 'VELOCITY_LIMITED');
    }

    // Continuing Development Block 4.3.2 (S5.3 visit verification). Runs
    // once here, before the cooldown branch below (which has two different
    // exit paths -- early return on cooldown, or fall through to
    // recordCheckin) rather than after -- keeps this check independent of
    // which path check-in takes instead of duplicating it in both branches
    // or restructuring the existing cooldown return. Advisory only, same
    // "never blocks, log only the failure" reasoning as qr.routes.ts's own
    // feedback-submit wiring -- see that file's comment for the full
    // reasoning (no reward system exists yet for verification to gate).
    // feedbackId: null, matching every other fraud signal already recorded
    // on this route -- a check-in isn't feedback, there is no row to link.
    //
    // Block 5.2 (S5.7) reads the verified session id out of `metadata` and
    // carries it into recordCheckin below, for the one-reward-per-visit
    // dedup. `metadata` is `Record<string, unknown>` by design --
    // VisitVerificationResult is a provider-agnostic contract, see
    // visit-verification.ts's own doc comment -- so `sessionId` is narrowed
    // with a runtime `typeof` check rather than trusted as `string`; a
    // future provider that omits or reshapes it just leaves visitSessionId
    // undefined instead of throwing.
    let visitSessionId: string | undefined;
    if (body.visitProof) {
      const verification = await new VisitSessionService(repos).verify(
        qrCode.businessId,
        qrCode.branchId,
        body.visitProof,
      );
      if (verification.verified) {
        const sessionId = verification.metadata?.sessionId;
        visitSessionId = typeof sessionId === 'string' ? sessionId : undefined;
      } else {
        await repos.fraudSignals.create({
          businessId: qrCode.businessId,
          branchId: qrCode.branchId,
          feedbackId: null,
          signalType: 'visit_verification',
          reasonCode: verification.reasonCode ?? 'invalid_or_expired',
          severity: 'low',
          metadata: { proof: body.visitProof },
        });
      }
    }

    // Cooldown IS enforced here, unlike feedback's signal-only cooldown --
    // see CHECKIN_COOLDOWN_SECONDS's doc comment: check-in points are real,
    // already-live value today (unlike feedback, which has no reward yet to
    // withhold), so a rapid repeat scan must not mint more of them. Keyed by
    // customerId, not device -- this is the one call site with an actual
    // verified identity (customerAuthenticate), and the real fraud pattern
    // is "the same loyalty member scanning repeatedly," not "the same
    // device" (a shared family device checking in two different members'
    // accounts back to back is legitimate and must not cool either down).
    // Scoped to branchId, not businessId (S5.5 lists branch as its own
    // cooldown dimension) -- a customer checking in at a DIFFERENT branch of
    // the same multi-branch business a few hours later is a genuinely
    // separate real visit and must not be suppressed by the first branch's
    // cooldown; only a repeat scan at the SAME branch should cool down.
    const cooldown = await velocity.checkAndStartCooldown({
      eventType: 'loyalty_checkin',
      subjectValue: `${customerId}:${qrCode.branchId}`,
      windowSeconds: CHECKIN_COOLDOWN_SECONDS,
    });

    if (cooldown.inCooldown) {
      const existing = await repos.loyaltyAccounts.findByCustomerAndBusiness(customerId, qrCode.businessId);
      if (existing) {
        await repos.fraudSignals.create({
          businessId: qrCode.businessId,
          branchId: qrCode.branchId,
          feedbackId: null,
          signalType: 'cooldown',
          reasonCode: 'checkin_cooldown',
          severity: 'low',
          metadata: { customerId, windowSeconds: CHECKIN_COOLDOWN_SECONDS },
        });
        return ok(c, existing);
      }
      // A previous attempt can reserve the KV cooldown and then fail before
      // recordCheckin commits. No account means no points were awarded, so
      // retry the idempotent database operation instead of locking a new
      // customer out for four hours.
    }

    const account = await new LoyaltyAccountService(db).recordCheckin(
      customerId,
      qrCode.businessId,
      qrCode.id,
      visitSessionId,
    );
    return ok(c, account);
  });
});

/** Tier ladder for a business -- the customer app needs this to render "N
 * points to Gold" progress, not just the account's currently-assigned tier.
 * No permission gate (unlike the staff GET /loyalty/tiers) since any
 * authenticated customer viewing their own account should see the full
 * ladder they're progressing through. */
loyaltyCustomerRoutes.get('/tiers/:businessId', async (c) => {
  return withDb(c, async (db) => {
    const tiers = await new LoyaltyTierService(createRepositories(db)).list(c.req.param('businessId'));
    return ok(c, tiers);
  });
});

loyaltyCustomerRoutes.get('/rewards/:businessId', async (c) => {
  return withDb(c, async (db) => {
    const rewards = await new LoyaltyRewardService(createRepositories(db)).list(c.req.param('businessId'));
    return ok(c, rewards);
  });
});

loyaltyCustomerRoutes.post('/accounts/:businessId/redeem', async (c) => {
  const body = await parseJsonBody(c.req.raw, redeemRewardSchema);
  const businessId = c.req.param('businessId');
  return withDb(c, async (db) => {
    // Continuing Development Block 2 -- feedbackId/visitProof/branchId are
    // all optional (RedemptionReferenceInput's own default {} covers a
    // request that sends none of them), so this widening is backward
    // compatible with every existing caller.
    const result = await new LoyaltyRedemptionService(db, redemptionSchedulingEnabled(c.env)).redeem(c.get('customerId'), businessId, body.rewardId, {
      feedbackId: body.feedbackId,
      visitProof: body.visitProof,
      branchId: body.branchId,
    });

    // Notify STAFF, not the customer -- a staff member needs to know a code
    // is waiting to be confirmed at the counter. Same "after the redeem()
    // transaction has committed" ordering as every other trigger in this
    // module. loyalty:serve is held by all four default roles (including
    // Staff -- confirming a redemption is a front-counter task), so no
    // permission filter narrows this broadcast. Uses its own fresh
    // connection (runInBackground), not the outer `repos` -- see that
    // helper's doc comment for why reusing it races withDb's own close().
    c.executionCtx.waitUntil(
      runInBackground(c.env.HYPERDRIVE, async (repos) => {
        const [reward, business] = await Promise.all([
          repos.loyaltyRewards.findById(body.rewardId, businessId),
          repos.businesses.findById(businessId),
        ]);
        if (!reward || !business) return;
        const notifications = new NotificationService(repos, c.env.JOBS);
        await notifications.notifyBusinessStaff(businessId, {
          eventType: 'redemption_pending',
          businessName: business.name,
          rewardName: reward.name,
          redemptionCode: result.redemptionCode,
        });
      }),
    );

    return ok(c, result, 201);
  });
});

/**
 * Continuing Development Block 2 (S6.4 prerequisite -- the Block 6.9
 * roadmap item calling this "the issue endpoint" assumed it already existed;
 * reading this file end to end confirmed it didn't. Closing that gap is
 * necessary, not optional, for "thread a reference into the issue endpoint"
 * to mean anything real -- the same kind of disclosed widening Block 6.9
 * itself made when it went from schema-only to full config-API wiring).
 *
 * Mirrors /redeem immediately above exactly -- schema validation via
 * issueRewardSchema (redeemRewardSchema's non-points sibling), the identical
 * feedbackId/visitProof/branchId passthrough, and the identical staff
 * notification block, reusing 'redemption_pending' as the eventType rather
 * than inventing a new one: confirmRedemption() is already the SAME staff-
 * side confirmation step for both reward kinds (see that method's own Block
 * 6.2 comment -- "one confirmation path for staff regardless of which
 * reward type is behind the code"), so from staff's perspective this is the
 * identical action ("a code is waiting to be confirmed at the counter") and
 * warrants the identical notification, not a parallel type.
 */
loyaltyCustomerRoutes.post('/accounts/:businessId/issue', async (c) => {
  const body = await parseJsonBody(c.req.raw, issueRewardSchema);
  const businessId = c.req.param('businessId');
  return withDb(c, async (db) => {
    const result = await new LoyaltyRedemptionService(db, redemptionSchedulingEnabled(c.env)).issue(c.get('customerId'), businessId, body.rewardId, {
      feedbackId: body.feedbackId,
      visitProof: body.visitProof,
      branchId: body.branchId,
    });

    c.executionCtx.waitUntil(
      runInBackground(c.env.HYPERDRIVE, async (repos) => {
        const [reward, business] = await Promise.all([
          repos.loyaltyRewards.findById(body.rewardId, businessId),
          repos.businesses.findById(businessId),
        ]);
        if (!reward || !business) return;
        const notifications = new NotificationService(repos, c.env.JOBS);
        await notifications.notifyBusinessStaff(businessId, {
          eventType: 'redemption_pending',
          businessName: business.name,
          rewardName: reward.name,
          redemptionCode: result.redemptionCode,
        });
      }),
    );

    return ok(c, result, 201);
  });
});

// ---- Notification preferences (Notifications Block 4) ---------------------
// Self-service, no permission concept for customers (there is no RBAC on
// this identity system at all, see ARCHITECTURE.md's Multi-Tenancy Model) --
// any authenticated customer manages their own preferences, scoped per
// business the same way loyalty accounts already are.

loyaltyCustomerRoutes.get('/notification-preferences/:businessId', async (c) => {
  return withDb(c, async (db) => {
    const repos = createRepositories(db);
    const service = new NotificationService(repos, c.env.JOBS);
    const preferences = await service.listMaterializedPreferences(
      c.req.param('businessId'),
      { customerId: c.get('customerId') },
      CUSTOMER_NOTIFICATION_EVENT_TYPES,
    );
    return ok(c, preferences);
  });
});

loyaltyCustomerRoutes.patch('/notification-preferences/:businessId', async (c) => {
  const body = await parseJsonBody(c.req.raw, updateNotificationPreferencesSchema);
  const businessId = c.req.param('businessId');
  return withDb(c, async (db) => {
    const repos = createRepositories(db);
    const recipient = { customerId: c.get('customerId') };

    for (const pref of body.preferences) {
      await repos.notificationPreferences.setPreference(
        businessId,
        recipient,
        pref.eventType,
        pref.channel,
        pref.enabled,
      );
    }

    const service = new NotificationService(repos, c.env.JOBS);
    const preferences = await service.listMaterializedPreferences(
      businessId,
      recipient,
      CUSTOMER_NOTIFICATION_EVENT_TYPES,
    );
    return ok(c, preferences);
  });
});

/**
 * GCLAP-01E block E2: the customer's own global notification categories. The customer id always comes from the verified token; no route takes a customer or
 * business id. These switches only restrict: business consent and per-business preferences (above) are separate, second layers and are never changed here.
 */
loyaltyCustomerRoutes.get('/notification-categories', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await new CustomerNotificationCategoriesService(db).read(c.get('customerId'))));
});

loyaltyCustomerRoutes.put('/notification-categories', async (c) => {
  const body = await parseJsonBody(c.req.raw, updateCustomerNotificationCategoriesSchema);
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await new CustomerNotificationCategoriesService(db).update(c.get('customerId'), body.categories)));
});

loyaltyCustomerRoutes.post('/notification-categories/enable-all', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await new CustomerNotificationCategoriesService(db).setAll(c.get('customerId'), true)));
});

loyaltyCustomerRoutes.post('/notification-categories/disable-all', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, await new CustomerNotificationCategoriesService(db).setAll(c.get('customerId'), false)));
});

/** GCLAP-01: the customer's own active sign-ins (read-only). The customer id comes only from the verified token. */
loyaltyCustomerRoutes.get('/sessions', async (c) => {
  c.header('Cache-Control', 'private, no-store');
  return withDb(c, async (db) => ok(c, { items: await listCustomerDeviceSessions(db, c.get('customerId')) }));
});
