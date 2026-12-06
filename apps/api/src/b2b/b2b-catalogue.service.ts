import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Bindings } from '../config/env';
import type { Database } from '../db/client';
import {
  auditLog, b2bCommercialListings, b2bCommercialProfiles, b2bNotifications, b2bParticipations,
  businessAssets, businessProfileRevisions, businessPublicProfiles, businesses, businessVerifications,
  businessCategories, businessProfileRevisionLocations, businessProfileRevisionTranslations,
  COMMERCIAL_CLASSIFICATIONS, COMMERCIAL_LISTING_KINDS,
} from '../db/schema';
import { AppError } from '../lib/errors';
import { rejectB2bPersonalContact } from './b2b-content-policy';
import { isCommercialEntitled } from './b2b-commercial-entitlement';
import { requireAuthoritativeB2bVerification } from './b2b-verification';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Reader = Pick<Database, 'select'>;
const missing = () => new AppError('Commercial listing not found.', 404, 'B2B_NOT_FOUND');
export const catalogueEnabled = (env: Pick<Bindings, 'B2B_CATALOGUE_ENABLED'>) => env.B2B_CATALOGUE_ENABLED === 'true';
export function requireCatalogueEnabled(env: Pick<Bindings, 'B2B_CATALOGUE_ENABLED'>): void {
  if (!catalogueEnabled(env)) throw missing();
}

export const freeListingKinds = [
  'product_sold', 'service_offered', 'raw_material_supplied', 'finished_good_supplied',
  'wholesale_service', 'distribution_service',
] as const;
export const listingKind = z.enum(COMMERCIAL_LISTING_KINDS);
export const classification = z.enum(COMMERCIAL_CLASSIFICATIONS);
export const versionSchema = z.number().int().min(1).max(2_147_483_646);
export const profileSettingsSchema = z.strictObject({
  discoverable: z.boolean(),
  classifications: z.array(classification).max(COMMERCIAL_CLASSIFICATIONS.length).refine((list) => new Set(list).size === list.length),
  version: z.number().int().min(0).max(2_147_483_646),
});
const nullableText = (max: number) => z.string().trim().min(1).max(max).nullable();
export const listingSchema = z.strictObject({
  kind: listingKind,
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(2000),
  unit: nullableText(60),
  availability: z.enum(['available', 'limited', 'on_request', 'unavailable']),
  coverage: nullableText(160),
  imageAssetId: z.uuid().nullable(),
});
type ListingInput = z.infer<typeof listingSchema>;
type Listing = typeof b2bCommercialListings.$inferSelect;
type Actor = { businessId: string; userId: string };

function noInformalContacts(input: ListingInput) {
  const text = [input.name, input.description, input.unit, input.coverage].filter(Boolean).join('\n');
  rejectB2bPersonalContact(text);
  if (/(?:\b(?:https?|ftp):|\bwww\.|\b(?:wa\.me|t\.me|bit\.ly|tinyurl\.com)\b)/iu.test(text)) {
    throw new AppError('Use approved contact fields for links or contact details.', 422, 'B2B_CATALOGUE_CONTACT_RESTRICTED');
  }
}

const conflict = () => new AppError('This item changed. Reload and try again.', 409, 'B2B_CATALOGUE_VERSION_CONFLICT');
const invalidState = () => new AppError('This listing cannot change from its current state.', 409, 'B2B_CATALOGUE_STATE_CONFLICT');

export function nextListingStatus(current: Listing['status'], action: 'submit' | 'withdraw' | 'archive' | 'approve' | 'reject'): Listing['status'] {
  if (action === 'submit' && ['draft', 'withdrawn', 'rejected'].includes(current)) return 'pending';
  if (action === 'withdraw' && ['pending', 'published'].includes(current)) return 'withdrawn';
  if (action === 'archive' && ['draft', 'withdrawn', 'rejected'].includes(current)) return 'archived';
  if (action === 'approve' && current === 'pending') return 'published';
  if (action === 'reject' && current === 'pending') return 'rejected';
  throw invalidState();
}

async function audit(tx: Tx, businessId: string, userId: string, action: string, listingId: string | null, metadata: Record<string, unknown>) {
  await tx.insert(auditLog).values({
    businessId, actorUserId: userId, action: `b2b.catalogue.${action}`,
    entityType: listingId ? 'b2b_commercial_listing' : 'b2b_commercial_profile',
    entityId: listingId ?? businessId, metadata,
  });
}

