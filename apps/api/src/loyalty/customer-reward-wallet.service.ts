import { AppError } from '../lib/errors';
import { prepareRedemptionAvailability } from './redemption-schedule.service';
import { and, asc, desc, eq, ne, or, sql } from 'drizzle-orm';
import type {
  CustomerRewardWalletDto,
  RewardWalletBusiness,
  RewardWalletCouponState,
  RewardWalletOffer,
  RewardWalletPlaces,
  RewardWalletRecord,
} from '@echo-grid-feedback/shared-types';
import { loadPublishedBusinessHours, loadPublishedBusinessLogos, type PublicHoursDay } from '../business-profile/public-profile.read';
import { evaluateMembershipGate } from '../customer-relationships/membership-gate';
import type { Database, Db } from '../db/client';
import {
  branches,
  businessCustomerMemberships,
  businesses,
  loyaltyAccounts,
  loyaltyCardDesigns,
  loyaltyProgramEntitlements,
  loyaltyProgramProgress,
  loyaltyPrograms,
  loyaltyProgramVersions,
  loyaltyRewards,
  loyaltyTransactions,
} from '../db/schema';
import { createRepositories } from '../repositories';
import { LoyaltyRedemptionService } from './loyalty-redemption.service';
import { customerProgrammeCard, programmeCardForOwnedProgress } from './programs/programme-card.service';

export const CUSTOMER_REWARD_WALLET_PAGE_SIZE = 12;
export const CUSTOMER_REWARD_WALLET_MAX_OFFSET = 100_000;
const HISTORY_LIMIT = 40;
const date = (value: Date | null) => value?.toISOString() ?? null;
const noPlaces = (): RewardWalletPlaces => ({ scope: 'unavailable', branches: [] });

type Place = RewardWalletPlaces['branches'][number] & { id: string };

export function rewardWalletPlaces(branchId: string | null, locations: readonly Place[]): RewardWalletPlaces {
  const matches = branchId ? locations.filter((b) => b.id === branchId) : locations;
  return {
    scope: matches.length === 0 ? 'unavailable' : branchId ? 'restricted' : 'all',
    branches: matches.map(({ name, address }) => ({ name, address })),
  };
}

export function rewardWalletRecordState(
  source: RewardWalletRecord['source'],
  status: string | null,
  confirmedAt: Date | null,
  expiresAt: Date | null,
  hasCode: boolean,
  now: Date,
): RewardWalletCouponState {
  if (status === 'reversed' || status === 'cancelled' || status === 'expired') return status;
  if (status === 'redeemed' || confirmedAt !== null) return 'redeemed';
  if (source === 'programme') return status === 'available'
    ? expiresAt && expiresAt <= now ? 'expired' : 'available'
    : 'unavailable';
  if (status === 'pending') return 'reserved';
  if (status === 'issued') return 'issued';
  if (source === 'points' && status === null && hasCode) return 'reserved';
  return 'unavailable';
}

type WalletAccount = typeof loyaltyAccounts.$inferSelect;
type Membership = Pick<typeof businessCustomerMemberships.$inferSelect, 'id' | 'status'>;
type Business = Pick<typeof businesses.$inferSelect, 'id' | 'name' | 'status' | 'isDeleted' | 'defaultCurrency'>;

