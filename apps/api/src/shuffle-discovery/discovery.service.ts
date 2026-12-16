import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { AppError } from '../lib/errors';
import { CONVERSION_WINDOW_DAYS, type DiscoveryAnalyticsRange, type RawDiscoveryCounts } from './discovery-analytics';
import {
  EXPOSURE_RETENTION_DAYS, EXPOSURE_WINDOW_DAYS, rankDiscovery,
  type Candidate, type CustomerSignals, type RankingMode, type ReasonCode,
} from './ranking';

/** A label of the (not yet Owner-approved) discovery disclosure draft recorded with each opt-in. The legal wording itself is the Owner's, not invented here. */
export const DISCOVERY_DISCLOSURE_VERSION = 'tsh-discovery-draft-1';
export const MAX_INTERESTS = 12;
const CANDIDATE_LIMIT = 2000;

type Row = Record<string, unknown>;
const rowsOf = (r: unknown): Row[] => ((r as { rows?: Row[] }).rows ?? []);

export interface CustomerPreferences { countryCode: string | null; city: string | null; region: string | null; interestCategoryIds: string[] }
export interface DiscoveryItem {
  exposureId: string | null;
  profileHandle: string;
  displayName: string;
  summary: string | null;
  categoryName: string | null;
  position: number;
  reasons: ReasonCode[];
}

export const normalizeLocale = (v: string | undefined): string => (v && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(v) ? v : 'en');

export class DiscoveryService {
  constructor(private readonly db: Database) {}

  /* ---------- Customer: voluntary location and interests (TSH-D04 / D05) ---------- */

  async getPreferences(customerId: string): Promise<CustomerPreferences> {
    const p = rowsOf(await this.db.execute(sql`select country_code, city, region from discovery_customer_preferences where customer_id = ${customerId}::uuid`))[0];
    const i = rowsOf(await this.db.execute(sql`select category_id from discovery_customer_interests where customer_id = ${customerId}::uuid order by created_at`));
    return {
      countryCode: (p?.country_code as string | null | undefined) ?? null,
      city: (p?.city as string | null | undefined) ?? null,
      region: (p?.region as string | null | undefined) ?? null,
      interestCategoryIds: i.map((r) => r.category_id as string),
    };
  }

  /** Replaces the customer's location and interests. Every field is optional; an empty value removes it. Interests must be active catalogue categories. */
  async setPreferences(customerId: string, input: { countryCode: string | null; city: string | null; region: string | null; interestCategoryIds: string[] }): Promise<CustomerPreferences> {
    const ids = [...new Set(input.interestCategoryIds)];
    if (ids.length > MAX_INTERESTS) throw new AppError(`Select at most ${MAX_INTERESTS} interests.`, 400, 'TOO_MANY_INTERESTS');
    if (ids.length > 0) {
      const found = rowsOf(await this.db.execute(sql`select id from business_categories where is_active = true and id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})`));
      if (found.length !== ids.length) throw new AppError('Unknown interest category.', 400, 'UNKNOWN_CATEGORY');
    }
    await this.db.transaction(async (tx) => {
      if (input.countryCode === null && input.city === null && input.region === null) {
        await tx.execute(sql`delete from discovery_customer_preferences where customer_id = ${customerId}::uuid`);
      } else {
        await tx.execute(sql`insert into discovery_customer_preferences (customer_id, country_code, city, region, updated_at)
          values (${customerId}::uuid, ${input.countryCode}, ${input.city}, ${input.region}, now())
          on conflict (customer_id) do update set country_code = excluded.country_code, city = excluded.city, region = excluded.region, updated_at = now()`);
      }
      await tx.execute(sql`delete from discovery_customer_interests where customer_id = ${customerId}::uuid`);
      for (const id of ids) await tx.execute(sql`insert into discovery_customer_interests (customer_id, category_id) values (${customerId}::uuid, ${id}::uuid)`);
    });
    return this.getPreferences(customerId);
  }