async function requireDiscoveryParticipation(db: Database | Tx, id: string) {
  await requireAuthoritativeB2bVerification(db, id);
  const [row] = await db.select({ id: b2bParticipations.id }).from(b2bParticipations)
    .innerJoin(businesses, eq(businesses.id, b2bParticipations.businessId))
    .where(and(eq(b2bParticipations.businessId, id), eq(b2bParticipations.status, 'active'), eq(businesses.status, 'active'), isNull(businesses.deletedAt))).limit(1);
  if (!row) throw new AppError('Business Network participation is required.', 403, 'B2B_PARTICIPATION_REQUIRED');
}

async function requireBdpn(db: Reader, businessId: string) {
  const [row] = await db.select({ id: businessPublicProfiles.businessId }).from(businessPublicProfiles)
    .where(eq(businessPublicProfiles.businessId, businessId)).limit(1);
  if (!row) throw new AppError('Set up the existing Business Profile first.', 409, 'B2B_PROFILE_REQUIRED');
}

async function validateImage(db: Reader, businessId: string, imageAssetId: string | null) {
  if (!imageAssetId) return;
  const [found] = await db.select({ id: businessAssets.id }).from(businessAssets)
    .where(and(eq(businessAssets.id, imageAssetId), eq(businessAssets.businessId, businessId),
      eq(businessAssets.status, 'ready'), eq(businessAssets.kind, 'reward_image'))).limit(1);
  if (!found) throw new AppError('Choose an approved business product image.', 422, 'B2B_CATALOGUE_IMAGE_INVALID');
}

export class B2bCatalogueService {
  constructor(private readonly db: Database) {}

  async profile(businessId: string) {
    const [row] = await this.db.select({
      discoverable: b2bCommercialProfiles.discoverable, classifications: b2bCommercialProfiles.classifications, version: b2bCommercialProfiles.version,
    }).from(b2bCommercialProfiles).where(eq(b2bCommercialProfiles.businessId, businessId)).limit(1);
    return row ?? { discoverable: false, classifications: [], version: 0 };
  }

  async updateProfile(actor: Actor, input: z.infer<typeof profileSettingsSchema>) {
    return this.db.transaction(async (tx) => {
      await requireBdpn(tx, actor.businessId);
      const values = { discoverable: input.discoverable, classifications: input.classifications, updatedBy: actor.userId, updatedAt: new Date() };
      const returned = input.version === 0
        ? await tx.insert(b2bCommercialProfiles).values({ businessId: actor.businessId, ...values }).onConflictDoNothing().returning()
        : await tx.update(b2bCommercialProfiles).set({ ...values, version: input.version + 1 })
          .where(and(eq(b2bCommercialProfiles.businessId, actor.businessId), eq(b2bCommercialProfiles.version, input.version))).returning();
      const row = returned[0];
      if (!row) throw conflict();
      await audit(tx, actor.businessId, actor.userId, 'profile_settings', null, { version: row.version, discoverable: row.discoverable, classifications: row.classifications });
      return { discoverable: row.discoverable, classifications: row.classifications, version: row.version };
    });
  }

  listMine(businessId: string, limit: number, offset: number) {
    return this.db.select().from(b2bCommercialListings).where(eq(b2bCommercialListings.businessId, businessId))
      .orderBy(desc(b2bCommercialListings.updatedAt), desc(b2bCommercialListings.id)).limit(limit).offset(offset);
  }

  async create(actor: Actor, input: ListingInput) {
    noInformalContacts(input);
    return this.db.transaction(async (tx) => {
      await requireBdpn(tx, actor.businessId);
      await validateImage(tx, actor.businessId, input.imageAssetId);
      await tx.insert(b2bCommercialProfiles).values({ businessId: actor.businessId, updatedBy: actor.userId }).onConflictDoNothing();
      const [row] = await tx.insert(b2bCommercialListings).values({ ...input, businessId: actor.businessId, createdBy: actor.userId }).returning();
      if (!row) throw conflict();
      await audit(tx, actor.businessId, actor.userId, 'created', row.id, { version: row.version });
      return row;
    });
  }

