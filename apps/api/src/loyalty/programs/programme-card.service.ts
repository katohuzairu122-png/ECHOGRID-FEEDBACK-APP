import { and, eq, inArray } from 'drizzle-orm';
import { programmeCardView, type CardFaceDesign, type LoyaltyProgramType, type ProgrammeCardView } from '@echo-grid-feedback/shared-types';
import type { Database, Db } from '../../db/client';
import { businesses, loyaltyAccounts, loyaltyCardDesigns, loyaltyProgramProgress, loyaltyRewards } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { businessAssets } from '../../db/schema';
import { CASHIER_CARD_MEDIA_KINDS, MEDIA_SLOTS, mediaAssetIdFor, type CashierCardMediaSlot, type MediaSlot } from './programme-media';
import { listAvailableEntitlements } from './entitlement.service';
import { resolveActiveProgramme } from './program.service';

export interface CustomerProgrammeCard {
  currency: string;
  /** null when the business earns under its original points settings, or has no active programme. */
  programme: { type: string; view: ProgrammeCardView; rewardNames: Record<string, string> } | null;
  /** The published visual design (visual keys only, no asset ids), or null. */
  design: CardFaceDesign | null;
  /** Which image slots of the published design have a ready asset the customer may be shown (never an asset id): fetched through the programme media route. */
  imageSlots: MediaSlot[];
  /** Rewards this customer has earned and not yet received: names and expiry only, never an entitlement id. */
  earnedRewards: { rewardName: string; expiresAt: Date | null }[];
}

/**
 * LPC-07: what a customer sees about the business's active programme: their own progress and the programme's public terms. Identity comes from the
 * authenticated session (never a parameter); the account must be this customer's own at this business.
 */
export async function customerProgrammeCard(db: Db, input: { customerId: string; businessId: string; now?: Date; omitEarnedRewards?: boolean }): Promise<CustomerProgrammeCard> {
  const [account] = await db
    .select({ id: loyaltyAccounts.id })
    .from(loyaltyAccounts)
    .where(and(eq(loyaltyAccounts.customerId, input.customerId), eq(loyaltyAccounts.businessId, input.businessId)))
    .limit(1);
  if (!account) throw new AppError('You are not enrolled in this loyalty program yet.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');

  const [business] = await db.select({ currency: businesses.defaultCurrency }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
  const currency = business?.currency ?? 'USD';
  const earned = input.omitEarnedRewards ? [] : await listAvailableEntitlements(db, { businessId: input.businessId, accountId: account.id });
  const earnedRewards = earned.map((e) => ({ rewardName: e.rewardName, expiresAt: e.expiresAt }));

  const resolved = await resolveActiveProgramme(db, input.businessId);
  if (resolved.kind !== 'programme') return { currency, programme: null, design: null, imageSlots: [], earnedRewards };

  const [progress] = await db
    .select({ counters: loyaltyProgramProgress.counters, frozenAt: loyaltyProgramProgress.frozenAt })
    .from(loyaltyProgramProgress)
    .where(and(eq(loyaltyProgramProgress.programId, resolved.programId), eq(loyaltyProgramProgress.loyaltyAccountId, account.id)))
    .limit(1);
  return {
    ...await programmeCardForOwnedProgress(db, {
      businessId: input.businessId, programme: resolved, counters: progress?.frozenAt ? {} : progress?.counters,
      currency, now: input.now ?? new Date(), includeMedia: true,
    }),
    earnedRewards,
  };
}

/** One presenter for approved active and historical card shapes. The caller must have already
 * obtained the programme configuration and counters from the same customer's authorized scope. */
export async function programmeCardForOwnedProgress(db: Db, input: {
  businessId: string;
  programme: { type: LoyaltyProgramType; programId: string; config: Record<string, unknown> };
  counters: Record<string, unknown> | undefined;
  currency: string;
  now: Date;
  includeMedia: boolean;
}): Promise<Omit<CustomerProgrammeCard, 'earnedRewards'>> {
  const { businessId, programme, counters, currency, now, includeMedia } = input;
  const view = programmeCardView(programme.type, programme.config, counters, currency, now);
  if (!view) return { currency, programme: null, design: null, imageSlots: [] };

  const ids = rewardIdsOf(view);
  const rows = ids.length
    ? await db.select({ id: loyaltyRewards.id, name: loyaltyRewards.name }).from(loyaltyRewards).where(and(eq(loyaltyRewards.businessId, businessId), inArray(loyaltyRewards.id, ids)))
    : [];
  const design = await publishedFace(db, businessId, programme.programId);
  const imageSlots = design && includeMedia ? await readyImageSlots(db, businessId, programme.programId) : [];
  return { currency, programme: { type: programme.type, view, rewardNames: Object.fromEntries(rows.map((r) => [r.id, r.name])) }, design, imageSlots };
}

function rewardIdsOf(view: ProgrammeCardView): string[] {
  switch (view.kind) {
    case 'stamps':
    case 'streak':
      return [view.rewardId];
    case 'milestones':
      return view.ladder.map((m) => m.rewardId);
    case 'missions':
      return view.missions.map((m) => m.rewardId);
    default:
      return [];
  }
}

const FACE_KEYS = ['programmeName', 'backgroundColor', 'textColor', 'accentColor', 'stampIcon', 'progressStyle', 'layout', 'typography', 'showRewardAvailability', 'showQr', 'termsText'] as const;

/** The programme's published design reduced to the allowlisted visual keys the customer card needs. Asset references are never exposed here. */
export async function publishedFace(db: Db, businessId: string, programId: string): Promise<CardFaceDesign | null> {
  const [row] = await db.select({ design: loyaltyCardDesigns.design }).from(loyaltyCardDesigns)
    .where(and(eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.programId, programId), eq(loyaltyCardDesigns.status, 'published'))).limit(1);
  if (!row) return null;
  const d = row.design as Record<string, unknown>;
  const face: Record<string, unknown> = { layout: 'classic', typography: 'sans' };
  for (const k of FACE_KEYS) if (d[k] !== undefined) face[k] = d[k];
  return face as unknown as CardFaceDesign;
}

