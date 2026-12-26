/**
 * CONT-12: campaign runtime over the pure rules. Nothing here contacts a customer: delivery goes through a MessageProvider and only the synthetic one ships.
 * - Every send is decided at DELIVERY time from current facts (membership, consent, suppression, frequency, subscription/plan, monthly volume), never from the
 *   facts at scheduling time. Blocked deliveries are recorded with their reasons; nothing is dropped silently.
 * - One delivery row per (campaign, customer) (unique), so a customer is never queued twice for one campaign and a repeated dispatch never resends.
 * - Consent reuses `consent_grants` (purpose 'marketing', scope = channel); withdrawal revokes the grant and is honoured on the very next delivery.
 */
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { businessCustomerMemberships } from '../db/schema/business-customer-memberships';
import { businessSubscriptions } from '../db/schema/business-subscriptions';
import { subscriptionPlans } from '../db/schema/subscription-plans';
import { consentGrants } from '../db/schema/consent-grants';
import { NotificationCategoryPolicy } from '../notifications/notification-category-policy';
import { communicationCampaigns, communicationDeliveries, communicationPolicies, communicationSuppressions } from '../db/schema/communications';
import { BusinessSegmentService } from './segment.service';
import { RfmConfigService } from '../customer-intelligence/rfm-config.service';
import { AppError } from '../lib/errors';
import type { PlanEntitlements } from '../entitlements/entitlement-gate';
import { BATCH_SIZE, afterFailure, buildBusinessFacts, dedupeRecipients, monthStartUtc, validateCampaign, CampaignInputError, CAMPAIGN_CHANNELS, type Audience, type CampaignChannel, type PolicyFacts } from './campaign';
import { estimateRecipients, evaluateDelivery, type DeliveryChannel, type RecipientEstimate, type RecipientFacts } from './delivery-gate';
import { previewMessage, type MessagePreview } from './campaign-preview';
import type { MessageProvider } from './message-provider';

export type CampaignRow = typeof communicationCampaigns.$inferSelect;
export type DeliveryRow = typeof communicationDeliveries.$inferSelect;
const HOUR_MS = 3_600_000;

/** Upper bound on customers whose facts are read for one estimate (keeps the request bounded). */
export const ESTIMATE_LIMIT = 1000;
export interface DispatchSummary { campaignId: string; considered: number; sent: number; blocked: number; failed: number; retrying: number; completed: boolean }

export class CommunicationService {
  constructor(private readonly db: Db, private readonly plans: readonly PlanEntitlements[]) {}

  // ---- policy ---------------------------------------------------------------------------------------------------------------------------------------
  async getPolicy(businessId: string) {
    const [row] = await this.db.select().from(communicationPolicies).where(eq(communicationPolicies.businessId, businessId)).limit(1);
    return row ?? null;
  }

  async setPolicy(businessId: string, actor: string, input: { frequencyMax: number; frequencyWindowHours: number; enabledChannels: string[] }) {
    if (!Number.isInteger(input.frequencyMax) || input.frequencyMax < 1 || input.frequencyMax > 50) throw new AppError('frequencyMax must be a whole number from 1 to 50.', 422, 'POLICY_INVALID');
    if (!Number.isInteger(input.frequencyWindowHours) || input.frequencyWindowHours < 1 || input.frequencyWindowHours > 720) throw new AppError('frequencyWindowHours must be a whole number from 1 to 720.', 422, 'POLICY_INVALID');
    const channels = [...new Set(input.enabledChannels)];
    if (channels.some((c) => !(CAMPAIGN_CHANNELS as readonly string[]).includes(c))) throw new AppError('Unsupported channel.', 422, 'POLICY_INVALID');
    const values = { frequencyMax: input.frequencyMax, frequencyWindowHours: input.frequencyWindowHours, enabledChannels: channels, updatedBy: actor, updatedAt: new Date() };
    const [row] = await this.db.insert(communicationPolicies).values({ businessId, ...values }).onConflictDoUpdate({ target: communicationPolicies.businessId, set: values }).returning();
    return row!;
  }