  async edit(actor: Actor, id: string, version: number, input: ListingInput) {
    noInformalContacts(input);
    return this.db.transaction(async (tx) => {
      await validateImage(tx, actor.businessId, input.imageAssetId);
      const old = await this.getLocked(tx, id, actor.businessId);
      if (old.version !== version) throw conflict();
      if (!['draft', 'withdrawn', 'rejected', 'published'].includes(old.status)) throw invalidState();
      return this.save(tx, old, actor.userId, 'edited', 'draft', input);
    });
  }

  async change(actor: Actor, id: string, version: number, action: 'submit' | 'withdraw' | 'archive') {
    return this.db.transaction(async (tx) => {
      const old = await this.getLocked(tx, id, actor.businessId);
      if (old.version !== version) throw conflict();
      const next = nextListingStatus(old.status, action);
      if (action === 'submit') {
        await requireDiscoveryParticipation(tx, actor.businessId);
        await validateImage(tx, actor.businessId, old.imageAssetId);
      }
      return this.save(tx, old, actor.userId, action, next);
    });
  }

  listPending(limit: number, offset: number) {
    return this.db.select({
      id: b2bCommercialListings.id, version: b2bCommercialListings.version, kind: b2bCommercialListings.kind,
      name: b2bCommercialListings.name, description: b2bCommercialListings.description,
      businessName: businesses.name, updatedAt: b2bCommercialListings.updatedAt,
      unit: b2bCommercialListings.unit, coverage: b2bCommercialListings.coverage, imageAssetId: b2bCommercialListings.imageAssetId,
    }).from(b2bCommercialListings).innerJoin(businesses, eq(businesses.id, b2bCommercialListings.businessId))
      .where(eq(b2bCommercialListings.status, 'pending'))
      .orderBy(asc(b2bCommercialListings.updatedAt), asc(b2bCommercialListings.id)).limit(limit).offset(offset);
  }

  async moderate(userId: string, id: string, version: number, decision: 'approve' | 'reject', reason: string) {
    rejectB2bPersonalContact(reason);
    return this.db.transaction(async (tx) => {
      const old = await this.getLocked(tx, id);
      if (old.version !== version) throw conflict();
      const next = nextListingStatus(old.status, decision);
      if (decision === 'approve') {
        await requireDiscoveryParticipation(tx, old.businessId);
        await validateImage(tx, old.businessId, old.imageAssetId);
      }
      const row = await this.save(tx, old, userId, decision, next, undefined, reason);
      await tx.insert(b2bNotifications).values({
        recipientBusinessId: row.businessId,
        eventKey: `catalogue:${row.id}:${row.version}`,
        eventType: 'moderation_action',
        subject: decision === 'approve' ? 'Listing approved' : 'Listing rejected',
        body: 'A commercial listing was reviewed.',
        resourceType: 'moderation', resourceId: row.id,
      }).onConflictDoNothing();
      return { id: row.id, version: row.version, status: row.status };
    });
  }

  private async getLocked(tx: Tx, id: string, tenant?: string) {
    const [row] = await tx.select().from(b2bCommercialListings)
      .where(and(eq(b2bCommercialListings.id, id), tenant ? eq(b2bCommercialListings.businessId, tenant) : undefined)).for('update').limit(1);
    if (!row) throw missing();
    return row;
  }

  private async save(tx: Tx, old: Listing, userId: string, action: string, status: Listing['status'], input?: ListingInput, reason?: string) {
    const now = new Date();
    const [row] = await tx.update(b2bCommercialListings).set({
      ...input, status, version: old.version + 1, updatedAt: now, publishedAt: status === 'published' ? now : null,
    }).where(and(eq(b2bCommercialListings.id, old.id), eq(b2bCommercialListings.version, old.version))).returning();
    if (!row) throw conflict();
    await audit(tx, row.businessId, userId, action, row.id, { from: old.status, to: row.status, version: row.version, ...(reason === undefined ? {} : { reason }) });
    return row;
  }