/** The published design's image slots whose asset is a ready asset of THIS business (the same check the publish gate made, repeated at read time so a removed asset disappears). */
export async function readyImageSlots(db: Db, businessId: string, programId: string): Promise<MediaSlot[]> {
  const [row] = await db.select({ design: loyaltyCardDesigns.design }).from(loyaltyCardDesigns)
    .where(and(eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.programId, programId), eq(loyaltyCardDesigns.status, 'published'))).limit(1);
  if (!row) return [];
  const design = row.design as Record<string, unknown>;
  const ids = MEDIA_SLOTS.map((slot) => mediaAssetIdFor(design, slot)).filter((id): id is string => id !== null);
  if (ids.length === 0) return [];
  const ready = await db.select({ id: businessAssets.id }).from(businessAssets).where(and(eq(businessAssets.businessId, businessId), eq(businessAssets.status, 'ready'), inArray(businessAssets.id, ids)));
  const readyIds = new Set(ready.map((r) => r.id));
  const slots = MEDIA_SLOTS.filter((slot) => { const id = mediaAssetIdFor(design, slot); return id !== null && readyIds.has(id); });
  // Custom stamp art is all-or-nothing: if either image is missing or removed, neither is offered and the card falls back to its stamp icon.
  return slots.includes('earned_stamp') && slots.includes('unearned_stamp') ? slots : slots.filter((s) => s !== 'earned_stamp' && s !== 'unearned_stamp');
}

/**
 * A serve handler calls this only after a fresh authorized scan of an active member. This never accepts
 * an asset ID from the caller or grants the cashier access to the underlying asset management API.
 */
export async function publishedCashierCardAsset(db: Db, businessId: string, slot: CashierCardMediaSlot) {
  const resolved = await resolveActiveProgramme(db, businessId);
  if (resolved.kind !== 'programme') return null;
  const [row] = await db.select({ design: loyaltyCardDesigns.design }).from(loyaltyCardDesigns)
    .where(and(eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.programId, resolved.programId), eq(loyaltyCardDesigns.status, 'published'))).limit(1);
  const id = row ? mediaAssetIdFor(row.design as Record<string, unknown>, slot) : null;
  if (!id) return null;
  const [asset] = await db.select().from(businessAssets)
    .where(and(eq(businessAssets.id, id), eq(businessAssets.businessId, businessId), eq(businessAssets.status, 'ready'), eq(businessAssets.kind, CASHIER_CARD_MEDIA_KINDS[slot]))).limit(1);
  return asset ?? null;
}

/** The ready asset behind one image slot of the business's published design for its active programme, or null. Used only by the customer media route. */
export async function programmeMediaAsset(db: Database, input: { customerId: string; businessId: string; slot: MediaSlot }) {
  const [account] = await db.select({ id: loyaltyAccounts.id }).from(loyaltyAccounts)
    .where(and(eq(loyaltyAccounts.customerId, input.customerId), eq(loyaltyAccounts.businessId, input.businessId))).limit(1);
  if (!account) throw new AppError('You are not enrolled in this loyalty program yet.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');
  const resolved = await resolveActiveProgramme(db, input.businessId);
  if (resolved.kind !== 'programme') return null;
  const [row] = await db.select({ design: loyaltyCardDesigns.design }).from(loyaltyCardDesigns)
    .where(and(eq(loyaltyCardDesigns.businessId, input.businessId), eq(loyaltyCardDesigns.programId, resolved.programId), eq(loyaltyCardDesigns.status, 'published'))).limit(1);
  const id = row ? mediaAssetIdFor(row.design as Record<string, unknown>, input.slot) : null;
  if (!id) return null;
  const [asset] = await db.select().from(businessAssets)
    .where(and(eq(businessAssets.id, id), eq(businessAssets.businessId, input.businessId), eq(businessAssets.status, 'ready'))).limit(1);
  return asset ?? null;
}
