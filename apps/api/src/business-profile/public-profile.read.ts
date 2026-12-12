import { and, eq, inArray, sql } from 'drizzle-orm';
import { programmeCardView, type ProgrammeCardView } from '@echo-grid-feedback/shared-types';
import type { Database, Db } from '../db/client';
import {
  businessProfileRevisionLocations,
  businessProfileRevisions,
  businessProfileRevisionPresentation,
  businessProfileRevisionTranslations,
  businessPublicProfiles,
} from '../db/schema/business-profiles';
import { businessAssets } from '../db/schema/business-assets';
import { businessVerifications } from '../db/schema/business-verification';
import { loyaltyCardDesigns } from '../db/schema/loyalty-card-designs';
import { loyaltyRewards } from '../db/schema/loyalty-rewards';
import { resolveActiveProgramme } from '../loyalty/programs/program.service';
import { businesses } from '../db/schema/businesses';
import { businessCategories } from '../db/schema/business-categories';
import { businessAppearance } from '../db/schema/business-appearance';
import { normalizeDisplayNameForSearch } from './profile-search';
import { validateProfilePresentation } from './profile-presentation';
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
  /** OD-33: true only while the business is currently `verified` by the platform (the same source as B2B eligibility). Removed the moment verification is lost. */
  verified: boolean;
};
export type PublicProfileLocation = { kind: string; label: string; countryCode: string | null; city: string | null; region: string | null; streetAddress: string | null };
/** Visual keys of a published card design only: no asset ids, no storage keys, no balances, no customer data (CCP-04 designs carry none). */
export type PublicCardLook = { backgroundColor: string; textColor: string; accentColor: string; stampIcon: string; progressStyle: string; termsText: string; programmeName: string };
/** The business's ACTIVE programme as a public terms card: the programme's own configuration at zero progress. Never any customer's balance. */
export type PublicProgramme = { type: string; view: ProgrammeCardView; rewardNames: Record<string, string>; look: PublicCardLook | null };
export type PublicHoursDay = { day: string; closed: boolean; intervals: { open: string; close: string }[] };
export type PublicProfile = PublicProfileCard & {
  /** Opaque registry ids of a ready, business-owned logo / cover. Bytes are not served until object storage is bound: the web shows the fallback. */
  logoAssetId: string | null;
  coverAssetId: string | null;
  hours: PublicHoursDay[];
  social: { platform: string; url: string }[];
  /** Only what the business explicitly published. */
  contact: { email: string | null; phone: string | null };
  programme: PublicProgramme | null;
  /** OD-33: the platform-administered verification, present only while currently verified (never inferred, never self-declared). */
  verification: { status: 'verified'; verifiedAt: string } | null;
  description: string | null;
  websiteUrl: string | null;
  brandColorKey: string | null;
  locations: PublicProfileLocation[];
  locale: string;
  publishedAt: string | null;
};

