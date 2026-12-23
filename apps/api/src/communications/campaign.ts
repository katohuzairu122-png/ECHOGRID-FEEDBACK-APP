/**
 * CONT-12: pure campaign rules (no clock, I/O or randomness; callers pass facts and the current time). The delivery decision itself is `evaluateDelivery`
 * (delivery-gate.ts); this module validates campaign input, maps subscription facts onto that gate fail-closed, and decides retries. Nothing here sends.
 */
import { evaluateFeature, type GatedFeature, type PlanEntitlements, type SubscriptionState } from '../entitlements/entitlement-gate';
import type { BusinessFacts, DeliveryChannel } from './delivery-gate';

export const CAMPAIGN_CHANNELS = ['email', 'sms', 'whatsapp'] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];
export const MAX_DELIVERY_ATTEMPTS = 3;
export const BATCH_SIZE = 200;

/** Which gated plan feature each channel needs. Only these channels exist for campaigns; anything else is refused. */
export const CHANNEL_FEATURE: Record<CampaignChannel, GatedFeature> = { email: 'marketing_email', sms: 'marketing_sms', whatsapp: 'marketing_whatsapp' };

export type Audience = { kind: 'all_members' } | { kind: 'rfm_segment'; segment: string } | { kind: 'saved_segment'; segmentId: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export interface CampaignInput { name: string; channel: CampaignChannel; subject: string | null; body: string; audience: Audience }
export class CampaignInputError extends Error {}

const SEGMENTS = ['champions', 'loyal', 'growing', 'new', 'needs_attention', 'at_risk', 'inactive', 'lost'];
/** Control characters other than tab, line feed and carriage return are refused. */
const hasControl = (t: string): boolean => [...t].some((ch) => { const c = ch.codePointAt(0)!; return (c < 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) || c === 0x7f; });

export function parseAudience(raw: unknown): Audience {
  if (!raw || typeof raw !== 'object') throw new CampaignInputError('audience is required');
  const a = raw as Record<string, unknown>;
  if (a.kind === 'all_members' && Object.keys(a).length === 1) return { kind: 'all_members' };
  if (a.kind === 'rfm_segment' && typeof a.segment === 'string' && SEGMENTS.includes(a.segment) && Object.keys(a).length === 2) return { kind: 'rfm_segment', segment: a.segment };
  if (a.kind === 'saved_segment' && typeof a.segmentId === 'string' && UUID.test(a.segmentId) && Object.keys(a).length === 2) return { kind: 'saved_segment', segmentId: a.segmentId };
  throw new CampaignInputError('audience must be all_members, an rfm_segment or one of your saved segments (unclassified customers cannot be targeted)');
}

export function validateCampaign(input: { name: unknown; channel: unknown; subject?: unknown; body: unknown; audience: unknown }): CampaignInput {
  const text = (v: unknown, field: string, min: number, max: number): string => {
    if (typeof v !== 'string') throw new CampaignInputError(`${field} must be text`);
    const t = v.trim();
    if (t.length < min || t.length > max || hasControl(t)) throw new CampaignInputError(`${field} must be ${min} to ${max} characters without control characters`);
    return t;
  };
  if (!(CAMPAIGN_CHANNELS as readonly unknown[]).includes(input.channel)) throw new CampaignInputError('channel must be email, sms or whatsapp');
  const channel = input.channel as CampaignChannel;
  const subject = input.subject === undefined || input.subject === null ? null : text(input.subject, 'subject', 1, 120);
  if (channel !== 'email' && subject !== null) throw new CampaignInputError('only email campaigns have a subject');
  return { name: text(input.name, 'name', 1, 80), channel, subject, body: text(input.body, 'body', 1, 1000), audience: parseAudience(input.audience) };
}

/** Maps the stored subscription status onto the entitlement vocabulary. Anything not clearly active is NOT active (a trial is an Owner decision, not assumed). */
export function subscriptionState(status: string | null | undefined): SubscriptionState {
  switch (status) {
    case 'active': return 'active';
    case 'past_due': return 'past_due';
    case 'canceled': return 'cancelled';
    default: return 'none';
  }
}

export interface PolicyFacts { frequencyMax: number; frequencyWindowHours: number; enabledChannels: readonly string[] }

/**
 * Business facts for the gate, fail closed at every step: no policy means no frequency cap (marketing is then refused by the gate); a channel the business has
 * not enabled, a plan without the feature, an unknown plan, an inactive subscription or a missing/exhausted messages_per_month limit all produce a state in which
 * the gate refuses. Plans come from the caller (the approved set); there are no built-in numbers.
 */
export function buildBusinessFacts(
  channel: CampaignChannel,
  policy: PolicyFacts | null,
  subscription: { status: string | null; planId: string | null },
  plans: readonly PlanEntitlements[],
  sentThisMonth: number,
): BusinessFacts {
  const state = subscriptionState(subscription.status);
  const decision = evaluateFeature(CHANNEL_FEATURE[channel], { subscription: state, planId: subscription.planId }, plans, { key: 'messages_per_month', usage: sentThisMonth });
  const featureOnly = evaluateFeature(CHANNEL_FEATURE[channel], { subscription: state, planId: subscription.planId }, plans);
  const enabled = !!policy && policy.enabledChannels.includes(channel);
  const plan = subscription.planId ? plans.find((p) => p.planId === subscription.planId) : undefined;
  const cap = plan?.limits.messages_per_month;
  const remaining = cap === undefined ? 0 : Math.max(0, cap - sentThisMonth);
  return {
    subscriptionActive: state === 'active' || state === 'grace',
    channelsInPlan: new Set<DeliveryChannel>(featureOnly.allowed && enabled ? [channel] : []),
    remainingVolume: { [channel]: decision.allowed ? remaining : 0 },
    frequencyCap: policy ? { max: policy.frequencyMax, windowHours: policy.frequencyWindowHours } : undefined,
  };
}

/** Recipient deduplication: each customer once, first occurrence wins, order preserved. */
export function dedupeRecipients(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) if (!seen.has(id)) { seen.add(id); out.push(id); }
  return out;
}

/** After a provider failure: stay queued for a retry until the attempt limit, then fail. `attempts` counts attempts already made including this one. */
export function afterFailure(attempts: number): 'queued' | 'failed' {
  return attempts >= MAX_DELIVERY_ATTEMPTS ? 'failed' : 'queued';
}

/** First instant of the calendar month (UTC) containing `now`, for the monthly volume count. */
export function monthStartUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
