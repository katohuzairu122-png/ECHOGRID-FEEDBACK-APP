import { sql } from 'drizzle-orm';
import { currencyExponent } from '@echo-grid-feedback/shared-types';
import type { Db, Database } from '../../db/client';
import { tcsaEvidenceConsumptions, tcsaPublications, tcsaTicketRedemptions, tcsaTickets, tcsaUsageEvents } from '../../db/schema';
import { APPROVED_PLAN_ENTITLEMENTS } from '../../communications/approved-plans';
import { subscriptionState } from '../../communications/campaign';
import { effectiveSubscriptionStatus } from '../../entitlements/entitlement-enforcement';
import { APPROVED_COMMERCIAL_GRANTS } from '../../entitlements/tcsa-grants';
import type { CommercialCapability, CommercialGrant } from '../../entitlements/tcsa-commercial';
import { consumeUsage, type UsageRecord, type UsageStore, type UsageTransaction } from '../../billing/tcsa-usage';
import type { Evidence, Terms, Ticket } from './policy';
import type { Publication, PublicationStore, PublicationTransaction } from './publication';
import type { ProductSale, TicketStore, TicketTransaction } from './ticket-service';

/**
 * TCSA concrete adapters over the existing Drizzle/Postgres transaction layer. Every method runs inside ONE database transaction.
 * Lock order is fixed: subscription row (usage), then publication row, then ticket row, then purchase row.
 */
const rowsOf = <T>(r: { rows?: T[] }): T[] => r.rows ?? [];
/** Key-order independent text of a JSON value (jsonb does not preserve key order), so a replay compares equal to what it stored. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
const isUnique = (e: unknown): boolean => /duplicate key value|unique constraint/i.test(String((e as { cause?: { message?: string }; message?: string })?.cause?.message ?? (e as Error)?.message ?? ''));

/** The billing period key: the stored subscription period start, else the UTC calendar month (trials carry no period). */
export function usagePeriod(periodStart: Date | null, now: Date): string {
  if (periodStart instanceof Date && !Number.isNaN(periodStart.getTime())) return `p:${periodStart.toISOString().slice(0, 10)}`;
  return `m:${now.toISOString().slice(0, 7)}`;
}

function usageTx(tx: Db, now: () => Date, grants: readonly CommercialGrant[]): UsageTransaction {
  return {
    async lockAccount(merchantId) {
      const r = await tx.execute<{ status: string | null; plan_key: string | null; trial_ends_at: Date | null; period_start: Date | null }>(sql`
        select s.status, p.key as plan_key, s.trial_ends_at, s.current_period_start as period_start
        from business_subscriptions s join subscription_plans p on p.id = s.plan_id
        where s.business_id = ${merchantId} for update of s`);
      const row = rowsOf(r)[0];
      const at = now();
      const status = row ? effectiveSubscriptionStatus(row.status, row.trial_ends_at ? new Date(row.trial_ends_at) : null, at) : null;
      return {
        context: { subscription: subscriptionState(status), planId: row?.plan_key ?? null },
        period: usagePeriod(row?.period_start ? new Date(row.period_start) : null, at),
        plans: APPROVED_PLAN_ENTITLEMENTS,
        grants,
      };
    },
    async findEvent(merchantId, key) {
      const r = await tx.execute<{ business_id: string; capability: CommercialCapability; units: number; idempotency_key: string; period: string }>(sql`
        select business_id, capability, units, idempotency_key, period from tcsa_usage_events where business_id = ${merchantId} and idempotency_key = ${key}`);
      const row = rowsOf(r)[0];
      return row ? { merchantId: row.business_id, capability: row.capability, units: row.units, key: row.idempotency_key, period: row.period } : null;
    },
    async count(merchantId, period, capability) {
      const r = await tx.execute<{ n: string }>(sql`select coalesce(sum(units), 0)::text as n from tcsa_usage_events where business_id = ${merchantId} and period = ${period} and capability = ${capability}`);
      return Number(rowsOf(r)[0]?.n ?? 0);
    },
    async insert(e: UsageRecord) {
      await tx.insert(tcsaUsageEvents).values({ businessId: e.merchantId, capability: e.capability, units: e.units, idempotencyKey: e.key, period: e.period });
    },
  };
}