  // ---- campaigns ------------------------------------------------------------------------------------------------------------------------------------
  async createCampaign(businessId: string, actor: string, raw: unknown): Promise<CampaignRow> {
    let input;
    try { input = validateCampaign(raw as Parameters<typeof validateCampaign>[0]); } catch (e) {
      if (e instanceof CampaignInputError) throw new AppError(e.message, 422, 'CAMPAIGN_INVALID');
      throw e;
    }
    if (input.audience.kind === 'saved_segment') await new BusinessSegmentService(this.db).assertUsable(businessId, input.audience.segmentId);
    const [row] = await this.db.insert(communicationCampaigns).values({ businessId, name: input.name, channel: input.channel, subject: input.subject, body: input.body, audience: input.audience as unknown as Record<string, unknown>, createdBy: actor }).returning();
    return row!;
  }

  async listCampaigns(businessId: string): Promise<CampaignRow[]> {
    return this.db.select().from(communicationCampaigns).where(eq(communicationCampaigns.businessId, businessId)).orderBy(desc(communicationCampaigns.createdAt)).limit(100);
  }

  async getCampaign(businessId: string, id: string): Promise<CampaignRow> {
    const [row] = await this.db.select().from(communicationCampaigns).where(and(eq(communicationCampaigns.id, id), eq(communicationCampaigns.businessId, businessId))).limit(1);
    if (!row) throw new AppError('Campaign not found.', 404, 'NOT_FOUND');
    return row;
  }

  async schedule(businessId: string, id: string, at: Date): Promise<CampaignRow> {
    const [row] = await this.db.update(communicationCampaigns).set({ status: 'scheduled', scheduledFor: at }).where(and(eq(communicationCampaigns.id, id), eq(communicationCampaigns.businessId, businessId), eq(communicationCampaigns.status, 'draft'))).returning();
    if (!row) { await this.getCampaign(businessId, id); throw new AppError('Only a draft campaign can be scheduled.', 409, 'CAMPAIGN_NOT_DRAFT'); }
    return row;
  }

