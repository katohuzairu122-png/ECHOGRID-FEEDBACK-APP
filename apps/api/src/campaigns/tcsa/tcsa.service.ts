import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Database } from '../../db/client';
import { AppError } from '../../lib/errors';
import { APPROVED_PLAN_ENTITLEMENTS } from '../../communications/approved-plans';
import { subscriptionState } from '../../communications/campaign';
import { effectiveSubscriptionStatus, lookupSubscription } from '../../entitlements/entitlement-enforcement';
import { evaluateCommercial, type CommercialCapability, type CommercialGrant } from '../../entitlements/tcsa-commercial';
import { APPROVED_COMMERCIAL_GRANTS } from '../../entitlements/tcsa-grants';
import { publish, type Publication } from './publication';
import { TcsaPublicationStore, TcsaTicketStore } from './tcsa.store';
import { templates, type ProductSpec } from './policy';
import { TicketService } from './ticket-service';
import { BusinessSegmentService } from '../../communications/segment.service';
import { commercialCapabilities } from '../../entitlements/tcsa-commercial';
import { usageExpansionEligible } from '../../entitlements/tcsa-grants';
import { usagePeriod } from './tcsa.store';
import { screenPublication } from './tcsa-audience';

const UUID = z.uuid();
const rule = z.strictObject({ kind: z.enum(['referral', 'survey', 'purchase', 'community']), count: z.number().int().min(1).max(1000), productId: z.string().min(1).max(64).optional(), surveyId: UUID.optional(), minMinor: z.number().int().min(0).max(1e12).optional() });
const product = z.strictObject({
  name: z.string().trim().min(1).max(120), reference: z.string().trim().min(1).max(64).optional(), description: z.string().max(1000).optional(), imageUrl: z.string().max(500).regex(/^https:\/\/\S+$/).optional(),
  regularUnitMinor: z.number().int().min(1).max(1e12), promoUnitMinor: z.number().int().min(0).max(1e12), maxPerCustomer: z.number().int().min(1).max(1e7),
});
const terms = z.strictObject({
  product: product.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/), rewardMinor: z.number().int().min(1).max(1e12), quantity: z.number().int().min(1).max(1e7), maxHeld: z.number().int().min(1).max(100),
  starts: z.number().int().min(0), ends: z.number().int().min(1), branches: z.array(UUID).min(1).max(200), rules: z.array(rule).min(1).max(4), minRedeemMinor: z.number().int().min(0).max(1e12),
});
/** The client NEVER supplies merchant, funding or the campaign id: they are fixed by the server from the authenticated business and the publication id. */
export const publishBody = z.strictObject({
  publicationId: UUID,
  audience: z.enum(['business', 'community', 'network', 'public', 'segment']),
  segmentId: UUID.optional(),
  surveyId: UUID.optional(),
  campaign: z.strictObject({ template: z.enum(Object.keys(templates) as [keyof typeof templates, ...(keyof typeof templates)[]]), version: z.number().int().min(1).max(1000), terms }).optional(),
});
export type PublishBody = z.infer<typeof publishBody>;

type HttpStatus = ConstructorParameters<typeof AppError>[1];
const MAP: Record<string, [HttpStatus, string]> = {
  forbidden: [403, 'FORBIDDEN'], entitlement_denied: [403, 'ENTITLEMENT_REQUIRED'], survey_not_found: [404, 'NOT_FOUND'], segment_not_found: [404, 'NOT_FOUND'],
  idempotency_conflict: [409, 'IDEMPOTENCY_CONFLICT'], claim_denied: [409, 'CLAIM_DENIED'], activation_denied: [409, 'ACTIVATION_DENIED'], redemption_denied: [409, 'REDEMPTION_DENIED'],
  invalid_publication: [422, 'VALIDATION_ERROR'], invalid_terms: [422, 'VALIDATION_ERROR'], invalid_rule: [422, 'VALIDATION_ERROR'], invalid_template: [422, 'VALIDATION_ERROR'], tenant_mismatch: [422, 'VALIDATION_ERROR'],
  template_rule_mismatch: [422, 'VALIDATION_ERROR'], combined_requires_multiple_conditions: [422, 'VALIDATION_ERROR'], product_required: [422, 'VALIDATION_ERROR'],
  minimum_spend_required: [422, 'VALIDATION_ERROR'], invalid_product: [422, 'VALIDATION_ERROR'], allocation_exhausted: [409, 'ALLOCATION_EXHAUSTED'], repeat_purchase_required: [422, 'VALIDATION_ERROR'], account_unavailable: [503, 'UNAVAILABLE'],
};
/** Domain errors carry stable codes; anything unexpected is rethrown untouched (the global handler hides detail). */
export function mapTcsaError(e: unknown): unknown {
  const code = (e as Error)?.message;
  const hit = code ? MAP[code] : undefined;
  return hit ? new AppError(hit[1] === 'ENTITLEMENT_REQUIRED' ? 'Your plan does not include this capability.' : 'The request was not accepted.', hit[0], hit[1]) : e;
}