export class TcsaUsageStore implements UsageStore {
  constructor(private readonly db: Database, private readonly now: () => Date = () => new Date(), private readonly grants: readonly CommercialGrant[] = APPROVED_COMMERCIAL_GRANTS) {}
  transaction<T>(fn: (tx: UsageTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction((tx) => fn(usageTx(tx, this.now, this.grants)));
  }
}

/**
 * Audience authorization (TCSA-09): business-member and own-segment audiences go live. Community and network start at `pending_screening` when the extended-audience
 * control is on (automated screening, then review) and stay `pending_review` with no release path while it is off. Public is refused before it gets here.
 */
export type InitialStatus = 'active' | 'pending_review' | 'pending_screening';
export const initialPublicationStatus = (audience: Publication['audience'], extended = false): InitialStatus =>
  audience === 'business' || audience === 'segment' ? 'active' : (audience === 'community' || audience === 'network') && extended ? 'pending_screening' : 'pending_review';

export class TcsaPublicationStore implements PublicationStore {
  constructor(private readonly db: Database, private readonly now: () => Date = () => new Date(), private readonly grants: readonly CommercialGrant[] = APPROVED_COMMERCIAL_GRANTS, private readonly extended = false) {}
  transaction<T>(fn: (tx: PublicationTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      const usage = usageTx(tx, this.now, this.grants);
      let status: InitialStatus = 'pending_review';
      const extended = this.extended;
      let actor = '';
      const adapter: PublicationTransaction = {
        async authorize(actorId, merchantId) {
          actor = actorId;
          const r = await tx.execute(sql`select 1 from user_business_roles where user_id = ${actorId} and business_id = ${merchantId} and deleted_at is null limit 1`);
          return rowsOf(r).length > 0;
        },
        async consumeApprovedQuota(merchantId, capability, key) {
          try { await consumeUsage(usage, { merchantId, capability, key: `pub:${key}`, units: 1 }); return true; }
          catch (e) {
            const m = (e as Error).message;
            if (m === 'idempotency_conflict' || m === 'account_unavailable' || m === 'invalid_usage') throw e;
            return false; // any entitlement denial (grant, limit, inactive subscription)
          }
        },
        async ownsSurvey(merchantId, surveyId) {
          const r = await tx.execute(sql`select 1 from surveys where id = ${surveyId} and business_id = ${merchantId} and owner_type = 'business'`);
          return rowsOf(r).length > 0;
        },
        async ownsSegment(merchantId, segmentId) {
          const r = await tx.execute(sql`select 1 from business_segments where id = ${segmentId} and business_id = ${merchantId} and status = 'active'`);
          return rowsOf(r).length > 0;
        },
        async insertImmutable(p) {
          status = initialPublicationStatus(p.audience, extended);
          const values = {
            id: p.id, businessId: p.merchantId, audience: p.audience, segmentId: p.segmentId ?? null, surveyId: p.surveyId ?? null,
            template: p.campaign?.template ?? null, campaignVersion: p.campaign?.version ?? null,
            terms: (p.campaign?.terms as unknown as Record<string, unknown>) ?? null, status, createdBy: actor,
          };
          const inserted = await tx.insert(tcsaPublications).values(values).onConflictDoNothing().returning({ id: tcsaPublications.id });
          if (inserted.length === 0) {
            // Replay of the same publication id: only an identical request is accepted; anything else is a conflict, never an overwrite.
            const r = await tx.execute<{ business_id: string; audience: string; survey_id: string | null; segment_id: string | null; template: string | null; terms: unknown }>(sql`
              select business_id, audience, survey_id, segment_id, template, terms from tcsa_publications where id = ${p.id}`);
            const e = rowsOf(r)[0];
            const same = e && e.business_id === p.merchantId && e.audience === p.audience && (e.survey_id ?? null) === (p.surveyId ?? null) && (e.segment_id ?? null) === (p.segmentId ?? null)
              && (e.template ?? null) === (p.campaign?.template ?? null) && canonicalJson(e.terms ?? null) === canonicalJson(p.campaign?.terms ?? null);
            if (!same) throw new Error('idempotency_conflict');
          }
        },
        async enqueueInPlatform() { /* Visibility is the persisted `status`; the read models filter on it. No external send happens here. */ },
      };
      return fn(adapter);
    });
  }
}