type Row = {
  businessId: string;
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
      businessId: businessPublicProfiles.businessId,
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

async function tableExists(db: Db, name: string): Promise<boolean> {
  const res = await db.execute(sql`SELECT to_regclass(${`public.${name}`}) IS NOT NULL AS present`);
  return (res.rows as { present: boolean }[])[0]?.present === true;
}

/** Businesses among `ids` that are verified AND unexpired right now. Absent verification tables (migration 0135 not applied) mean nobody is verified. */
async function loadVerified(db: Database, ids: string[]): Promise<Map<string, Date>> {
  if (ids.length === 0 || !(await tableExists(db, 'business_verifications'))) return new Map();
  const rows = await db.select({ id: businessVerifications.businessId, at: businessVerifications.verifiedAt, exp: businessVerifications.expiresAt }).from(businessVerifications)
    .where(and(inArray(businessVerifications.businessId, ids), eq(businessVerifications.state, 'verified')));
  const now = Date.now();
  return new Map(rows.filter((r) => r.at !== null && (r.exp === null || r.exp.getTime() > now)).map((r) => [r.id, r.at as Date]));
}

/** Optional inbox decoration from the same published, approved profiles. Never exposes draft or cross-business assets. */
export async function loadPublishedBusinessLogos(db: Db, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0 || !(await tableExists(db, 'business_profile_revision_presentation'))) return new Map();
  const rows = await db.select({ businessId: businesses.id, assetId: businessAssets.id })
    .from(businessPublicProfiles)
    .innerJoin(businessProfileRevisions, and(
      eq(businessProfileRevisions.id, businessPublicProfiles.publishedRevisionId),
      eq(businessProfileRevisions.businessId, businessPublicProfiles.businessId),
    ))
    .innerJoin(businesses, eq(businesses.id, businessPublicProfiles.businessId))
    .innerJoin(businessProfileRevisionPresentation, and(
      eq(businessProfileRevisionPresentation.revisionId, businessProfileRevisions.id),
      eq(businessProfileRevisionPresentation.businessId, businesses.id),
    ))
    .innerJoin(businessAssets, and(
      eq(businessAssets.id, businessProfileRevisionPresentation.logoAssetId),
      eq(businessAssets.businessId, businesses.id),
      eq(businessAssets.status, 'ready'),
      eq(businessAssets.kind, 'profile_logo'),
    ))
    .where(and(publishedWhere, inArray(businesses.id, ids)));
  return new Map(rows.map((r) => [r.businessId, r.assetId]));
}

/**
 * Business-level hours use only the approved live profile's publishing decision.
 * They are deliberately not attributed to a particular redemption branch.
 */
export async function loadPublishedBusinessHours(db: Db, ids: string[]): Promise<Map<string, PublicHoursDay[]>> {
  if (ids.length === 0 || !(await tableExists(db, 'business_profile_revision_presentation'))) return new Map();
  const rows = await db.select({ businessId: businesses.id, hours: businessProfileRevisionPresentation.hours })
    .from(businessPublicProfiles)
    .innerJoin(businessProfileRevisions, and(
      eq(businessProfileRevisions.id, businessPublicProfiles.publishedRevisionId),
      eq(businessProfileRevisions.businessId, businessPublicProfiles.businessId),
    ))
    .innerJoin(businesses, eq(businesses.id, businessPublicProfiles.businessId))
    .innerJoin(businessProfileRevisionPresentation, and(
      eq(businessProfileRevisionPresentation.revisionId, businessProfileRevisions.id),
      eq(businessProfileRevisionPresentation.businessId, businesses.id),
    ))
    .where(and(publishedWhere, inArray(businesses.id, ids)));
  const result = new Map<string, PublicHoursDay[]>();
  for (const row of rows) {
    const validation = validateProfilePresentation({ hours: row.hours as PublicHoursDay[] | null });
    if (validation.ok && validation.value.hours.length) result.set(row.businessId, validation.value.hours);
  }
  return result;
}

/** Presentation rows exist only after migration 0134; until then every profile simply has none. */
async function loadPresentation(db: Database, row: Row) {
  if (!(await tableExists(db, 'business_profile_revision_presentation'))) return null;
  const [p] = await db.select().from(businessProfileRevisionPresentation).where(eq(businessProfileRevisionPresentation.revisionId, row.revisionId));
  if (!p) return null;
  const ids = [p.logoAssetId, p.coverAssetId].filter((x): x is string => x !== null);
  const ready = ids.length === 0 ? [] : await db.select({ id: businessAssets.id }).from(businessAssets)
    .where(and(inArray(businessAssets.id, ids), eq(businessAssets.businessId, row.businessId), eq(businessAssets.status, 'ready')));
  const usable = (id: string | null) => (id !== null && ready.some((r) => r.id === id) ? id : null);
  return {
    logoAssetId: usable(p.logoAssetId),
    coverAssetId: usable(p.coverAssetId),
    hours: (p.hours as PublicHoursDay[] | null) ?? [],
    social: (p.social as { platform: string; url: string }[] | null) ?? [],
    contact: { email: p.contactEmail, phone: p.contactPhone },
    publishProgramme: p.publishProgramme,
  };
}