/** What a customer or cashier may see of a product promotion: never an internal id, only the offer. */
export type PublicProduct = { name: string; description?: string; imageUrl?: string; regularUnitMinor: number; promoUnitMinor: number; maxPerCustomer: number };
const publicProduct = (p: ProductSpec): PublicProduct => ({ name: p.name, ...(p.description ? { description: p.description } : {}), ...(p.imageUrl ? { imageUrl: p.imageUrl } : {}), regularUnitMinor: p.regularUnitMinor, promoUnitMinor: p.promoUnitMinor, maxPerCustomer: p.maxPerCustomer });

export class TcsaService {
  /** `grants` is injectable for tests only; every route uses the Owner-approved list. */
  constructor(private readonly db: Database, private readonly now: () => Date = () => new Date(), private readonly grants: readonly CommercialGrant[] = APPROVED_COMMERCIAL_GRANTS, private readonly extended = false) {}

  async publish(businessId: string, actorId: string, body: PublishBody): Promise<{ id: string; status: string; screening?: { verdict: string; reasons: string[] } }> {
    if (body.audience === 'public') throw new AppError('The public audience is not available.', 422, 'PUBLIC_AUDIENCE_DISABLED');
    const promo = body.campaign?.template === 'product_promotion' ? body.campaign.terms.product : undefined;
    const { product: _discarded, ...termsRest } = body.campaign?.terms ?? ({} as NonNullable<PublishBody['campaign']>['terms']);
    void _discarded;
    const campaign = body.campaign
      ? { template: body.campaign.template, version: body.campaign.version, terms: { ...termsRest, ...(promo ? { product: { name: promo.name, ...(promo.reference ? { reference: promo.reference } : {}), ...(promo.description ? { description: promo.description } : {}), ...(promo.imageUrl ? { imageUrl: promo.imageUrl } : {}), regularUnitMinor: promo.regularUnitMinor, promoUnitMinor: promo.promoUnitMinor, maxPerCustomer: promo.maxPerCustomer }, rewardMinor: promo.regularUnitMinor - promo.promoUnitMinor, minRedeemMinor: 0 } : {}), rules: body.campaign.terms.rules.map((r) => ({ kind: r.kind, count: r.kind === 'purchase' && promo ? 1 : r.count, ...(r.kind === 'purchase' && promo ? { productId: promo.reference ?? promo.name } : r.productId !== undefined ? { productId: r.productId } : {}), ...(r.surveyId !== undefined ? { surveyId: r.surveyId } : {}), ...(r.minMinor !== undefined ? { minMinor: r.minMinor } : {}) })), id: body.publicationId, merchantId: businessId, funding: 'merchant' as const } }
      : undefined;
    const input: Publication = { id: body.publicationId, merchantId: businessId, audience: body.audience, ...(body.segmentId ? { segmentId: body.segmentId } : {}), ...(body.surveyId ? { surveyId: body.surveyId } : {}), ...(campaign ? { campaign } : {}) };
    try {
      await publish(new TcsaPublicationStore(this.db, this.now, this.grants, this.extended), actorId, input);
    } catch (e) { throw mapTcsaError(e); }
    let r = await this.db.execute<{ status: string }>(sql`select status from tcsa_publications where id = ${body.publicationId}`);
    if (r.rows[0]?.status === 'pending_screening') {
      // Automated screening runs at once. If it cannot be completed the publication stays pending_screening (never an implied pass) and can be re-screened.
      let screening: { verdict: string; reasons: string[] } | undefined;
      try { const o = await screenPublication(this.db, body.publicationId); screening = { verdict: o.verdict, reasons: o.reasons ?? [] }; } catch (e) { if (!(e instanceof AppError && e.code === 'SCREENING_UNAVAILABLE')) throw e; }
      r = await this.db.execute<{ status: string }>(sql`select status from tcsa_publications where id = ${body.publicationId}`);
      return { id: body.publicationId, status: r.rows[0]?.status ?? 'pending_review', ...(screening ? { screening } : {}) };
    }
    return { id: body.publicationId, status: r.rows[0]?.status ?? 'pending_review' };
  }