/** Exact decimal text (e.g. "12.500") to integer minor units; refuses more fractional digits than the currency has rather than rounding money. */
export function decimalToMinor(text: string, exponent: number): number {
  const m = /^(\d{1,12})(?:\.(\d{1,6}))?$/.exec(text);
  if (!m) throw new Error('amount_invalid');
  const frac = m[2] ?? '';
  const extra = frac.slice(exponent);
  if (/[1-9]/.test(extra)) throw new Error('amount_invalid');
  return Number(m[1]) * 10 ** exponent + Number(frac.slice(0, exponent).padEnd(exponent, '0') || '0');
}

const toTerms = (raw: unknown): Terms => raw as Terms;

type SaleRow = { id: string; business_id: string; publication_id: string; ticket_id: string; customer_id: string; branch_id: string; actor_user_id: string; units: number; regular_unit_minor: string | number; promo_unit_minor: string | number; discount_minor: string | number; payable_minor: string | number; currency: string; idempotency_key: string };
export function saleFrom(r: SaleRow): ProductSale {
  return { id: r.id, merchantId: r.business_id, campaignId: r.publication_id, ticketId: r.ticket_id, customerId: r.customer_id, branchId: r.branch_id, actorUserId: r.actor_user_id, units: Number(r.units), regularUnitMinor: Number(r.regular_unit_minor), promoUnitMinor: Number(r.promo_unit_minor), discountMinor: Number(r.discount_minor), payableMinor: Number(r.payable_minor), currency: r.currency, idempotencyKey: r.idempotency_key, evidenceClass: 'MERCHANT_ATTESTED' };
}

/**
 * THE capacity rule of a TCSA offer, in one place. A unit is consumed when a ticket is ISSUED, in ANY state: a ticket that is later expired, revoked or redeemed still
 * counts, because the offer's `quantity` is a cap on issued tickets (`TicketService.claim` refuses at `countIssued >= quantity`). Availability checks (Drops origin port)
 * and the atomic claim both call this, so what a customer is told and what the claim enforces cannot diverge.
 */
export async function countIssuedTickets(db: Pick<Database, 'execute'>, campaignId: string): Promise<number> {
  const r = await db.execute<{ n: number }>(sql`select count(*)::int as n from tcsa_tickets where publication_id = ${campaignId}`);
  return Number(rowsOf(r)[0]?.n ?? 0);
}