  async search(businessId: string, filters: {
    q?: string | undefined; kind?: Listing['kind'] | undefined;
    categoryId?: string | undefined; classification?: typeof COMMERCIAL_CLASSIFICATIONS[number] | undefined;
    country?: string | undefined; city?: string | undefined; handle?: string | undefined; coverage?: string | undefined;
    limit: number; offset: number;
  }) {
    await requireDiscoveryParticipation(this.db, businessId);
    const full = await isCommercialEntitled(this.db, businessId);
    const l = b2bCommercialListings;
    const p = b2bCommercialProfiles;
    const q = filters.q ? `%${filters.q.replace(/[%_\\]/g, '\\$&')}%` : undefined;
    const ownedAsset = sql<string | null>`(SELECT a.id FROM business_assets a WHERE a.id = ${l.imageAssetId} AND a.business_id = ${l.businessId} AND a.status = 'ready' AND a.kind = 'reward_image')`;
    const rows = await this.db.select({
      id: l.id, name: l.name, kind: l.kind, businessName: businessProfileRevisionTranslations.displayName,
      handle: businessPublicProfiles.profileHandle, category: businessCategories.name,
      // A free SQL projection does not pull private payloads even into the worker.
      ...(full ? { description: l.description, unit: l.unit, coverage: l.coverage, availability: l.availability, imageAssetId: ownedAsset } : {}),
    }).from(l)
      .innerJoin(p, eq(p.businessId, l.businessId))
      .innerJoin(businessPublicProfiles, eq(businessPublicProfiles.businessId, l.businessId))
      .innerJoin(businessProfileRevisions, and(eq(businessProfileRevisions.id, businessPublicProfiles.publishedRevisionId), eq(businessProfileRevisions.businessId, l.businessId)))
      .innerJoin(businessProfileRevisionTranslations, and(eq(businessProfileRevisionTranslations.revisionId, businessProfileRevisions.id), eq(businessProfileRevisionTranslations.locale, 'en')))
      .innerJoin(businesses, eq(businesses.id, l.businessId))
      .innerJoin(b2bParticipations, eq(b2bParticipations.businessId, l.businessId))
      .innerJoin(businessVerifications, eq(businessVerifications.businessId, l.businessId))
      .leftJoin(businessCategories, and(eq(businessCategories.id, businesses.categoryId), eq(businessCategories.isActive, true)))
      .where(and(
        eq(l.status, 'published'), eq(p.discoverable, true),
        eq(businessPublicProfiles.publicationState, 'published'), eq(businessProfileRevisions.status, 'approved'),
        eq(businesses.status, 'active'), isNull(businesses.deletedAt), eq(b2bParticipations.status, 'active'),
        eq(businessVerifications.state, 'verified'), sql`${businessVerifications.verifiedAt} IS NOT NULL AND (${businessVerifications.expiresAt} IS NULL OR ${businessVerifications.expiresAt} > now())`,
        sql`${l.businessId} <> ${businessId}`,
        full ? undefined : inArray(l.kind, freeListingKinds),
        filters.kind ? eq(l.kind, filters.kind) : undefined,
        filters.handle ? eq(businessPublicProfiles.profileHandle, filters.handle) : undefined,
        filters.categoryId ? eq(businesses.categoryId, filters.categoryId) : undefined,
        filters.classification ? sql`${filters.classification} = ANY(${p.classifications})` : undefined,
        full && filters.coverage ? ilike(l.coverage, `%${filters.coverage.replace(/[%_\\]/g, '\\$&')}%`) : undefined,
        filters.city || filters.country ? sql`EXISTS (
          SELECT 1 FROM ${businessProfileRevisionLocations} loc
          WHERE loc.revision_id = ${businessProfileRevisions.id} AND loc.business_id = ${l.businessId}
          AND (${filters.country ?? null}::text IS NULL OR loc.country_code = ${filters.country ?? null})
          AND (${filters.city ?? null}::text IS NULL OR lower(loc.city) = lower(${filters.city ?? null}))
        )` : undefined,
        q ? or(ilike(l.name, q), ilike(businessProfileRevisionTranslations.displayName, q), full ? ilike(l.description, q) : undefined) : undefined,
      ))
      .orderBy(desc(l.publishedAt), desc(l.id)).limit(filters.limit + 1).offset(filters.offset);
    return { data: rows.slice(0, filters.limit), full, page: { limit: filters.limit, offset: filters.offset, hasMore: rows.length > filters.limit } };
  }
}