async function walletBusiness(
  db: Db,
  row: { account: WalletAccount; business: Business; membership: Membership | null },
  logoAssetId: string | undefined,
  businessHours: PublicHoursDay[],
  now: Date,
  enforceSchedule = false,
): Promise<RewardWalletBusiness> {
  const { account, business, membership } = row;
  const businessId = business.id;
  const scope = { customerId: account.customerId, businessId };
  const businessAvailable = business.status === 'active' && !business.isDeleted;
  const canRedeem = businessAvailable && evaluateMembershipGate(membership ?? undefined, account, 'redeem').ok;
  const repos = createRepositories(db);

  const [card, rewardDefinitions, tiers, branchRows, previousProgrammes, entitlementRows, transactionRows] = await Promise.all([
    businessAvailable ? customerProgrammeCard(db, { ...scope, now, omitEarnedRewards: true }) : null,
    // Existing customer catalogue is active-only, never sending drafts/retired definitions.
    businessAvailable ? repos.loyaltyRewards.listForBusiness(businessId) : [],
    businessAvailable ? repos.loyaltyTiers.listForBusiness(businessId) : [],
    canRedeem ? db.select({
      id: branches.id, name: branches.name, line1: branches.addressLine1, line2: branches.addressLine2,
      city: branches.city, region: branches.stateProvince, postal: branches.postalCode, country: branches.countryCode,
    }).from(branches).where(and(eq(branches.businessId, businessId), eq(branches.status, 'active'), eq(branches.isDeleted, false)))
      .orderBy(asc(branches.name), asc(branches.id)) : [],
    db.select({
      id: loyaltyPrograms.id,
      type: loyaltyPrograms.type,
      name: sql<string | null>`${loyaltyCardDesigns.design}->>'programmeName'`,
      config: loyaltyProgramVersions.config,
      counters: loyaltyProgramProgress.counters,
      frozenAt: loyaltyProgramProgress.frozenAt,
    }).from(loyaltyPrograms)
      .leftJoin(loyaltyProgramVersions, and(
        eq(loyaltyProgramVersions.programId, loyaltyPrograms.id), eq(loyaltyProgramVersions.businessId, businessId),
        eq(loyaltyProgramVersions.version, loyaltyPrograms.currentVersion),
      ))
      .leftJoin(loyaltyProgramProgress, and(
        eq(loyaltyProgramProgress.programId, loyaltyPrograms.id), eq(loyaltyProgramProgress.businessId, businessId),
        eq(loyaltyProgramProgress.loyaltyAccountId, account.id), eq(loyaltyProgramProgress.customerId, account.customerId),
      ))
      .leftJoin(loyaltyCardDesigns, and(eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.programId, loyaltyPrograms.id), eq(loyaltyCardDesigns.status, 'published')))
      .where(and(
        eq(loyaltyPrograms.businessId, businessId),
        ne(loyaltyPrograms.type, 'LP-08'),
        or(eq(loyaltyPrograms.status, 'inactive'), eq(loyaltyPrograms.status, 'retired')),
        or(
          sql`exists (select 1 from ${loyaltyProgramProgress} where ${loyaltyProgramProgress.programId} = ${loyaltyPrograms.id} and ${loyaltyProgramProgress.businessId} = ${businessId} and ${loyaltyProgramProgress.loyaltyAccountId} = ${account.id} and ${loyaltyProgramProgress.customerId} = ${account.customerId})`,
          sql`exists (select 1 from ${loyaltyProgramEntitlements} where ${loyaltyProgramEntitlements.programId} = ${loyaltyPrograms.id} and ${loyaltyProgramEntitlements.loyaltyAccountId} = ${account.id})`,
          sql`exists (select 1 from ${loyaltyTransactions} where ${loyaltyTransactions.programId} = ${loyaltyPrograms.id} and ${loyaltyTransactions.loyaltyAccountId} = ${account.id})`,
        ),
      )).orderBy(desc(loyaltyPrograms.deactivatedAt), asc(loyaltyPrograms.id)),
    db.select({
      status: loyaltyProgramEntitlements.status,
      rewardId: loyaltyProgramEntitlements.rewardId,
      programId: loyaltyProgramEntitlements.programId,
      earnedAt: loyaltyProgramEntitlements.earnedAt,
      expiresAt: loyaltyProgramEntitlements.expiresAt,
      redeemedAt: loyaltyProgramEntitlements.redeemedAt,
      name: loyaltyRewards.name, description: loyaltyRewards.description, branchId: loyaltyRewards.branchId,
      deleted: loyaltyRewards.isDeleted, programType: loyaltyPrograms.type,
    }).from(loyaltyProgramEntitlements)
      .innerJoin(loyaltyRewards, and(eq(loyaltyRewards.id, loyaltyProgramEntitlements.rewardId), eq(loyaltyRewards.businessId, businessId)))
      .innerJoin(loyaltyPrograms, and(eq(loyaltyPrograms.id, loyaltyProgramEntitlements.programId), eq(loyaltyPrograms.businessId, businessId)))
      .where(and(eq(loyaltyProgramEntitlements.businessId, businessId), eq(loyaltyProgramEntitlements.loyaltyAccountId, account.id)))
      // Eldest currently valid entitlements are never hidden behind newer history.
      .orderBy(desc(sql<boolean>`${loyaltyProgramEntitlements.status} = 'available' AND (${loyaltyProgramEntitlements.expiresAt} IS NULL OR ${loyaltyProgramEntitlements.expiresAt} > ${now.toISOString()}::timestamptz)`),
        desc(loyaltyProgramEntitlements.earnedAt), desc(loyaltyProgramEntitlements.id)).limit(HISTORY_LIMIT + 1),
    db.select({
      status: loyaltyTransactions.issuanceStatus, issuedAt: loyaltyTransactions.createdAt,
      redeemedAt: loyaltyTransactions.redemptionConfirmedAt, points: loyaltyTransactions.points,
      hasCode: sql<boolean>`${loyaltyTransactions.redemptionCode} IS NOT NULL`,
      name: loyaltyRewards.name, description: loyaltyRewards.description, branchId: loyaltyRewards.branchId,
      deleted: loyaltyRewards.isDeleted, programType: loyaltyPrograms.type,
    }).from(loyaltyTransactions)
      .leftJoin(loyaltyRewards, and(eq(loyaltyRewards.id, loyaltyTransactions.relatedRewardId), eq(loyaltyRewards.businessId, businessId)))
      .leftJoin(loyaltyPrograms, and(eq(loyaltyPrograms.id, loyaltyTransactions.programId), eq(loyaltyPrograms.businessId, businessId)))
      .where(and(eq(loyaltyTransactions.loyaltyAccountId, account.id), eq(loyaltyTransactions.type, 'redemption')))
      .orderBy(desc(sql<boolean>`coalesce(${loyaltyTransactions.issuanceStatus} = 'issued', ${loyaltyTransactions.redemptionConfirmedAt} IS NULL)`),
        desc(loyaltyTransactions.createdAt), desc(loyaltyTransactions.id)).limit(HISTORY_LIMIT + 1),
  ]);

  const branchesForWallet = branchRows.map(({ id, name, ...address }) => ({
    id, name, address: Object.values(address).filter((v): v is string => Boolean(v?.trim())),
  }));
  const redemption = new LoyaltyRedemptionService(db);
  const redemptionAvailability = enforceSchedule
    ? await prepareRedemptionAvailability(db, businessId, [...new Set(entitlementRows
      .filter((row) => row.status === 'available').map((row) => row.programId))])
    : undefined;
  const offers: RewardWalletOffer[] = [];
  // Bounded account-page concurrency and no per-offer connection fan-out. Existing rule checks
  // need zero queries for ordinary catalogue rows and their original small reads for capped ones.
  // The catalogue supplies cost order but ties are unspecified by PostgreSQL.
  // Resolve them in the wallet without changing other catalogue consumers or eligibility.
  rewardDefinitions.sort((a, b) => {
    const left = a.pointsCost ?? Number.POSITIVE_INFINITY;
    const right = b.pointsCost ?? Number.POSITIVE_INFINITY;
    if (left !== right) return left < right ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  for (const r of rewardDefinitions) {
    const places = rewardWalletPlaces(r.branchId, branchesForWallet);
    const availability = redemptionAvailability?.({ rewardId: r.id, branchId: r.branchId ?? undefined });
    offers.push({
      ...(availability ? { redemptionAvailability: availability } : {}),
      id: r.id, name: r.name, description: r.description, pointsCost: r.pointsCost,
      startsAt: date(r.startDate), expiresAt: date(r.expiryDate), places,
      state: await redemption.previewPointsReward(r, account, canRedeem && places.scope !== 'unavailable', now),
    });
  }

  const activeAvailability = redemptionAvailability?.();
  const records: RewardWalletRecord[] = [
    ...entitlementRows.slice(0, HISTORY_LIMIT).map((row): RewardWalletRecord => {
      const state = rewardWalletRecordState('programme', row.status, row.redeemedAt, row.expiresAt, false, now);
      const places = row.deleted || state !== 'available' ? noPlaces() : rewardWalletPlaces(row.branchId, branchesForWallet);
      const availability = state === 'available' ? redemptionAvailability?.({ rewardId: row.rewardId, branchId: row.branchId ?? undefined }, row.programId) : undefined;
      return {
        ...(availability ? { redemptionAvailability: availability } : {}),
        source: 'programme', state, name: row.name, description: row.description, programmeType: row.programType,
        earnedAt: date(row.earnedAt), issuedAt: null, redeemedAt: date(row.redeemedAt), expiresAt: date(row.expiresAt),
        pointsUsed: null, places, canVisit: canRedeem && state === 'available' && places.scope !== 'unavailable',
      };
    }),
    ...transactionRows.slice(0, HISTORY_LIMIT).map((row): RewardWalletRecord => {
      const source = row.status === null || row.points < 0 ? 'points' : 'coupon';
      const state = rewardWalletRecordState(source, row.status, row.redeemedAt, null, row.hasCode, now);
      // Coupon issuance has persisted status and confirmation but no separate expiry date or
      // confirmation branch on the ledger. Campaign expiry must not be misrepresented as coupon expiry.
      const places = row.deleted !== false || (state !== 'issued' && !(source === 'points' && state === 'reserved')) ? noPlaces() : rewardWalletPlaces(row.branchId, branchesForWallet);
      return {
        source, state, name: row.name, description: row.description, programmeType: row.programType,
        earnedAt: null, issuedAt: date(row.issuedAt), redeemedAt: date(row.redeemedAt), expiresAt: null,
        pointsUsed: row.points < 0 ? -row.points : null, places,
        canVisit: canRedeem && row.hasCode && (state === 'issued' || (source === 'points' && state === 'reserved')) && places.scope !== 'unavailable',
      };
    }),
  ].sort((a, b) => (b.redeemedAt ?? b.earnedAt ?? b.issuedAt ?? '').localeCompare(a.redeemedAt ?? a.earnedAt ?? a.issuedAt ?? ''));

  const former: RewardWalletBusiness['previousProgrammes'] = [];
  for (const row of previousProgrammes) {
    const { id, type, name, config, counters, frozenAt } = row;
    const basis = { id, type, name };
    // Do not manufacture progress for programmes without personal frozen counters,
    // and never render a prior points programme with today's shared merchant balance.
    if (!config || !counters || !frozenAt || type === 'LP-02' || type === 'LP-03' || type === 'LP-06') {
      former.push(basis);
      continue;
    }
    const snapshot = await programmeCardForOwnedProgress(db, {
      businessId, programme: { programId: id, type, config }, counters,
      currency: business.defaultCurrency, now: frozenAt, includeMedia: false,
    });
    former.push({ ...basis, snapshot: { ...snapshot, earnedRewards: [] }, frozenAt: frozenAt.toISOString() });
  }

  const currentTier = tiers.filter((tier) => tier.minPoints <= account.points).sort((a, b) => b.minPoints - a.minPoints)[0];
  const nextTier = tiers.filter((tier) => tier.minPoints > account.points).sort((a, b) => a.minPoints - b.minPoints)[0];
  return {
    businessId, name: business.isDeleted ? null : business.name, logoAssetId: logoAssetId ?? null,
    points: account.points, canRedeem, businessAvailable, businessHours,
    ...(activeAvailability ? { redemptionAvailability: activeAvailability } : {}),
    programme: card ? {
      ...card,
      // Wallet records show eligible entitlements independently, including ones earned under
      // earlier programmes. Do not attribute those to the currently active card.
      earnedRewards: [],
    } : null,
    previousProgrammes: former, tiers: tiers.length ? {
      current: currentTier?.name ?? null,
      next: nextTier ? { name: nextTier.name, minimum: nextTier.minPoints, remaining: nextTier.minPoints - account.points } : null,
    } : null,
    offers, records, moreHistory: entitlementRows.length > HISTORY_LIMIT || transactionRows.length > HISTORY_LIMIT,
  };
}

/** Session-derived identity only. Every subsequent query is rooted in this customer's own account
 * and uses an explicit business scope; there is no arbitrary customer, account or business input. */
export async function customerRewardWallet(db: Database, customerId: string, offset: number, enforceSchedule = false): Promise<CustomerRewardWalletDto> {
  // A single coherent snapshot makes a preview honest, but never spends or reserves anything.
  return db.transaction((tx) => readRewardWallet(tx, customerId, offset, enforceSchedule), { isolationLevel: 'repeatable read', accessMode: 'read only' });
}

async function readRewardWallet(db: Db, customerId: string, offset: number, enforceSchedule: boolean): Promise<CustomerRewardWalletDto> {
  const rows = await db.select({
    account: loyaltyAccounts,
    business: { id: businesses.id, name: businesses.name, status: businesses.status, isDeleted: businesses.isDeleted, defaultCurrency: businesses.defaultCurrency },
    membership: { id: businessCustomerMemberships.id, status: businessCustomerMemberships.status },
  }).from(loyaltyAccounts)
    .innerJoin(businesses, eq(businesses.id, loyaltyAccounts.businessId))
    .leftJoin(businessCustomerMemberships, and(
      eq(businessCustomerMemberships.businessId, businesses.id), eq(businessCustomerMemberships.customerId, customerId),
    ))
    .where(and(eq(loyaltyAccounts.customerId, customerId), eq(loyaltyAccounts.isDeleted, false)))
    .orderBy(desc(sql<boolean>`${loyaltyAccounts.status} = 'active'`), asc(businesses.name), asc(loyaltyAccounts.id))
    .limit(CUSTOMER_REWARD_WALLET_PAGE_SIZE + 1).offset(offset);
  const page = rows.slice(0, CUSTOMER_REWARD_WALLET_PAGE_SIZE);
  const businessIds = page.map((r) => r.business.id);
  const [logos, hours] = await Promise.all([
    loadPublishedBusinessLogos(db, businessIds),
    loadPublishedBusinessHours(db, businessIds),
  ]);
  const now = new Date();
  const entries: RewardWalletBusiness[] = [];
  for (const row of page) entries.push(await walletBusiness(db, row, logos.get(row.business.id), hours.get(row.business.id) ?? [], now, enforceSchedule));
  return { businesses: entries, hasMore: rows.length > CUSTOMER_REWARD_WALLET_PAGE_SIZE };
}

// LOY-CAM-01B: an authenticated management route supplies the tenant and account.
// Never call the multi-business customer wallet and filter its result afterwards.
export async function businessAccountRewards(db: Database, businessId: string, accountId: string, enforceSchedule = false) {
  return db.transaction(async (tx) => {
    const [row] = await tx.select({
      account: loyaltyAccounts,
      business: { id: businesses.id, name: businesses.name, status: businesses.status, isDeleted: businesses.isDeleted, defaultCurrency: businesses.defaultCurrency },
      membership: { id: businessCustomerMemberships.id, status: businessCustomerMemberships.status },
    }).from(loyaltyAccounts)
      .innerJoin(businesses, eq(businesses.id, loyaltyAccounts.businessId))
      .innerJoin(businessCustomerMemberships, and(
        eq(businessCustomerMemberships.businessId, businessId),
        eq(businessCustomerMemberships.customerId, loyaltyAccounts.customerId),
      ))
      .where(and(eq(loyaltyAccounts.id, accountId), eq(loyaltyAccounts.businessId, businessId), eq(loyaltyAccounts.isDeleted, false)))
      .limit(1);
    if (!row) throw new AppError('Loyalty account not found.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');
    const wallet = await walletBusiness(tx, row, undefined, [], new Date(), enforceSchedule);
    return { accountId, businessId, canRedeem: wallet.canRedeem, offers: wallet.offers, records: wallet.records, moreHistory: wallet.moreHistory };
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
}