  /** Re-run automated screening for one of this business's publications that is still waiting for it. */
  async rescreen(businessId: string, publicationId: string): Promise<{ status: string; verdict: string }> {
    const r = await this.db.execute<{ business_id: string }>(sql`select business_id from tcsa_publications where id = ${publicationId}`);
    if (r.rows[0]?.business_id !== businessId) throw new AppError('Not found.', 404, 'NOT_FOUND');
    return screenPublication(this.db, publicationId);
  }

  /** TCSA-09B: allowances, consumption, remaining and reset date for the business's CURRENT plan, from the same grants and metering that enforce publication. */
  async usageSummary(businessId: string) {
    const sub = await lookupSubscription(this.db, businessId);
    const at = this.now();
    const status = effectiveSubscriptionStatus(sub.status, sub.trialEndsAt, at);
    const per = await this.db.execute<{ period_start: Date | null; period_end: Date | null }>(sql`select current_period_start as period_start, current_period_end as period_end from business_subscriptions where business_id = ${businessId}`);
    const periodStart = per.rows[0]?.period_start ? new Date(per.rows[0].period_start) : null;
    const periodEnd = per.rows[0]?.period_end ? new Date(per.rows[0].period_end) : null;
    const period = usagePeriod(periodStart, at);
    const resetsAt = periodEnd ?? new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
    const used = await this.db.execute<{ capability: string; n: string }>(sql`select capability, sum(units)::text as n from tcsa_usage_events where business_id = ${businessId} and period = ${period} group by capability`);
    const usedBy = new Map(used.rows.map((x) => [x.capability, Number(x.n)]));
    const grant = this.grants.filter((g) => g.planId === sub.planKey);
    const g = grant.length === 1 ? grant[0]! : null;
    const capabilities = commercialCapabilities.filter((c) => c !== 'usage_expansion').map((c) => {
      const allowance = g?.capabilities.includes(c) ? g.limits[c] ?? null : null;
      const consumed = usedBy.get(c) ?? 0;
      return { capability: c, available: evaluateCommercial(c, { subscription: subscriptionState(status), planId: sub.planKey }, APPROVED_PLAN_ENTITLEMENTS, this.grants, 0, 1).allowed, allowance, consumed, remaining: allowance === null ? null : Math.max(0, allowance - consumed) };
    });
    // Upgrade eligibility is only "a plan with a grant exists that has a larger allowance for something"; it names no price.
    const rank = ['starter', 'growth', 'business'];
    const higher = rank.slice(rank.indexOf(sub.planKey ?? '') + 1).filter((k) => this.grants.some((x) => x.planId === k));
    return { planKey: sub.planKey, subscriptionStatus: status, period, resetsAt: resetsAt.toISOString(), capabilities, upgradeEligible: sub.planKey !== null && rank.includes(sub.planKey) && higher.length > 0, usageExpansionEligible: usageExpansionEligible(sub.planKey), enterpriseContractual: sub.planKey === 'enterprise' };
  }

  async getDiscoveryPreferences(customerId: string) {
    const r = await this.db.execute<{ discover_community: boolean; discover_network: boolean }>(sql`select discover_community, discover_network from tcsa_discovery_preferences where customer_id = ${customerId}`);
    return { discoverCommunity: r.rows[0]?.discover_community ?? false, discoverNetwork: r.rows[0]?.discover_network ?? false };
  }

