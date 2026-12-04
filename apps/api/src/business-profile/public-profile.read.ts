import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import {
  businessProfileRevisionLocations,
  businessProfileRevisions,
  businessProfileRevisionTranslations,
  businessPublicProfiles,
} from '../db/schema/business-profiles';
import { businesses } from '../db/schema/businesses';
import { businessCategories } from '../db/schema/business-categories';
import { businessAppearance } from '../db/schema/business-appearance';
import { normalizeDisplayNameForSearch } from './profile-search';
import { isProfileHandle } from './profile-handle';

/**
 * A11 public read model over the EXISTING BDPN publication records. Only a profile whose publication state is `published`, whose live revision is the
 * approved one, and whose business is active and not deleted is ever returned: unpublished, withdrawn, suspended, rejected, draft, suspended-business and
 * deleted-business profiles never appear. Nothing private is selected (no customers, staff, financial data, settings, analytics, internal review notes,
 * business id, owner or slug). The only identifier exposed is the opaque profile handle (decision D-10). Directory participation is independent of B2B
 * enrolment and of paid acquisition services: neither table is consulted.
 */
export type PublicProfileCard = {
  handle: string;
  name: string;
  summary: string | null;
  category: { key: string; name: string } | null;
  logoKey: string | null;
  city: string | null;
  countryCode: string | null;
  /** The business has an active loyalty QR code: joining still happens through it (existing /loyalty/:token flow). */
  joinable: boolean;
};
export type PublicProfileLocation = { kind: string; label: string; countryCode: string | null; city: string | null; region: string | null; streetAddress: string | null };
export type PublicProfile = PublicProfileCard & {
  description: string | null;
  websiteUrl: string | null;
  brandColorKey: string | null;
  locations: PublicProfileLocation[];
  locale: string;
  publishedAt: string | null;
};

type Row = {
  handle: string;
  revisionId: string;
  websiteUrl: string | null;
  defaultLocale: string;
  publishedAt: Date | null;
  categoryKey: string | null;
  categoryName: string | null;
  logoKey: string | null;
  brandColorKey: string | null;
  joinable: boolean;
};

const publishedBase = (db: Database) =>
  db
    .select({
      handle: businessPublicProfiles.profileHandle,
      revisionId: businessProfileRevisions.id,
      websiteUrl: businessProfileRevisions.websiteUrl,
      defaultLocale: businesses.defaultLocale,
      publishedAt: businessPublicProfiles.publishedAt,
      categoryKey: businessCategories.key,
      categoryName: businessCategories.name,
      logoKey: businessAppearance.logoKey,
      brandColorKey: businessAppearance.brandColorKey,
      joinable: sql<boolean>`EXISTS (SELECT 1 FROM qr_codes q WHERE q.business_id = ${businesses.id} AND q.status = 'active')`,
    })
    .from(businessPublicProfiles)
    .innerJoin(
      businessProfileRevisions,
      and(eq(businessProfileRevisions.id, businessPublicProfiles.publishedRevisionId), eq(businessProfileRevisions.businessId, businessPublicProfiles.businessId)),
    )
    .innerJoin(businesses, eq(businesses.id, businessPublicProfiles.businessId))
    .leftJoin(businessCategories, and(eq(businessCategories.id, businesses.categoryId), eq(businessCategories.isActive, true)))
    .leftJoin(businessAppearance, eq(businessAppearance.businessId, businesses.id));

const publishedWhere = and(
  eq(businessPublicProfiles.publicationState, 'published'),
  eq(businessProfileRevisions.status, 'approved'),
  eq(businesses.status, 'active'),
  eq(businesses.isDeleted, false),
);

function pickText<T extends { locale: string }>(rows: T[], locale: string, fallback: string): T | undefined {
  return rows.find((r) => r.locale === locale) ?? rows.find((r) => r.locale === fallback) ?? rows[0];
}

async function hydrate(db: Database, rows: Row[], locale: string, withLocations: boolean) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.revisionId);
  const texts = await db.select().from(businessProfileRevisionTranslations).where(inArray(businessProfileRevisionTranslations.revisionId, ids));
  const locs = await db
    .select()
    .from(businessProfileRevisionLocations)
    .where(inArray(businessProfileRevisionLocations.revisionId, ids))
    .orderBy(businessProfileRevisionLocations.position);
  return rows.flatMap((r) => {
    const text = pickText(texts.filter((t) => t.revisionId === r.revisionId), locale, r.defaultLocale);
    if (!text) return [];
    const places = locs.filter((l) => l.revisionId === r.revisionId);
    const first = places.find((l) => l.kind === 'place') ?? places[0];
    const card: PublicProfileCard = {
      handle: r.handle,
      name: text.displayName,
      summary: text.summary,
      category: r.categoryKey && r.categoryName ? { key: r.categoryKey, name: r.categoryName } : null,
      logoKey: r.logoKey,
      city: first?.city ?? null,
      countryCode: first?.countryCode ?? null,
      joinable: r.joinable === true,
    };
    const full: PublicProfile = {
      ...card,
      description: text.description,
      websiteUrl: r.websiteUrl,
      brandColorKey: r.brandColorKey,
      locations: withLocations
        ? places.map((l) => ({ kind: l.kind, label: l.label, countryCode: l.countryCode, city: l.city, region: l.region, streetAddress: l.streetAddress }))
        : [],
      locale: text.locale,
      publishedAt: r.publishedAt?.toISOString() ?? null,
    };
    return [full];
  });
}

export async function listPublishedProfiles(
  db: Database,
  options: { locale: string; search?: string | undefined; category?: string | undefined; limit?: number | undefined },
): Promise<PublicProfileCard[]> {
  const rows = await publishedBase(db)
    .where(and(publishedWhere, options.category ? eq(businessCategories.key, options.category) : undefined))
    .orderBy(businessPublicProfiles.publishedAt)
    .limit(500);
  const needle = options.search ? normalizeDisplayNameForSearch(options.search) : '';
  const full = await hydrate(db, rows, options.locale, false);
  const matched = needle ? full.filter((p) => normalizeDisplayNameForSearch(p.name).includes(needle)) : full;
  return matched
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, Math.min(Math.max(options.limit ?? 100, 1), 100))
    .map(({ handle, name, summary, category, logoKey, city, countryCode, joinable }) => ({ handle, name, summary, category, logoKey, city, countryCode, joinable }));
}

export async function getPublishedProfile(db: Database, handle: string, locale: string): Promise<PublicProfile | null> {
  if (!isProfileHandle(handle)) return null;
  const rows = await publishedBase(db).where(and(publishedWhere, eq(businessPublicProfiles.profileHandle, handle))).limit(1);
  return (await hydrate(db, rows, locale, true))[0] ?? null;
}