export class TcsaTicketStore implements TicketStore {
  constructor(private readonly db: Database) {}
  transaction<T>(work: (tx: TicketTransaction) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => {
      let merchantOfCampaign: string | null = null;
      const adapter: TicketTransaction = {
        async lockTerms(merchantId, campaignId) {
          const r = await tx.execute<{ terms: unknown; business_id: string }>(sql`
            select terms, business_id from tcsa_publications where id = ${campaignId} and business_id = ${merchantId} and status = 'active' and terms is not null for update`);
          const row = rowsOf(r)[0];
          if (!row) return null;
          merchantOfCampaign = row.business_id;
          const terms = toTerms(row.terms);
          return terms.id === campaignId && terms.merchantId === merchantId ? terms : null;
        },
        async lockTicket(campaignId, ticketId) {
          const r = await tx.execute<{ id: string; publication_id: string; customer_id: string; claimed_at: Date; state: Ticket['state'] }>(sql`
            select id, publication_id, customer_id, claimed_at, state from tcsa_tickets where id = ${ticketId} and publication_id = ${campaignId} for update`);
          const row = rowsOf(r)[0];
          return row ? { id: row.id, campaignId: row.publication_id, customerId: row.customer_id, claimedAt: new Date(row.claimed_at).getTime(), state: row.state } : null;
        },
        async countIssued(campaignId) {
          return countIssuedTickets(tx, campaignId);
        },
        async countHeld(campaignId, customerId) {
          const r = await tx.execute<{ n: number }>(sql`select count(*)::int as n from tcsa_tickets where publication_id = ${campaignId} and customer_id = ${customerId} and state in ('claimed','active')`);
          return Number(rowsOf(r)[0]?.n ?? 0);
        },
        async insertTicket(t) {
          if (!merchantOfCampaign) throw new Error('claim_denied');
          await tx.insert(tcsaTickets).values({ id: t.id, publicationId: t.campaignId, businessId: merchantOfCampaign, customerId: t.customerId, state: 'claimed', claimedAt: new Date(t.claimedAt) });
        },
        async saveTicket(t) {
          const at = new Date();
          await tx.execute(sql`update tcsa_tickets set state = ${t.state},
            activated_at = case when ${t.state} in ('active','redeemed') then coalesce(activated_at, ${at}) else activated_at end,
            redeemed_at = case when ${t.state} = 'redeemed' then ${at} else redeemed_at end where id = ${t.id}`);
        },
        async reservedEvidence(ticket) {
          const terms = toTerms(rowsOf(await tx.execute<{ terms: unknown }>(sql`select terms from tcsa_publications where id = ${ticket.campaignId}`))[0]?.terms);
          const merchantId = terms.merchantId;
          const out: Evidence[] = [];
          const claimed = new Date(ticket.claimedAt);
          // Referral: a customer referral by this customer whose CURRENT state is verified (which the database allows only under an approved rule version).
          const refs = await tx.execute<{ id: string; referred: string; verified_at: Date }>(sql`
            select r.id, r.referred_customer_id as referred, v.created_at as verified_at
            from customer_referrals r
            join lateral (select event_type, created_at from customer_referral_events e where e.referral_id = r.id order by seq desc limit 1) v on v.event_type = 'verified'
            where r.referral_type = 'customer_referral' and r.referring_customer_id = ${ticket.customerId} and r.attributed_at >= ${claimed}
              and not exists (select 1 from tcsa_evidence_consumptions c where c.publication_id = ${ticket.campaignId} and c.evidence_kind = 'referral' and c.evidence_id = r.id)`);
          for (const r of rowsOf(refs)) out.push({ id: r.id, kind: 'referral', customerId: ticket.customerId, campaignId: ticket.campaignId, verified: true, occurredAt: new Date(r.verified_at).getTime(), newNetworkIdentity: true, referredId: r.referred });
          // Purchase: cashier-recorded confirmed purchases at this merchant after the claim (amounts in the business currency, minor units).
          const cur = rowsOf(await tx.execute<{ default_currency: string }>(sql`select default_currency from businesses where id = ${merchantId}`))[0]?.default_currency ?? terms.currency;
          const factor = 10 ** currencyExponent(cur);
          const buys = await tx.execute<{ id: string; minor: string; occurred_at: Date }>(sql`
            select p.id, round(p.qualifying_amount * ${factor})::bigint::text as minor, p.occurred_at
            from loyalty_purchase_events p
            where p.business_id = ${merchantId} and p.customer_id = ${ticket.customerId} and p.payment_status = 'confirmed' and p.occurred_at >= ${claimed}
              and not exists (select 1 from tcsa_evidence_consumptions c where c.publication_id = ${ticket.campaignId} and c.evidence_kind = 'purchase' and c.evidence_id = p.id)`);
          for (const b of rowsOf(buys)) out.push({ id: b.id, kind: 'purchase', customerId: ticket.customerId, merchantId, campaignId: ticket.campaignId, verified: true, occurredAt: new Date(b.occurred_at).getTime(), amountMinor: Number(b.minor), currency: cur });
          // Survey: a completed participation in a survey of this merchant that a rule names.
          const surveyIds = terms.rules.filter((r) => r.kind === 'survey' && r.surveyId).map((r) => r.surveyId as string);
          if (surveyIds.length > 0) {
            const parts = await tx.execute<{ id: string; survey_id: string; completed_at: Date }>(sql`
              select sp.id, sp.survey_id, sp.completed_at from survey_participations sp
              join surveys s on s.id = sp.survey_id and s.business_id = ${merchantId}
              where sp.participant_customer_id = ${ticket.customerId} and sp.status = 'completed' and sp.invalidated_at is null and sp.completed_at >= ${claimed}
                and sp.survey_id in (${sql.join(surveyIds.map((id) => sql`${id}::uuid`), sql`, `)})
                and not exists (select 1 from tcsa_evidence_consumptions c where c.publication_id = ${ticket.campaignId} and c.evidence_kind = 'survey' and c.evidence_id = sp.id)`);
            for (const p of rowsOf(parts)) out.push({ id: p.id, kind: 'survey', customerId: ticket.customerId, merchantId, campaignId: ticket.campaignId, verified: true, occurredAt: new Date(p.completed_at).getTime(), surveyId: p.survey_id });
          }
          return out; // community participation has no evidence source yet: a community rule can never be satisfied (fails closed)
        },
        async consumeEvidence(ticket, evidence) {
          for (const e of evidence) {
            const kind = e.kind;
            const rows = await tx.insert(tcsaEvidenceConsumptions).values({ publicationId: ticket.campaignId, ticketId: ticket.id, evidenceKind: kind, evidenceId: e.id }).onConflictDoNothing().returning({ id: tcsaEvidenceConsumptions.id });
            if (rows.length === 0) throw new Error('activation_denied');
          }
        },
        async unitsAllocated(campaignId, customerId) {
          const r = await tx.execute<{ total: number; customer: number }>(sql`
            select coalesce(sum(case when kind = 'sale' then units else -units end), 0)::int as total,
                   coalesce(sum(case when customer_id = ${customerId} then (case when kind = 'sale' then units else -units end) else 0 end), 0)::int as customer
            from tcsa_product_sales where publication_id = ${campaignId}`);
          return { total: Number(rowsOf(r)[0]?.total ?? 0), customer: Number(rowsOf(r)[0]?.customer ?? 0) };
        },
        async findSale(merchantId, key) {
          const r = await tx.execute<SaleRow>(sql`select * from tcsa_product_sales where business_id = ${merchantId} and idempotency_key = ${key} and kind = 'sale'`);
          const row = rowsOf(r)[0];
          return row ? saleFrom(row) : null;
        },
        async recordSale(s) {
          const r = await tx.execute<SaleRow>(sql`
            insert into tcsa_product_sales (business_id, publication_id, ticket_id, customer_id, branch_id, actor_user_id, kind, units, regular_unit_minor, promo_unit_minor, discount_minor, payable_minor, currency, idempotency_key)
            values (${s.merchantId}, ${s.campaignId}, ${s.ticketId}, ${s.customerId}, ${s.branchId}, ${s.actorUserId}, 'sale', ${s.units}, ${s.regularUnitMinor}, ${s.promoUnitMinor}, ${s.discountMinor}, ${s.payableMinor}, ${s.currency}, ${s.idempotencyKey})
            returning *`);
          return saleFrom(rowsOf(r)[0] as SaleRow);
        },
        async lockPurchase(merchantId, purchaseId) {
          const r = await tx.execute<{ branch_id: string | null; customer_id: string; payment_status: string; amount: string; currency: string }>(sql`
            select p.branch_id, p.customer_id, p.payment_status, p.qualifying_amount::text as amount, b.default_currency as currency
            from loyalty_purchase_events p join businesses b on b.id = p.business_id
            where p.id = ${purchaseId} and p.business_id = ${merchantId} for update of p`);
          const row = rowsOf(r)[0];
          if (!row) return null;
          return { merchantId, branchId: row.branch_id ?? '', customerId: row.customer_id, currency: row.currency, amountMinor: decimalToMinor(row.amount, currencyExponent(row.currency)), reversed: row.payment_status !== 'confirmed' };
        },
        async recordRedemption(rec) {
          try {
            await tx.insert(tcsaTicketRedemptions).values({ ticketId: rec.ticketId, businessId: rec.merchantId, purchaseId: rec.purchaseId, discountMinor: rec.discountMinor });
          } catch (e) {
            if (isUnique(e)) throw new Error('redemption_denied');
            throw e;
          }
        },
      };
      return work(adapter);
    });
  }
}