  /** Cancels a draft, scheduled or sending campaign; its still-queued deliveries are cancelled and nothing further is sent. */
  async cancel(businessId: string, id: string, now: Date): Promise<CampaignRow> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx.update(communicationCampaigns).set({ status: 'cancelled', finishedAt: now }).where(and(eq(communicationCampaigns.id, id), eq(communicationCampaigns.businessId, businessId), inArray(communicationCampaigns.status, ['draft', 'scheduled', 'sending']))).returning();
      if (!row) { await this.getCampaign(businessId, id); throw new AppError('This campaign is already finished.', 409, 'CAMPAIGN_FINISHED'); }
      await tx.update(communicationDeliveries).set({ status: 'cancelled', finishedAt: now }).where(and(eq(communicationDeliveries.campaignId, id), eq(communicationDeliveries.status, 'queued')));
      return row;
    });
  }

  async deliveries(businessId: string, campaignId: string) {
    await this.getCampaign(businessId, campaignId);
    const rows = await this.db.select({ status: communicationDeliveries.status, n: sql<number>`count(*)::int` }).from(communicationDeliveries).where(and(eq(communicationDeliveries.campaignId, campaignId), eq(communicationDeliveries.businessId, businessId))).groupBy(communicationDeliveries.status);
    const reasons = await this.db.select({ reasons: communicationDeliveries.blockReasons }).from(communicationDeliveries).where(and(eq(communicationDeliveries.campaignId, campaignId), eq(communicationDeliveries.businessId, businessId), eq(communicationDeliveries.status, 'blocked')));
    const blockedBy: Record<string, number> = {};
    for (const r of reasons) for (const reason of r.reasons ?? []) blockedBy[reason] = (blockedBy[reason] ?? 0) + 1;
    return { byStatus: Object.fromEntries(rows.map((r) => [r.status, r.n])), blockedBy };
  }

  // ---- consent and suppression ----------------------------------------------------------------------------------------------------------------------
  /** The customer's own marketing consent for ONE business and ONE channel. Requires an active membership of that business. */
  async grantConsent(customerId: string, businessId: string, channel: CampaignChannel): Promise<void> {
    const [m] = await this.db.select({ id: businessCustomerMemberships.id }).from(businessCustomerMemberships).where(and(eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.customerId, customerId), eq(businessCustomerMemberships.status, 'active'))).limit(1);
    if (!m) throw new AppError('You are not a member of this business.', 403, 'NOT_A_MEMBER');
    const [active] = await this.db.select({ id: consentGrants.id }).from(consentGrants).where(this.activeConsent(customerId, businessId, channel)).limit(1);
    if (active) return;
    await this.db.insert(consentGrants).values({ customerId, businessId, purpose: 'marketing', scope: channel, status: 'active' });
  }

  /** Withdraws consent for one channel. Takes effect on the next delivery decision. */
  async withdrawConsent(customerId: string, businessId: string, channel: CampaignChannel): Promise<void> {
    await this.db.update(consentGrants).set({ status: 'revoked', revokedAt: new Date() }).where(and(eq(consentGrants.customerId, customerId), eq(consentGrants.businessId, businessId), eq(consentGrants.purpose, 'marketing'), eq(consentGrants.scope, channel), eq(consentGrants.status, 'active')));
  }

  async suppress(businessId: string, customerId: string, channel: CampaignChannel, reason: 'opt_out' | 'bounce' | 'complaint' | 'manual'): Promise<void> {
    await this.db.insert(communicationSuppressions).values({ businessId, customerId, channel, reason }).onConflictDoNothing();
  }

  private activeConsent(customerId: string, businessId: string, channel: string) {
    return and(eq(consentGrants.customerId, customerId), eq(consentGrants.businessId, businessId), eq(consentGrants.purpose, 'marketing'), eq(consentGrants.scope, channel), eq(consentGrants.status, 'active'), sql`(${consentGrants.expiresAt} IS NULL OR ${consentGrants.expiresAt} > now())`);
  }

  // ---- audience and dispatch ------------------------------------------------------------------------------------------------------------------------
  private async audienceIds(businessId: string, audience: Audience, now: Date): Promise<string[]> {
    if (audience.kind === 'all_members') {
      const rows = await this.db.select({ id: businessCustomerMemberships.customerId }).from(businessCustomerMemberships).where(and(eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.status, 'active')));
      return dedupeRecipients(rows.map((r) => r.id));
    }
    if (audience.kind === 'saved_segment') return dedupeRecipients(await new BusinessSegmentService(this.db).memberIds(businessId, audience.segmentId, now));
    const { customers } = await new RfmConfigService(this.db).evaluateActive(businessId, now);
    return dedupeRecipients(customers.filter((c) => c.result.segment === audience.segment).map((c) => c.customerId));
  }

  private async recipientFacts(businessId: string, customerId: string, channel: CampaignChannel, window: number | null, now: Date): Promise<RecipientFacts> {
    const [m] = await this.db.select({ status: businessCustomerMemberships.status }).from(businessCustomerMemberships).where(and(eq(businessCustomerMemberships.businessId, businessId), eq(businessCustomerMemberships.customerId, customerId))).limit(1);
    const [active] = await this.db.select({ id: consentGrants.id }).from(consentGrants).where(this.activeConsent(customerId, businessId, channel)).limit(1);
    const [revoked] = active ? [] : await this.db.select({ id: consentGrants.id }).from(consentGrants).where(and(eq(consentGrants.customerId, customerId), eq(consentGrants.businessId, businessId), eq(consentGrants.purpose, 'marketing'), eq(consentGrants.scope, channel), eq(consentGrants.status, 'revoked'))).limit(1);
    const suppressed = await this.db.select({ channel: communicationSuppressions.channel }).from(communicationSuppressions).where(and(eq(communicationSuppressions.businessId, businessId), eq(communicationSuppressions.customerId, customerId)));
    const since = new Date(now.getTime() - (window ?? 0) * HOUR_MS);
    const sent = window === null ? [] : await this.db.select({ at: communicationDeliveries.finishedAt }).from(communicationDeliveries).where(and(eq(communicationDeliveries.businessId, businessId), eq(communicationDeliveries.customerId, customerId), eq(communicationDeliveries.status, 'sent'), gte(communicationDeliveries.finishedAt, since)));
    return {
      membershipStatus: (m?.status ?? 'left') as RecipientFacts['membershipStatus'],
      consent: active ? { [channel]: 'granted' } : revoked ? { [channel]: 'withdrawn' } : {},
      suppressedChannels: new Set(suppressed.map((s) => s.channel as DeliveryChannel)),
      recentMarketingSentAt: sent.flatMap((s) => (s.at ? [s.at] : [])),
      // GCLAP-01E: business campaigns are the customer's `business_campaigns` category; off unless the customer switched it on.
      categoryAllowed: await new NotificationCategoryPolicy(this.db).allows(customerId, 'business_campaigns'),
    };
  }

  private async businessFacts(businessId: string, channel: CampaignChannel, policy: PolicyFacts | null, now: Date) {
    const [sub] = await this.db.select({ status: businessSubscriptions.status, planKey: subscriptionPlans.key }).from(businessSubscriptions).innerJoin(subscriptionPlans, eq(subscriptionPlans.id, businessSubscriptions.planId)).where(eq(businessSubscriptions.businessId, businessId)).limit(1);
    const [{ n } = { n: 0 }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(communicationDeliveries).where(and(eq(communicationDeliveries.businessId, businessId), eq(communicationDeliveries.status, 'sent'), gte(communicationDeliveries.finishedAt, monthStartUtc(now))));
    // The approved entitlement list is keyed by the stable plan KEY (subscription_plans.key), never by price or display name.
    return buildBusinessFacts(channel, policy, { status: sub?.status ?? null, planId: sub?.planKey ?? null }, this.plans, n);
  }

  /**
   * CCP-FINAL-03: audience size and deliverability for a DRAFT, using the same gate delivery uses. Reads only; sends nothing. Recipient facts are read for at most
   * ESTIMATE_LIMIT customers; a larger audience is reported with `sampled: true` and the eligible count is extrapolated by the caller as "at least" (never promised).
   * `deliveryAuthorized` is false while the plan has no approved communications entitlement, in which case every recipient is blocked and the UI shows why.
   */
  async estimate(businessId: string, input: { channel: CampaignChannel; audience: Audience }, now: Date): Promise<{ audienceSize: number; considered: number; sampled: boolean; estimate: RecipientEstimate; deliveryAuthorized: boolean }> {
    const ids = await this.audienceIds(businessId, input.audience, now);
    const slice = ids.slice(0, ESTIMATE_LIMIT);
    const policyRow = await this.getPolicy(businessId);
    const policy: PolicyFacts | null = policyRow ? { frequencyMax: policyRow.frequencyMax, frequencyWindowHours: policyRow.frequencyWindowHours, enabledChannels: policyRow.enabledChannels } : null;
    const business = await this.businessFacts(businessId, input.channel, policy, now);
    const recipients: RecipientFacts[] = [];
    for (const id of slice) recipients.push(await this.recipientFacts(businessId, id, input.channel, policy?.frequencyWindowHours ?? null, now));
    return { audienceSize: ids.length, considered: slice.length, sampled: ids.length > slice.length, estimate: estimateRecipients({ channel: input.channel, kind: 'marketing' }, recipients, business, now), deliveryAuthorized: business.channelsInPlan.has(input.channel) && business.subscriptionActive };
  }

  /** Validates a draft exactly as creation does and returns its synthetic preview. Stores nothing. */
  previewDraft(raw: unknown): MessagePreview {
    let input;
    try { input = validateCampaign(raw as Parameters<typeof validateCampaign>[0]); } catch (e) {
      if (e instanceof CampaignInputError) throw new AppError(e.message, 422, 'CAMPAIGN_INVALID');
      throw e;
    }
    return previewMessage(input.channel, input.subject, input.body);
  }

  /** Runs one batch of a due or in-progress campaign. Safe to call repeatedly: it resumes, never resends, and never exceeds BATCH_SIZE per call. */
  async dispatch(businessId: string, campaignId: string, now: Date, provider: MessageProvider): Promise<DispatchSummary> {
    let campaign = await this.getCampaign(businessId, campaignId);
    if (campaign.status === 'scheduled') {
      if (campaign.scheduledFor && campaign.scheduledFor.getTime() > now.getTime()) throw new AppError('This campaign is not due yet.', 409, 'CAMPAIGN_NOT_DUE');
      const [started] = await this.db.update(communicationCampaigns).set({ status: 'sending', startedAt: now }).where(and(eq(communicationCampaigns.id, campaignId), eq(communicationCampaigns.status, 'scheduled'))).returning();
      campaign = started ?? (await this.getCampaign(businessId, campaignId));
      const ids = await this.audienceIds(businessId, campaign.audience as unknown as Audience, now);
      for (let i = 0; i < ids.length; i += 500) {
        await this.db.insert(communicationDeliveries).values(ids.slice(i, i + 500).map((customerId) => ({ campaignId, businessId, customerId, channel: campaign.channel }))).onConflictDoNothing();
      }
    }
    if (campaign.status !== 'sending') throw new AppError('This campaign is not sending.', 409, 'CAMPAIGN_NOT_SENDING');

    const channel = campaign.channel as CampaignChannel;
    const policyRow = await this.getPolicy(businessId);
    const policy: PolicyFacts | null = policyRow ? { frequencyMax: policyRow.frequencyMax, frequencyWindowHours: policyRow.frequencyWindowHours, enabledChannels: policyRow.enabledChannels } : null;
    const batch = await this.db.select().from(communicationDeliveries).where(and(eq(communicationDeliveries.campaignId, campaignId), eq(communicationDeliveries.status, 'queued'))).limit(BATCH_SIZE);
    const summary: DispatchSummary = { campaignId, considered: batch.length, sent: 0, blocked: 0, failed: 0, retrying: 0, completed: false };

    for (const d of batch) {
      // Facts are re-read for EVERY delivery, including the business facts, so volume and frequency reflect what this very batch already sent.
      const business = await this.businessFacts(businessId, channel, policy, now);
      const recipient = await this.recipientFacts(businessId, d.customerId, channel, policy?.frequencyWindowHours ?? null, now);
      const decision = evaluateDelivery({ channel, kind: 'marketing' }, recipient, business, now);
      if (!decision.allowed) {
        await this.db.update(communicationDeliveries).set({ status: 'blocked', blockReasons: decision.reasons, finishedAt: now, lastAttemptAt: now }).where(eq(communicationDeliveries.id, d.id));
        summary.blocked += 1;
        continue;
      }
      const attempts = d.attempts + 1;
      const result = await provider.send({ channel, customerId: d.customerId, subject: campaign.subject, body: campaign.body, idempotencyKey: d.id });
      if (result.ok) {
        await this.db.update(communicationDeliveries).set({ status: 'sent', attempts, providerRef: result.providerRef ?? null, finishedAt: now, lastAttemptAt: now }).where(eq(communicationDeliveries.id, d.id));
        summary.sent += 1;
      } else if (afterFailure(attempts) === 'failed') {
        await this.db.update(communicationDeliveries).set({ status: 'failed', attempts, finishedAt: now, lastAttemptAt: now }).where(eq(communicationDeliveries.id, d.id));
        summary.failed += 1;
      } else {
        await this.db.update(communicationDeliveries).set({ attempts, lastAttemptAt: now }).where(eq(communicationDeliveries.id, d.id));
        summary.retrying += 1;
      }
    }

    const [{ remaining } = { remaining: 0 }] = await this.db.select({ remaining: sql<number>`count(*)::int` }).from(communicationDeliveries).where(and(eq(communicationDeliveries.campaignId, campaignId), eq(communicationDeliveries.status, 'queued')));
    if (remaining === 0) {
      await this.db.update(communicationCampaigns).set({ status: 'completed', finishedAt: now }).where(and(eq(communicationCampaigns.id, campaignId), eq(communicationCampaigns.status, 'sending')));
      summary.completed = true;
    }
    return summary;
  }
}

