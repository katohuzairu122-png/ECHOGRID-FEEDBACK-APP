import { and, eq, inArray } from 'drizzle-orm';
import { programmeCardView, type CardFaceDesign, type ProgrammeCardView } from '@echo-grid-feedback/shared-types';
import type { Database } from '../../db/client';
import { businesses, loyaltyAccounts, loyaltyCardDesigns, loyaltyProgramProgress, loyaltyRewards } from '../../db/schema';
import { AppError } from '../../lib/errors';
import { businessAssets } from '../../db/schema';
import { MEDIA_SLOTS, mediaAssetIdFor, type MediaSlot } from './programme-media';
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
export async function customerProgrammeCard(db: Database, input: { customerId: string; businessId: string; now?: Date }): Promise<CustomerProgrammeCard> {
  const [account] = await db
    .select({ id: loyaltyAccounts.id })
    .from(loyaltyAccounts)
    .where(and(eq(loyaltyAccounts.customerId, input.customerId), eq(loyaltyAccounts.businessId, input.businessId)))
    .limit(1);
  if (!account) throw new AppError('You are not enrolled in this loyalty program yet.', 404, 'LOYALTY_ACCOUNT_NOT_FOUND');

  const [business] = await db.select({ currency: businesses.defaultCurrency }).from(businesses).where(eq(businesses.id, input.businessId)).limit(1);
  const currency = business?.currency ?? 'USD';
  const earned = await listAvailableEntitlements(db, { businessId: input.businessId, accountId: account.id });
  const earnedRewards = earned.map((e) => ({ rewardName: e.rewardName, expiresAt: e.expiresAt }));

  const resolved = await resolveActiveProgramme(db, input.businessId);
  if (resolved.kind !== 'programme') return { currency, programme: null, design: null, imageSlots: [], earnedRewards };

  const [progress] = await db
    .select({ counters: loyaltyProgramProgress.counters, frozenAt: loyaltyProgramProgress.frozenAt })
    .from(loyaltyProgramProgress)
    .where(and(eq(loyaltyProgramProgress.programId, resolved.programId), eq(loyaltyProgramProgress.loyaltyAccountId, account.id)))
    .limit(1);
  const view = programmeCardView(resolved.type, resolved.config, progress?.frozenAt ? {} : progress?.counters, currency, input.now ?? new Date());
  if (!view) return { currency, programme: null, design: null, imageSlots: [], earnedRewards };

  const ids = rewardIdsOf(view);
  const rows = ids.length
    ? await db.select({ id: loyaltyRewards.id, name: loyaltyRewards.name }).from(loyaltyRewards).where(and(eq(loyaltyRewards.businessId, input.businessId), inArray(loyaltyRewards.id, ids)))
    : [];
  const design = await publishedFace(db, input.businessId, resolved.programId);
  const imageSlots = design ? await readyImageSlots(db, input.businessId, resolved.programId) : [];
  return { currency, programme: { type: resolved.type, view, rewardNames: Object.fromEntries(rows.map((r) => [r.id, r.name])) }, design, imageSlots, earnedRewards };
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
async function publishedFace(db: Database, businessId: string, programId: string): Promise<CardFaceDesign | null> {
  const [row] = await db.select({ design: loyaltyCardDesigns.design }).from(loyaltyCardDesigns)
    .where(and(eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.programId, programId), eq(loyaltyCardDesigns.status, 'published'))).limit(1);
  if (!row) return null;
  const d = row.design as Record<string, unknown>;
  const face: Record<string, unknown> = { layout: 'classic', typography: 'sans' };
  for (const k of FACE_KEYS) if (d[k] !== undefined) face[k] = d[k];
  return face as unknown as CardFaceDesign;
}

/** The published design's image slots whose asset is a ready asset of THIS business (the same check the publish gate made, repeated at read time so a removed asset disappears). */
async function readyImageSlots(db: Database, businessId: string, programId: string): Promise<MediaSlot[]> {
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
