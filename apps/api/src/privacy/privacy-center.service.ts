import { and, desc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { Database } from '../db/client';
import {
  businesses, consentGrants, legalDocumentVersions, privacyRightsRequests, PRIVACY_RIGHTS_KINDS,
  type ConsentPurpose, type PrivacyRightsKind,
} from '../db/schema';
import { AppError } from '../lib/errors';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * LEGAL-CENTER-01H: the customer's Privacy and Consent Preferences, built on the EXISTING consent ledger (`consent_grants`); no second ledger.
 *
 * Purposes stay independent and keep their own enforcement:
 *   required acknowledgments  terms_acceptance / privacy_notice_presented  -> evidence only, never switchable here
 *   optional platform choice  platform_marketing                           -> grant / withdraw here, on the server
 *   business marketing        marketing (scope = channel, per business)    -> managed through the existing communications consent routes
 *   loyalty permission        join_loyalty (per business)                  -> withdrawn through the existing consent revoke (it ends that membership)
 *   Community                 community_membership + profile discoverable  -> membership via the Community hub; only WITHDRAWAL of discoverability here
 * Withdrawing one never touches another. A withdrawal is never undone by a retry: becoming active again is only ever a new, explicit grant that
 * writes a new row, so the earlier decision stays as history.
 */
export const REQUIRED_PURPOSES: readonly ConsentPurpose[] = ['terms_acceptance', 'privacy_notice_presented'];
export type PreferenceState = 'none' | 'granted' | 'withdrawn';

const stale = () => new AppError('Your preferences changed elsewhere. Review the current setting and try again.', 409, 'PREFERENCE_STALE');
const dateOrNull = (d: Date | null) => (d ? d.toISOString() : null);

export type HistoryEntry = {
  id: string; category: 'required' | 'optional' | 'business_marketing' | 'loyalty' | 'community' | 'research' | 'discovery' | 'other';
  purpose: string; channel: string | null; businessName: string | null; status: 'active' | 'withdrawn' | 'expired' | 'used';
  documentTitle: string | null; versionNo: number | null; versionLabel: string; decidedAt: string; endedAt: string | null;
  action: 'preference' | 'loyalty_withdraw' | 'community_hub' | 'business_marketing' | 'none';
};

const categoryOf = (purpose: ConsentPurpose): HistoryEntry['category'] => {
  if (purpose === 'terms_acceptance' || purpose === 'privacy_notice_presented') return 'required';
  if (purpose === 'platform_marketing') return 'optional';
  if (purpose === 'marketing') return 'business_marketing';
  if (purpose === 'join_loyalty') return 'loyalty';
  if (purpose === 'community_membership') return 'community';
  if (purpose === 'survey_participation') return 'research';
  if (purpose === 'offer_discovery') return 'discovery'; // TCSA-11: managed on the customer's Offers screen; shown here as history only
  return 'other';
};

export class PrivacyCenterService {
  constructor(private readonly db: Database) {}

  private async platformMarketingState(db: Database | Tx, customerId: string): Promise<{ state: PreferenceState; since: Date | null }> {
    const [latest] = await db.select().from(consentGrants)
      .where(and(eq(consentGrants.customerId, customerId), eq(consentGrants.purpose, 'platform_marketing')))
      .orderBy(desc(consentGrants.grantedAt), desc(consentGrants.createdAt)).limit(1);
    if (!latest) return { state: 'none', since: null };
    const live = latest.status === 'active' && (!latest.expiresAt || latest.expiresAt.getTime() > Date.now());
    return live ? { state: 'granted', since: latest.grantedAt } : { state: 'withdrawn', since: latest.revokedAt ?? latest.grantedAt };
  }

  /** Grant or withdraw optional platform marketing. Serialised per customer; stale views and retries can never flip a decision unintentionally. */
  async setPlatformMarketing(customerId: string, desired: 'granted' | 'withdrawn', expected: PreferenceState): Promise<{ state: PreferenceState; since: string | null }> {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`privacy_center:platform_marketing:${customerId}`}))`);
      const current = await this.platformMarketingState(tx, customerId);
      if (current.state !== expected) throw stale();
      if (desired === 'granted' && current.state !== 'granted') {
        const now = new Date();
        await tx.insert(consentGrants).values({
          customerId, purpose: 'platform_marketing', status: 'active', consentVersion: 'v1', scope: 'platform', grantedAt: now, createdAt: now,
          idempotencyKey: `legal:${customerId}:platform_marketing:privacy_center:${randomUUID()}`, metadata: { source: 'privacy_center', optional: true },
        });
      } else if (desired === 'withdrawn' && current.state === 'granted') {
        await tx.update(consentGrants).set({ status: 'revoked', revokedAt: new Date() })
          .where(and(eq(consentGrants.customerId, customerId), eq(consentGrants.purpose, 'platform_marketing'), eq(consentGrants.status, 'active')));
      }
      const next = await this.platformMarketingState(tx, customerId);
      return { state: next.state, since: dateOrNull(next.since) };
    });
  }

  /**
   * Withdraw (never grant) public Community profile discoverability. Granting needs the profile form in the Community area, where its
   * consequences are shown. Creates nothing; a customer without a profile has nothing to withdraw.
   */
  async withdrawDiscoverability(customerId: string, expectedDiscoverable: boolean): Promise<{ discoverable: boolean | null }> {
    return this.db.transaction(async (tx) => {
      const r = await tx.execute(sql`select discoverable from community_customer_profiles where customer_id = ${customerId}::uuid for update`);
      const row = r.rows[0] as { discoverable: boolean } | undefined;
      if (!row) throw new AppError('You have no Community profile.', 404, 'NO_COMMUNITY_PROFILE');
      if (row.discoverable !== expectedDiscoverable) throw stale();
      if (row.discoverable) await tx.execute(sql`update community_customer_profiles set discoverable = false, updated_at = now() where customer_id = ${customerId}::uuid`);
      return { discoverable: false };
    });
  }

  async fileRequest(customerId: string, kind: PrivacyRightsKind, details: string | undefined, locale: string): Promise<{ ref: string; kind: PrivacyRightsKind; state: 'received' }> {
    if (!PRIVACY_RIGHTS_KINDS.includes(kind)) throw new AppError('Unknown request type.', 422, 'INVALID_PRIVACY_REQUEST');
    const ref = `PRV-${randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()}`;
    const inserted = await this.db.insert(privacyRightsRequests).values({ requestRef: ref, customerId, kind, details: details?.trim() || null, locale })
      .onConflictDoNothing().returning({ ref: privacyRightsRequests.requestRef });
    if (inserted.length === 0) throw new AppError('You already have an open request of this type.', 409, 'PRIVACY_REQUEST_OPEN');
    return { ref, kind, state: 'received' };
  }

  /** Only the customer's own request, and only while it has not been picked up. */
  async cancelRequest(customerId: string, ref: string): Promise<void> {
    const updated = await this.db.update(privacyRightsRequests).set({ state: 'cancelled', closedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(privacyRightsRequests.requestRef, ref), eq(privacyRightsRequests.customerId, customerId), eq(privacyRightsRequests.state, 'received')))
      .returning({ id: privacyRightsRequests.id });
    if (updated.length === 0) throw new AppError('This request cannot be cancelled.', 404, 'PRIVACY_REQUEST_NOT_CANCELLABLE');
  }

  async overview(customerId: string, options: { communicationsEnabled: boolean; limit?: number }) {
    const limit = options.limit ?? 100;
    const rows = await this.db.select({
      g: consentGrants, businessName: businesses.name,
      docTitle: legalDocumentVersions.title, docVersionNo: legalDocumentVersions.versionNo,
    }).from(consentGrants)
      .leftJoin(businesses, eq(businesses.id, consentGrants.businessId))
      .leftJoin(legalDocumentVersions, and(eq(legalDocumentVersions.id, consentGrants.resourceId), eq(consentGrants.resourceType, 'legal_document_version')))
      .where(eq(consentGrants.customerId, customerId))
      .orderBy(desc(consentGrants.grantedAt), desc(consentGrants.id)).limit(limit);

    const now = Date.now();
    const history: HistoryEntry[] = rows.map(({ g, businessName, docTitle, docVersionNo }) => {
      const category = categoryOf(g.purpose);
      const expired = g.status === 'active' && g.expiresAt !== null && g.expiresAt.getTime() <= now;
      const status: HistoryEntry['status'] = g.status === 'revoked' ? 'withdrawn' : g.status === 'consumed' ? 'used' : g.status === 'expired' || expired ? 'expired' : 'active';
      const active = status === 'active';
      const action: HistoryEntry['action'] = !active ? 'none'
        : category === 'optional' ? 'preference' : category === 'loyalty' ? 'loyalty_withdraw'
        : category === 'community' ? 'community_hub' : category === 'business_marketing' ? 'business_marketing' : 'none';
      return {
        id: g.id, category, purpose: g.purpose, channel: g.purpose === 'marketing' ? g.scope : null, businessName: businessName ?? null,
        status, documentTitle: docTitle ?? null, versionNo: docVersionNo ?? null, versionLabel: g.consentVersion,
        decidedAt: g.grantedAt.toISOString(), endedAt: dateOrNull(g.revokedAt ?? g.consumedAt), action,
      };
    });

    const latestRequired = (purpose: ConsentPurpose) => history.find((h) => h.purpose === purpose) ?? null;
    const platform = await this.platformMarketingState(this.db, customerId);

    // Business marketing: the latest decision per business and channel (the ledger rows stay as history).
    const latestByBusinessChannel = new Map<string, { businessId: string; name: string; channel: string; state: 'granted' | 'withdrawn'; since: string }>();
    const marketing = await this.db.select({ g: consentGrants, name: businesses.name }).from(consentGrants)
      .innerJoin(businesses, eq(businesses.id, consentGrants.businessId))
      .where(and(eq(consentGrants.customerId, customerId), eq(consentGrants.purpose, 'marketing')))
      .orderBy(desc(consentGrants.grantedAt), desc(consentGrants.id));
    for (const { g, name } of marketing) {
      const key = `${g.businessId}:${g.scope}`;
      if (latestByBusinessChannel.has(key) || !g.businessId || !g.scope) continue;
      const live = g.status === 'active' && (!g.expiresAt || g.expiresAt.getTime() > now);
      latestByBusinessChannel.set(key, { businessId: g.businessId, name, channel: g.scope, state: live ? 'granted' : 'withdrawn', since: (live ? g.grantedAt : g.revokedAt ?? g.grantedAt).toISOString() });
    }

    const profile = await this.db.execute(sql`select discoverable from community_customer_profiles where customer_id = ${customerId}::uuid`);
    const discoverable = (profile.rows[0] as { discoverable: boolean } | undefined)?.discoverable ?? null;
    const communityActive = history.some((h) => h.purpose === 'community_membership' && h.status === 'active');

    const requests = await this.db.select({
      ref: privacyRightsRequests.requestRef, kind: privacyRightsRequests.kind, state: privacyRightsRequests.state,
      createdAt: privacyRightsRequests.createdAt, closedAt: privacyRightsRequests.closedAt,
    }).from(privacyRightsRequests).where(eq(privacyRightsRequests.customerId, customerId)).orderBy(desc(privacyRightsRequests.createdAt)).limit(50);

    const loyaltyActive = history.filter((h) => h.purpose === 'join_loyalty' && h.status === 'active');
    return {
      required: { terms: latestRequired('terms_acceptance'), privacy: latestRequired('privacy_notice_presented') },
      optional: { platformMarketing: { state: platform.state, since: dateOrNull(platform.since) } },
      communication: {
        businessMarketingAvailable: options.communicationsEnabled,
        businessMarketing: [...latestByBusinessChannel.values()],
      },
      community: { membershipActive: communityActive, discoverable },
      loyalty: loyaltyActive.map((h) => ({ id: h.id, businessName: h.businessName, since: h.decidedAt })),
      requests: requests.map((r) => ({ ref: r.ref, kind: r.kind, state: r.state, createdAt: r.createdAt.toISOString(), closedAt: dateOrNull(r.closedAt) })),
      history: history.filter((h) => h.category !== 'other'),
    };
  }
}