async function loadProgramme(db: Database, businessId: string, currency: string, designsEnabled: boolean): Promise<PublicProgramme | null> {
  const resolved = await resolveActiveProgramme(db, businessId);
  if (resolved.kind !== 'programme') return null;
  const view = programmeCardView(resolved.type, resolved.config, {}, currency, new Date());
  if (!view) return null;
  const rewardIds = JSON.stringify(view).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  const rewards = rewardIds.length === 0 ? [] : await db.select({ id: loyaltyRewards.id, name: loyaltyRewards.name }).from(loyaltyRewards)
    .where(and(eq(loyaltyRewards.businessId, businessId), inArray(loyaltyRewards.id, rewardIds)));
  let look: PublicCardLook | null = null;
  // The designs table is migration 0123 and its feature switch is off by default: until both are in place the card simply has no custom look.
  if (designsEnabled && (await tableExists(db, 'loyalty_card_designs'))) {
    const [d] = await db.select({ design: loyaltyCardDesigns.design }).from(loyaltyCardDesigns)
      .where(and(eq(loyaltyCardDesigns.programId, resolved.programId), eq(loyaltyCardDesigns.businessId, businessId), eq(loyaltyCardDesigns.status, 'published'))).limit(1);
    const x = d?.design as Record<string, unknown> | undefined;
    if (x) {
      look = {
        backgroundColor: String(x.backgroundColor), textColor: String(x.textColor), accentColor: String(x.accentColor), stampIcon: String(x.stampIcon),
        progressStyle: String(x.progressStyle), termsText: String(x.termsText ?? ''), programmeName: String(x.programmeName ?? ''),
      };
    }
  }
  return { type: resolved.type, view, rewardNames: Object.fromEntries(rewards.map((r) => [r.id, r.name])), look };
}