  /**
   * TCSA-11: the customer's discovery choice and its consent evidence move together. Turning an audience ON writes a platform-level `offer_discovery` consent
   * grant (scope community | network, versioned, with its own idempotency key); turning it OFF revokes the active grant. Serialised per customer, self-healing
   * (decided from the grants, not from the previous switch) and independent of every other consent purpose: it is in-app discovery only and is never
   * marketing consent, so no external message is allowed by it.
   */
  async setDiscoveryPreferences(customerId: string, v: { discoverCommunity: boolean; discoverNetwork: boolean }) {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`tcsa:discovery:${customerId}`}))`);
      await tx.execute(sql`insert into tcsa_discovery_preferences (customer_id, discover_community, discover_network) values (${customerId}, ${v.discoverCommunity}, ${v.discoverNetwork})
        on conflict (customer_id) do update set discover_community = excluded.discover_community, discover_network = excluded.discover_network, updated_at = now()`);
      const live = await tx.execute<{ scope: string }>(sql`select distinct scope from consent_grants where customer_id = ${customerId} and purpose = 'offer_discovery' and status = 'active' and (expires_at is null or expires_at > now())`);
      const have = new Set(live.rows.map((r) => r.scope));
      for (const [scope, want] of [['community', v.discoverCommunity], ['network', v.discoverNetwork]] as const) {
        if (want && !have.has(scope)) {
          await tx.execute(sql`insert into consent_grants (customer_id, purpose, scope, consent_version, status, idempotency_key, metadata, granted_at, created_at)
            values (${customerId}, 'offer_discovery', ${scope}, 'v1', 'active', ${`discovery:${customerId}:${scope}:${crypto.randomUUID()}`}, ${JSON.stringify({ source: 'offer_discovery_preferences' })}::jsonb, now(), now())`);
        } else if (!want && have.has(scope)) {
          await tx.execute(sql`update consent_grants set status = 'revoked', revoked_at = now() where customer_id = ${customerId} and purpose = 'offer_discovery' and scope = ${scope} and status = 'active'`);
        }
      }
    });
    return v;
  }

  /**
   * TCSA-09E: offers from businesses the customer has NOT joined, only for audiences the customer opted into, only when the extended-audience control is on.
   * Discovery is read-only: it shows no business identity beyond the id, claims nothing and sends no message.
   */
  async discoverOffers(customerId: string) {
    if (!this.extended) return [];
    const prefs = await this.getDiscoveryPreferences(customerId);
    const grants = await this.db.execute<{ scope: string }>(sql`select distinct scope from consent_grants where customer_id = ${customerId} and purpose = 'offer_discovery' and status = 'active' and (expires_at is null or expires_at > now())`);
    const consented = new Set(grants.rows.map((g) => g.scope));
    // Both the customer's switch AND its active consent record are required: an audience without recorded consent is never discoverable.
    const audiences = [prefs.discoverCommunity && consented.has('community') ? 'community' : null, prefs.discoverNetwork && consented.has('network') ? 'network' : null].filter((a): a is string => a !== null);
    if (audiences.length === 0) return [];
    const r = await this.db.execute<{ id: string; business_id: string; audience: string; template: string; terms: Record<string, unknown> }>(sql`
      select p.id, p.business_id, p.audience, p.template, p.terms from tcsa_publications p
      where p.status = 'active' and p.audience in (${sql.join(audiences.map((a) => sql`${a}`), sql`, `)}) and p.terms is not null
        and not exists (select 1 from business_customer_memberships m where m.business_id = p.business_id and m.customer_id = ${customerId} and m.status = 'active' and m.deleted_at is null)
      order by p.created_at desc limit 100`);
    const now = this.now().getTime();
    const out: { id: string; businessId: string; audience: string; template: string; rewardMinor: number; currency: string; starts: number; ends: number; product?: PublicProduct }[] = [];
    const open = new Map<string, boolean>();
    for (const row of r.rows) {
      const t = row.terms as unknown as { rewardMinor: number; currency: string; starts: number; ends: number; product?: ProductSpec };
      if (now < t.starts || now >= t.ends) continue;
      if (!open.has(row.business_id)) open.set(row.business_id, await this.capabilityOpen(row.business_id, 'campaign_publish'));
      if (!open.get(row.business_id)) continue;
      out.push({ id: row.id, businessId: row.business_id, audience: row.audience, template: row.template, rewardMinor: t.rewardMinor, currency: t.currency, starts: t.starts, ends: t.ends, ...(t.product ? { product: publicProduct(t.product) } : {}) });
    }
    return out;
  }

  async listForBusiness(businessId: string) {
    const r = await this.db.execute<{ id: string; audience: string; survey_id: string | null; template: string | null; status: string; created_at: Date; tickets: number; redeemed: number }>(sql`
      select p.id, p.audience, p.survey_id, p.template, p.status, p.created_at,
             (select count(*)::int from tcsa_tickets t where t.publication_id = p.id) as tickets,
             (select count(*)::int from tcsa_tickets t where t.publication_id = p.id and t.state = 'redeemed') as redeemed
      from tcsa_publications p where p.business_id = ${businessId} order by p.created_at desc limit 100`);
    return r.rows.map((x) => ({ id: x.id, audience: x.audience, surveyId: x.survey_id, template: x.template, status: x.status, createdAt: new Date(x.created_at).toISOString(), tickets: x.tickets, redeemed: x.redeemed }));
  }

  /** Delivery-time authority: the business must STILL hold an approved grant for the capability (a downgrade or lapse stops new claims; earned tickets are kept). */
  async capabilityOpen(businessId: string, capability: CommercialCapability): Promise<boolean> {
    const sub = await lookupSubscription(this.db, businessId);
    const status = effectiveSubscriptionStatus(sub.status, sub.trialEndsAt, this.now());
    return evaluateCommercial(capability, { subscription: subscriptionState(status), planId: sub.planKey }, APPROVED_PLAN_ENTITLEMENTS, this.grants, 0, 1).allowed;
  }

  /** Customer read model: active campaigns of businesses the customer is an ACTIVE member of, member audience and own-segment audience only (membership evaluated now), entitlement re-checked now. */
  /**
   * TCSA-10: the business a customer would join to claim a discovered offer. Uses the SAME eligibility as discovery (control on, the customer's own audience
   * choice, an active campaign inside its window, an open business capability, a business the customer has not joined), so a join can never be opened for
   * an offer the customer could not see. Anything else is the generic 404.
   */
  async offerBusiness(customerId: string, publicationId: string): Promise<string> {
    const offer = (await this.discoverOffers(customerId)).find((o) => o.id === publicationId);
    if (!offer) throw new AppError('Not found.', 404, 'NOT_FOUND');
    return offer.businessId;
  }

  async visibleToCustomer(customerId: string) {
    const r = await this.db.execute<{ id: string; business_id: string; template: string; segment_id: string | null; terms: Record<string, unknown> }>(sql`
      select p.id, p.business_id, p.template, p.segment_id, p.terms from tcsa_publications p
      join business_customer_memberships m on m.business_id = p.business_id and m.customer_id = ${customerId} and m.status = 'active' and m.deleted_at is null
      where p.status = 'active' and p.audience in ('business', 'segment', 'community', 'network') and p.terms is not null order by p.created_at desc limit 100`);
    const now = this.now().getTime();
    const open = new Map<string, boolean>();
    const segs = new Map<string, Set<string>>();
    const out: { product?: PublicProduct; id: string; businessId: string; template: string; rewardMinor: number; currency: string; starts: number; ends: number; rules: { kind: string; count: number }[] }[] = [];
    for (const row of r.rows) {
      const t = row.terms as unknown as { rewardMinor: number; currency: string; starts: number; ends: number; rules: { kind: string; count: number }[]; product?: ProductSpec };
      if (now < t.starts || now >= t.ends) continue;
      if (row.segment_id && !(await this.inSegment(row.business_id, row.segment_id, customerId, segs))) continue;
      if (!open.has(row.business_id)) open.set(row.business_id, await this.capabilityOpen(row.business_id, 'campaign_publish'));
      if (!open.get(row.business_id)) continue;
      out.push({ ...(t.product ? { product: publicProduct(t.product) } : {}), id: row.id, businessId: row.business_id, template: row.template, rewardMinor: t.rewardMinor, currency: t.currency, starts: t.starts, ends: t.ends, rules: t.rules.map((x) => ({ kind: x.kind, count: x.count })) });
    }
    return out;
  }

  async myTickets(customerId: string) {
    const r = await this.db.execute<{ id: string; publication_id: string; business_id: string; state: string; claimed_at: Date }>(sql`
      select id, publication_id, business_id, state, claimed_at from tcsa_tickets where customer_id = ${customerId} order by claimed_at desc limit 100`);
    return r.rows.map((x) => ({ id: x.id, publicationId: x.publication_id, businessId: x.business_id, state: x.state, claimedAt: new Date(x.claimed_at).toISOString() }));
  }

  private tickets() { return new TicketService(new TcsaTicketStore(this.db), () => this.now().getTime(), () => crypto.randomUUID()); }

  /** The merchant comes from the stored publication, never from the client; membership and entitlement are checked here, the rest is the policy under the campaign lock. */
  /** Own-segment audience: the customer must be a CURRENT member of the business's own active segment (evaluated now). Nothing about the segment is returned to the customer. */
  private async inSegment(businessId: string, segmentId: string, customerId: string, cache: Map<string, Set<string>> = new Map()): Promise<boolean> {
    let ids = cache.get(segmentId);
    if (!ids) { ids = new Set(await new BusinessSegmentService(this.db).memberIds(businessId, segmentId, this.now())); cache.set(segmentId, ids); }
    return ids.has(customerId);
  }

  async claim(customerId: string, publicationId: string) {
    const pub = await this.db.execute<{ business_id: string; segment_id: string | null }>(sql`select business_id, segment_id from tcsa_publications where id = ${publicationId} and status = 'active' and audience in ('business', 'segment', 'community', 'network') and terms is not null`);
    const merchantId = pub.rows[0]?.business_id;
    if (!merchantId) throw new AppError('Not found.', 404, 'NOT_FOUND');
    const member = await this.db.execute(sql`select 1 from business_customer_memberships where business_id = ${merchantId} and customer_id = ${customerId} and status = 'active' and deleted_at is null`);
    if (member.rows.length === 0) throw new AppError('Not found.', 404, 'NOT_FOUND');
    const segmentId = pub.rows[0]?.segment_id;
    if (segmentId && !(await this.inSegment(merchantId, segmentId, customerId))) throw new AppError('Not found.', 404, 'NOT_FOUND');
    if (!(await this.capabilityOpen(merchantId, 'campaign_publish'))) throw new AppError('This offer is not available.', 403, 'ENTITLEMENT_REQUIRED');
    try { const t = await this.tickets().claim(merchantId, publicationId, customerId); return { id: t.id, state: t.state }; } catch (e) { throw mapTcsaError(e); }
  }

  async activate(customerId: string, ticketId: string) {
    const row = await this.db.execute<{ publication_id: string; business_id: string }>(sql`select publication_id, business_id from tcsa_tickets where id = ${ticketId} and customer_id = ${customerId}`);
    const t = row.rows[0];
    if (!t) throw new AppError('Not found.', 404, 'NOT_FOUND');
    try { const r = await this.tickets().activate(t.business_id, t.publication_id, ticketId, customerId); return { id: r.id, state: r.state }; } catch (e) { throw mapTcsaError(e); }
  }

  /** Staff redemption against a cashier-recorded purchase at this merchant. The customer is the TICKET's customer; the purchase must belong to that customer (policy). */
  /**
   * Counter view (cashier): the identified customer's ACTIVE tickets that this business can honour at this branch right now. The customer comes from the signed
   * lookup token (never the client), the branch from the cashier session, and the plan is re-checked. A cashier sees no totals, no other customer's tickets and no evidence.
   */
  async activeTicketsAtCounter(businessId: string, branchId: string | null, customerId: string) {
    if (!(await this.capabilityOpen(businessId, 'campaign_publish'))) return [];
    const r = await this.db.execute<{ id: string; terms: { rewardMinor: number; currency: string; minRedeemMinor: number; starts: number; ends: number; branches: string[] } }>(sql`
      select t.id, p.terms from tcsa_tickets t join tcsa_publications p on p.id = t.publication_id and p.business_id = t.business_id
      where t.business_id = ${businessId} and t.customer_id = ${customerId} and t.state = 'active' and p.status = 'active' and p.terms is not null
      order by t.claimed_at limit 20`);
    const now = this.now().getTime();
    return r.rows
      .filter((x) => now >= x.terms.starts && now < x.terms.ends && (!branchId || x.terms.branches.includes(branchId)))
      .map((x) => ({ id: x.id, rewardMinor: x.terms.rewardMinor, currency: x.terms.currency, minRedeemMinor: x.terms.minRedeemMinor }));
  }

  /**
   * Redeem at the counter. The ticket must belong to the identified customer and the purchase to this branch; every other rule (state, window, minimum, tenant, one
   * purchase funds one redemption, merchant-funded amount, no points or ledger movement) is the same locked redeem() the staff route uses.
   */
  /** The cashier app holds the purchase REQUEST KEY it just used, not the row id: resolve it inside this business for the identified customer only. */
  async redeemAtCounterByKey(businessId: string, branchId: string | null, customerId: string, ticketId: string, purchaseKey: string) {
    const r = await this.db.execute<{ id: string }>(sql`select id from loyalty_purchase_events where business_id = ${businessId} and customer_id = ${customerId} and idempotency_key = ${purchaseKey} limit 1`);
    const id = r.rows[0]?.id;
    if (!id) throw new AppError('Not found.', 404, 'NOT_FOUND');
    return this.redeemAtCounter(businessId, branchId, customerId, ticketId, id);
  }

  async redeemAtCounter(businessId: string, branchId: string | null, customerId: string, ticketId: string, purchaseId: string) {
    const own = await this.db.execute<{ ok: number }>(sql`
      select 1 as ok from tcsa_tickets t, loyalty_purchase_events e
      where t.id = ${ticketId} and t.business_id = ${businessId} and t.customer_id = ${customerId}
        and e.id = ${purchaseId} and e.business_id = ${businessId} and e.customer_id = ${customerId}
        and (${branchId}::uuid is null or e.branch_id = ${branchId}::uuid)`);
    if (!own.rows[0]) throw new AppError('Not found.', 404, 'NOT_FOUND');
    return this.redeem(businessId, ticketId, purchaseId);
  }

  /**
   * Native product promotions at the counter (TCSA-06-R01): the identified customer's claimed or active product tickets that this business can honour at this branch now,
   * with the units still available to this customer. Evidence class of any sale made from them is MERCHANT_ATTESTED.
   */
  async productOffersAtCounter(businessId: string, branchId: string | null, customerId: string) {
    if (!(await this.capabilityOpen(businessId, 'product_promotion'))) return [];
    const r = await this.db.execute<{ id: string; publication_id: string; terms: { product: ProductSpec; currency: string; starts: number; ends: number; quantity: number; branches: string[] } }>(sql`
      select t.id, t.publication_id, p.terms from tcsa_tickets t join tcsa_publications p on p.id = t.publication_id and p.business_id = t.business_id
      where t.business_id = ${businessId} and t.customer_id = ${customerId} and t.state in ('claimed','active') and p.status = 'active' and p.template = 'product_promotion' and p.terms is not null
      order by t.claimed_at limit 20`);
    const now = this.now().getTime();
    const out: { ticketId: string; currency: string; remainingUnits: number; product: PublicProduct }[] = [];
    for (const x of r.rows) {
      if (now < x.terms.starts || now >= x.terms.ends || (branchId && !x.terms.branches.includes(branchId))) continue;
      const used = await this.db.execute<{ total: number; customer: number }>(sql`
        select coalesce(sum(case when kind = 'sale' then units else -units end), 0)::int as total,
               coalesce(sum(case when customer_id = ${customerId} then (case when kind = 'sale' then units else -units end) else 0 end), 0)::int as customer
        from tcsa_product_sales where publication_id = ${x.publication_id}`);
      const remaining = Math.min(x.terms.quantity - Number(used.rows[0]?.total ?? 0), x.terms.product.maxPerCustomer - Number(used.rows[0]?.customer ?? 0));
      if (remaining > 0) out.push({ ticketId: x.id, currency: x.terms.currency, remainingUnits: remaining, product: publicProduct(x.terms.product) });
    }
    return out;
  }

  /** Cashier confirms a sale of a promoted product (merchant-attested). The customer comes from the signed lookup token, the branch and cashier from the session; every other rule is decided by the campaign under lock. */
  async confirmProductSaleAtCounter(businessId: string, branchId: string | null, actorUserId: string, customerId: string, input: { ticketId: string; units: number; promoUnitMinor: number; idempotencyKey: string }) {
    if (!branchId) throw new AppError('Not found.', 404, 'NOT_FOUND');
    const row = await this.db.execute<{ publication_id: string }>(sql`select publication_id from tcsa_tickets where id = ${input.ticketId} and business_id = ${businessId} and customer_id = ${customerId}`);
    const pub = row.rows[0];
    if (!pub) throw new AppError('Not found.', 404, 'NOT_FOUND');
    if (!(await this.capabilityOpen(businessId, 'product_promotion'))) throw new AppError('This offer is not available.', 403, 'ENTITLEMENT_REQUIRED');
    try {
      const sale = await this.tickets().confirmProductSale(businessId, pub.publication_id, input.ticketId, customerId, { branchId, actorUserId, units: input.units, promoUnitMinor: input.promoUnitMinor, idempotencyKey: input.idempotencyKey });
      return { saleId: sale.id, evidenceClass: sale.evidenceClass, units: sale.units, discountMinor: sale.discountMinor, payableMinor: sale.payableMinor, currency: sale.currency, tentashipLiabilityMinor: 0 };
    } catch (e) { throw mapTcsaError(e); }
  }

  /**
   * Reversal of a confirmed sale (correction or cancellation): appends a mirrored reversal row, which returns the units to the allocation. The ticket stays redeemed
   * (a ticket never reopens); a customer who is still owed the offer claims a new ticket. One reversal per sale (unique); business-wide staff only, with a reason.
   */
  async reverseProductSale(businessId: string, actorUserId: string, saleId: string, reason: string) {
    const text = reason.trim();
    if (!text || text.length > 300) throw new AppError('A reason is required.', 422, 'VALIDATION_ERROR');
    return this.db.transaction(async (tx) => {
      const sale = await tx.execute<{ id: string; publication_id: string; ticket_id: string; customer_id: string; branch_id: string; units: number; regular_unit_minor: string; promo_unit_minor: string; discount_minor: string; payable_minor: string; currency: string }>(sql`
        select s.* from tcsa_product_sales s where s.id = ${saleId} and s.business_id = ${businessId} and s.kind = 'sale'`);
      const x = sale.rows[0];
      if (!x) throw new AppError('Not found.', 404, 'NOT_FOUND');
      await tx.execute(sql`select 1 from tcsa_publications where id = ${x.publication_id} and business_id = ${businessId} for update`);
      const done = await tx.execute(sql`select 1 from tcsa_product_sales where reverses_id = ${saleId}`);
      if (done.rows.length > 0) throw new AppError('This sale was already reversed.', 409, 'ALREADY_REVERSED');
      await tx.execute(sql`
        insert into tcsa_product_sales (business_id, publication_id, ticket_id, customer_id, branch_id, actor_user_id, kind, reverses_id, units, regular_unit_minor, promo_unit_minor, discount_minor, payable_minor, currency, reason, idempotency_key)
        values (${businessId}, ${x.publication_id}, ${x.ticket_id}, ${x.customer_id}, ${x.branch_id}, ${actorUserId}, 'reversal', ${saleId}, ${x.units}, ${x.regular_unit_minor}, ${x.promo_unit_minor}, ${x.discount_minor}, ${x.payable_minor}, ${x.currency}, ${text}, ${'reverse:' + saleId})`);
      return { saleId, reversed: true };
    });
  }

  async redeem(businessId: string, ticketId: string, purchaseId: string) {
    const row = await this.db.execute<{ publication_id: string; customer_id: string }>(sql`select publication_id, customer_id from tcsa_tickets where id = ${ticketId} and business_id = ${businessId}`);
    const t = row.rows[0];
    if (!t) throw new AppError('Not found.', 404, 'NOT_FOUND');
    try {
      const r = await this.tickets().redeem(businessId, t.publication_id, ticketId, purchaseId, t.customer_id);
      return { ticketId, state: r.ticket.state, discountMinor: r.discountMinor, payableMinor: r.payableMinor, tentashipLiabilityMinor: r.tentashipLiabilityMinor };
    } catch (e) { throw mapTcsaError(e); }
  }
}