  /** Removes the customer's location, interests and exposure history. */
  async clearAll(customerId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`delete from discovery_customer_preferences where customer_id = ${customerId}::uuid`);
      await tx.execute(sql`delete from discovery_customer_interests where customer_id = ${customerId}::uuid`);
      await tx.execute(sql`delete from discovery_exposures where customer_id = ${customerId}::uuid`);
    });
  }

  /** The authoritative business category catalogue, localized where a translation exists. */
  async listCategories(locale: string): Promise<{ id: string; name: string; groupKey: string | null }[]> {
    return rowsOf(await this.db.execute(sql`select c.id, coalesce(t.name, c.name) as name, c.group_key
      from business_categories c left join business_category_translations t on t.category_id = c.id and t.locale = ${locale}
      where c.is_active = true order by c.sort_order, c.name`)).map((r) => ({ id: r.id as string, name: r.name as string, groupKey: (r.group_key as string | null) ?? null }));
  }

  /* ---------- Business participation (R02) ---------- */

  /** Why a business cannot be discovered, from live data. Empty means eligible to opt in. */
  async eligibilityProblems(businessId: string): Promise<string[]> {
    const r = rowsOf(await this.db.execute(sql`select b.status, b.category_id, bp.publication_state
      from businesses b left join business_public_profiles bp on bp.business_id = b.id where b.id = ${businessId}::uuid`))[0];
    if (!r) return ['BUSINESS_NOT_FOUND'];
    const out: string[] = [];
    if (r.status !== 'active') out.push('BUSINESS_NOT_ACTIVE');
    if (r.publication_state !== 'published') out.push('PROFILE_NOT_PUBLISHED');
    if (!r.category_id) out.push('CATEGORY_MISSING');
    return out;
  }

  async getParticipation(businessId: string) {
    const r = rowsOf(await this.db.execute(sql`select status, disclosure_version, consented_at, withdrawn_at from discovery_business_participation where business_id = ${businessId}::uuid`))[0];
    const problems = await this.eligibilityProblems(businessId);
    return {
      status: (r?.status as string | undefined) ?? 'not_participating',
      disclosureVersion: (r?.disclosure_version as string | undefined) ?? null,
      consentedAt: (r?.consented_at as Date | undefined) ?? null,
      withdrawnAt: (r?.withdrawn_at as Date | undefined) ?? null,
      eligible: problems.length === 0,
      problems,
      currentDisclosureVersion: DISCOVERY_DISCLOSURE_VERSION,
    };
  }

  async optIn(businessId: string, userId: string): Promise<void> {
    const problems = await this.eligibilityProblems(businessId);
    if (problems.length > 0) throw new AppError('This business is not eligible for discovery.', 409, 'DISCOVERY_NOT_ELIGIBLE', { problems });
    await this.db.execute(sql`insert into discovery_business_participation (business_id, status, disclosure_version, consented_at, consented_by, updated_at)
      values (${businessId}::uuid, 'participating', ${DISCOVERY_DISCLOSURE_VERSION}, now(), ${userId}::uuid, now())
      on conflict (business_id) do update set status = 'participating', disclosure_version = excluded.disclosure_version, consented_at = now(),
        consented_by = excluded.consented_by, withdrawn_at = null, withdrawn_by = null, updated_at = now()`);
  }

  async withdraw(businessId: string, userId: string): Promise<boolean> {
    const r = await this.db.execute(sql`update discovery_business_participation set status = 'withdrawn', withdrawn_at = now(), withdrawn_by = ${userId}::uuid, updated_at = now()
      where business_id = ${businessId}::uuid and status = 'participating' returning business_id`);
    return rowsOf(r).length > 0;
  }

  /* ---------- Engine inputs (R02 / R03) ---------- */

  private async loadCandidates(customerId: string | null, businessIdsToExclude: string[], locale: string, now: Date): Promise<(Candidate & { profileHandle: string; displayName: string; summary: string | null; categoryName: string | null })[]> {
    const rows = rowsOf(await this.db.execute(sql`
      select b.id as business_id, b.category_id, bp.profile_handle, dbp.consented_at,
        exists (select 1 from b2b_participations x where x.business_id = b.id and x.status = 'active') as b2b,
        (select t.display_name from business_profile_revision_translations t where t.revision_id = bp.published_revision_id order by (t.locale = ${locale}) desc, (t.locale = 'en') desc limit 1) as display_name,
        (select t.summary from business_profile_revision_translations t where t.revision_id = bp.published_revision_id order by (t.locale = ${locale}) desc, (t.locale = 'en') desc limit 1) as summary,
        (select coalesce(ct.name, c.name) from business_categories c left join business_category_translations ct on ct.category_id = c.id and ct.locale = ${locale} where c.id = b.category_id) as category_name,
        coalesce(array(select distinct upper(l.country_code) from business_profile_revision_locations l where l.revision_id = bp.published_revision_id and l.country_code is not null), '{}') as countries,
        coalesce(array(select distinct lower(l.city) from business_profile_revision_locations l where l.revision_id = bp.published_revision_id and l.city is not null), '{}') as cities
      from businesses b
      join discovery_business_participation dbp on dbp.business_id = b.id and dbp.status = 'participating'
      join business_public_profiles bp on bp.business_id = b.id and bp.publication_state = 'published' and bp.published_revision_id is not null
      where b.status = 'active' and b.category_id is not null
      order by b.id limit ${CANDIDATE_LIMIT}`));
    const excluded = new Set(businessIdsToExclude);
    const related = new Set<string>();
    const partnerOfRelated = new Set<string>();
    const exposures = new Map<string, Date[]>();
    if (customerId) {
      const rel = rowsOf(await this.db.execute(sql`
        select business_id from network_follows where customer_id = ${customerId}::uuid
        union select business_id from business_customer_memberships where customer_id = ${customerId}::uuid and status = 'active'`));
      for (const r of rel) related.add(r.business_id as string);
      if (related.size > 0) {
        const partners = rowsOf(await this.db.execute(sql`select business_a_id, business_b_id from b2b_partnerships where status = 'active'
          and (business_a_id in (${sql.join([...related].map((id) => sql`${id}::uuid`), sql`, `)}) or business_b_id in (${sql.join([...related].map((id) => sql`${id}::uuid`), sql`, `)}))`));
        for (const p of partners) { partnerOfRelated.add(p.business_a_id as string); partnerOfRelated.add(p.business_b_id as string); }
      }
      const ex = rowsOf(await this.db.execute(sql`select business_id, shown_at from discovery_exposures
        where customer_id = ${customerId}::uuid and shown_at >= ${new Date(now.getTime() - EXPOSURE_WINDOW_DAYS * 86_400_000)}`));
      for (const e of ex) { const k = e.business_id as string; const a = exposures.get(k) ?? []; a.push(new Date(e.shown_at as string | Date)); exposures.set(k, a); }
    }
    return rows.filter((r) => !excluded.has(r.business_id as string)).map((r) => {
      const id = r.business_id as string;
      return {
        businessId: id, categoryId: r.category_id as string,
        countries: (r.countries as string[]) ?? [], cities: (r.cities as string[]) ?? [],
        participatingSince: new Date(r.consented_at as string | Date),
        exposures: exposures.get(id) ?? [],
        hasRelationship: related.has(id),
        viaPartner: partnerOfRelated.has(id) && !related.has(id),
        b2bParticipant: r.b2b === true,
        profileHandle: r.profile_handle as string,
        displayName: (r.display_name as string | null) ?? '',
        summary: (r.summary as string | null) ?? null,
        categoryName: (r.category_name as string | null) ?? null,
      };
    }).filter((c) => c.displayName !== '');
  }

  /** Customer discovery (modes business, local, interest, network). Records the exposure of every returned business. */
  async customerFeed(customerId: string, mode: Exclude<RankingMode, 'b2b'>, locale: string, now: Date, limit?: number): Promise<DiscoveryItem[]> {
    const prefs = await this.getPreferences(customerId);
    const signals: CustomerSignals = { interestCategoryIds: new Set(prefs.interestCategoryIds), country: prefs.countryCode, city: prefs.city };
    const candidates = await this.loadCandidates(customerId, [], locale, now);
    // A different seed per customer per hour keeps one page stable while still rotating across the day.
    const seed = `${customerId}:${now.toISOString().slice(0, 13)}:${mode}`;
    const ranked = rankDiscovery(mode, candidates, signals, now, seed, limit);
    const byId = new Map(candidates.map((c) => [c.businessId, c]));
    const items: DiscoveryItem[] = [];
    let position = 0;
    for (const r of ranked) {
      const c = byId.get(r.candidate.businessId)!;
      const ins = rowsOf(await this.db.execute(sql`insert into discovery_exposures (customer_id, business_id, mode, position, shown_at)
        values (${customerId}::uuid, ${c.businessId}::uuid, ${mode}, ${position}, ${now}) returning id`));
      items.push({ exposureId: (ins[0]?.id as string | undefined) ?? null, profileHandle: c.profileHandle, displayName: c.displayName, summary: c.summary, categoryName: c.categoryName, position, reasons: r.reasons });
      position++;
    }
    return items;
  }

  /** B2B discovery for a business: other participating businesses that also hold an active B2B participation, excluding itself and current partners. */
  async b2bFeed(businessId: string, locale: string, now: Date, limit?: number): Promise<DiscoveryItem[]> {
    const partners = rowsOf(await this.db.execute(sql`select business_a_id, business_b_id from b2b_partnerships
      where status = 'active' and (business_a_id = ${businessId}::uuid or business_b_id = ${businessId}::uuid)`));
    const exclude = [businessId, ...partners.flatMap((p) => [p.business_a_id as string, p.business_b_id as string])];
    const candidates = await this.loadCandidates(null, exclude, locale, now);
    const signals: CustomerSignals = { interestCategoryIds: new Set(), country: null, city: null };
    const ranked = rankDiscovery('b2b', candidates, signals, now, `${businessId}:${now.toISOString().slice(0, 10)}:b2b`, limit);
    const byId = new Map(candidates.map((c) => [c.businessId, c]));
    return ranked.map((r, position) => { const c = byId.get(r.candidate.businessId)!; return { exposureId: null, profileHandle: c.profileHandle, displayName: c.displayName, summary: c.summary, categoryName: c.categoryName, position, reasons: r.reasons }; });
  }

  /** Marks the customer's own exposure as opened. Another customer's exposure id changes nothing. */
  async markOpened(customerId: string, exposureId: string): Promise<boolean> {
    const r = await this.db.execute(sql`update discovery_exposures set opened_at = now() where id = ${exposureId}::uuid and customer_id = ${customerId}::uuid and opened_at is null returning id`);
    return rowsOf(r).length > 0;
  }

  /** R08: raw distinct-customer counts for one business. Aggregates only; suppression is applied by the caller (discovery-analytics.ts). */
  async analyticsCounts(businessId: string, rangeDays: DiscoveryAnalyticsRange, now: Date): Promise<RawDiscoveryCounts> {
    const since = new Date(now.getTime() - rangeDays * 86_400_000);
    const head = rowsOf(await this.db.execute(sql`
      select count(distinct e.customer_id)::int as reach, count(*)::int as impressions,
        count(distinct e.customer_id) filter (where e.opened_at is not null)::int as opened,
        count(distinct e.customer_id) filter (where exists (
          select 1 from network_follows f where f.customer_id = e.customer_id and f.business_id = e.business_id
            and f.created_at >= e.shown_at and f.created_at < e.shown_at + make_interval(days => ${CONVERSION_WINDOW_DAYS})))::int as followed
      from discovery_exposures e where e.business_id = ${businessId}::uuid and e.shown_at >= ${since}`))[0] ?? {};
    const modes = rowsOf(await this.db.execute(sql`select mode, count(distinct customer_id)::int as n from discovery_exposures
      where business_id = ${businessId}::uuid and shown_at >= ${since} group by mode`));
    const byMode: RawDiscoveryCounts['byMode'] = { business: 0, local: 0, interest: 0, network: 0, b2b: 0 };
    for (const m of modes) { const k = String(m.mode); if (k in byMode) byMode[k as keyof typeof byMode] = Number(m.n); }
    return { reach: Number(head.reach ?? 0), impressions: Number(head.impressions ?? 0), openedCustomers: Number(head.opened ?? 0), followedCustomers: Number(head.followed ?? 0), byMode };
  }

  /** Retention: deletes exposure rows older than the retention window. Returns the number deleted. */
  async purgeExpiredExposures(now: Date): Promise<number> {
    const r = await this.db.execute(sql`delete from discovery_exposures where shown_at < ${new Date(now.getTime() - EXPOSURE_RETENTION_DAYS * 86_400_000)} returning id`);
    return rowsOf(r).length;
  }
}