async function hydrate(db: Database, rows: Row[], locale: string, withLocations: boolean, designsEnabled = false) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.revisionId);
  const verified = await loadVerified(db, rows.map((r) => r.businessId));
  const texts = await db.select().from(businessProfileRevisionTranslations).where(inArray(businessProfileRevisionTranslations.revisionId, ids));
  const locs = await db
    .select()
    .from(businessProfileRevisionLocations)
    .where(inArray(businessProfileRevisionLocations.revisionId, ids))
    .orderBy(businessProfileRevisionLocations.position);
  const extras = withLocations ? await Promise.all(rows.map(async (r) => {
    const pres = await loadPresentation(db, r);
    const [biz] = pres?.publishProgramme ? await db.select({ currency: businesses.defaultCurrency }).from(businesses).where(eq(businesses.id, r.businessId)) : [];
    return { pres, programme: pres?.publishProgramme ? await loadProgramme(db, r.businessId, biz?.currency ?? 'USD', designsEnabled) : null };
  })) : [];
  return rows.flatMap((r, i) => {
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
      verified: verified.has(r.businessId),
    };
    const extra = extras[i];
    const full: PublicProfile = {
      ...card,
      logoAssetId: extra?.pres?.logoAssetId ?? null,
      coverAssetId: extra?.pres?.coverAssetId ?? null,
      hours: extra?.pres?.hours ?? [],
      social: extra?.pres?.social ?? [],
      contact: extra?.pres?.contact ?? { email: null, phone: null },
      programme: extra?.programme ?? null,
      verification: verified.has(r.businessId) ? { status: 'verified' as const, verifiedAt: (verified.get(r.businessId) as Date).toISOString() } : null,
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

/** BP-02: public place filters. `country` is an ISO 3166-1 alpha-2 code; `city` is a case- and accent-insensitive match on a published place. */
export type DirectoryPlaceFilter = { city?: string | undefined; country?: string | undefined };

const COUNTRY_CODE = /^[A-Za-z]{2}$/;

/** Keeps only the published revisions that have at least one PUBLISHED place matching the filter (private data is never read). */
async function filterByPlace<T extends { revisionId: string }>(db: Database, rows: T[], filter: DirectoryPlaceFilter): Promise<T[]> {
  const country = filter.country && COUNTRY_CODE.test(filter.country) ? filter.country.toUpperCase() : undefined;
  const cityNeedle = filter.city ? normalizeDisplayNameForSearch(filter.city) : '';
  if ((!country && !cityNeedle) || rows.length === 0) return rows;
  const places = await db
    .select({ revisionId: businessProfileRevisionLocations.revisionId, city: businessProfileRevisionLocations.city, countryCode: businessProfileRevisionLocations.countryCode })
    .from(businessProfileRevisionLocations)
    .where(inArray(businessProfileRevisionLocations.revisionId, rows.map((r) => r.revisionId)));
  const hit = new Set(places
    .filter((p) => (!country || p.countryCode === country) && (!cityNeedle || (p.city !== null && normalizeDisplayNameForSearch(p.city).includes(cityNeedle))))
    .map((p) => p.revisionId));
  return rows.filter((r) => hit.has(r.revisionId));
}

/** Distinct published countries and cities, so the directory offers only places that exist. Bounded; no business ids. */
export async function listPublishedPlaces(db: Database): Promise<{ countryCode: string; cities: string[] }[]> {
  const rows = await publishedBase(db).where(publishedWhere).limit(500);
  if (rows.length === 0) return [];
  const places = await db
    .select({ city: businessProfileRevisionLocations.city, countryCode: businessProfileRevisionLocations.countryCode })
    .from(businessProfileRevisionLocations)
    .where(inArray(businessProfileRevisionLocations.revisionId, rows.map((r) => r.revisionId)));
  const byCountry = new Map<string, Set<string>>();
  for (const p of places) {
    if (!p.countryCode) continue;
    const set = byCountry.get(p.countryCode) ?? new Set<string>();
    if (p.city) set.add(p.city);
    byCountry.set(p.countryCode, set);
  }
  return [...byCountry.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([countryCode, cities]) => ({ countryCode, cities: [...cities].sort((a, b) => a.localeCompare(b)).slice(0, 50) }));
}

export async function listPublishedProfiles(
  db: Database,
  options: { locale: string; search?: string | undefined; category?: string | undefined; limit?: number | undefined } & DirectoryPlaceFilter,
): Promise<PublicProfileCard[]> {
  const base = await publishedBase(db)
    .where(and(publishedWhere, options.category ? eq(businessCategories.key, options.category) : undefined))
    .orderBy(businessPublicProfiles.publishedAt)
    .limit(500);
  const rows = await filterByPlace(db, base, options);
  const needle = options.search ? normalizeDisplayNameForSearch(options.search) : '';
  const full = await hydrate(db, rows, options.locale, false);
  const matched = needle ? full.filter((p) => normalizeDisplayNameForSearch(p.name).includes(needle)) : full;
  return matched
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, Math.min(Math.max(options.limit ?? 100, 1), 100))
    .map(({ handle, name, summary, category, logoKey, city, countryCode, joinable, verified }) => ({ handle, name, summary, category, logoKey, city, countryCode, joinable, verified }));
}

export async function getPublishedProfile(db: Database, handle: string, locale: string, options: { cardDesignsEnabled?: boolean } = {}): Promise<PublicProfile | null> {
  if (!isProfileHandle(handle)) return null;
  const rows = await publishedBase(db).where(and(publishedWhere, eq(businessPublicProfiles.profileHandle, handle))).limit(1);
  return (await hydrate(db, rows, locale, true, options.cardDesignsEnabled === true))[0] ?? null;
}
