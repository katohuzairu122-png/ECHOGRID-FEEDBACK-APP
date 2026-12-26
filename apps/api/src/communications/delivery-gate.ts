/**
 * CCP-09: business-to-customer message delivery gate.
 *
 * Decides, at DELIVERY time and not only when a message is scheduled, whether one message may be sent to one customer on one channel. Consent can be
 * withdrawn, a subscription can lapse and a membership can end between scheduling and sending, so every send re-evaluates the current facts.
 * Pure and deterministic: callers supply the facts and the current time. A message is allowed only when every check passes; all failed checks are
 * reported, in a fixed order, so the delivery history can say exactly why a message was not sent. Nothing here sends anything.
 */

export const DELIVERY_CHANNELS = ['in_app', 'push', 'email', 'sms', 'whatsapp'] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];
export type MessageKind = 'marketing' | 'transactional';
export type MembershipStatus = 'pending' | 'active' | 'suspended' | 'left' | 'business_exited' | 'closed';

export type BlockReason =
  | 'membership_not_active'
  | 'no_consent'
  | 'consent_withdrawn'
  | 'category_off'
  | 'suppressed'
  | 'frequency_cap_reached'
  | 'subscription_inactive'
  | 'channel_not_in_plan'
  | 'volume_exhausted'
  | 'invalid_configuration';

export interface RecipientFacts {
  membershipStatus: MembershipStatus;
  /** Latest consent state per channel for THIS business. A channel absent from the map was never consented. */
  consent: Partial<Record<DeliveryChannel, 'granted' | 'withdrawn'>>;
  /** Channels the customer or the platform has suppressed (bounce, complaint, opt-out). */
  suppressedChannels: ReadonlySet<DeliveryChannel>;
  /** Times of marketing messages already sent to this customer by this business, on any channel. */
  recentMarketingSentAt: readonly Date[];
  /** GCLAP-01E: the customer's GLOBAL category switch for this kind of message. A second layer: it can only block, and never substitutes for the business consent above. */
  categoryAllowed: boolean;
}

export interface BusinessFacts {
  subscriptionActive: boolean;
  channelsInPlan: ReadonlySet<DeliveryChannel>;
  /** Remaining sends this period for the channel; undefined means the plan sets no volume limit for it. */
  remainingVolume: Partial<Record<DeliveryChannel, number>>;
  /** Required for marketing: at most `max` marketing messages per `windowHours`. There is no default. */
  frequencyCap?: { max: number; windowHours: number } | undefined;
}

export interface GateDecision { allowed: boolean; reasons: BlockReason[] }

const HOUR_MS = 3_600_000;

export function evaluateDelivery(
  message: { channel: DeliveryChannel; kind: MessageKind },
  recipient: RecipientFacts,
  business: BusinessFacts,
  now: Date,
): GateDecision {
  const reasons: BlockReason[] = [];
  if (!DELIVERY_CHANNELS.includes(message.channel)) return { allowed: false, reasons: ['invalid_configuration'] };

  // Only an active membership gives this business a customer relationship to message, even for service messages.
  if (recipient.membershipStatus !== 'active') reasons.push('membership_not_active');

  if (message.kind === 'marketing') {
    const state = recipient.consent[message.channel];
    if (state === 'withdrawn') reasons.push('consent_withdrawn');
    else if (state !== 'granted') reasons.push('no_consent');
    if (recipient.categoryAllowed !== true) reasons.push('category_off');
  }
  if (recipient.suppressedChannels.has(message.channel)) reasons.push('suppressed');

  if (message.kind === 'marketing') {
    const cap = business.frequencyCap;
    if (!cap || !Number.isInteger(cap.max) || cap.max < 1 || !(cap.windowHours > 0)) {
      reasons.push('invalid_configuration'); // marketing is never sent without an explicit frequency limit
    } else {
      const since = now.getTime() - cap.windowHours * HOUR_MS;
      const sent = recipient.recentMarketingSentAt.filter((t) => t.getTime() > since && t.getTime() <= now.getTime()).length;
      if (sent >= cap.max) reasons.push('frequency_cap_reached');
    }
  }

  if (!business.subscriptionActive) reasons.push('subscription_inactive');
  else if (!business.channelsInPlan.has(message.channel)) reasons.push('channel_not_in_plan');
  else {
    const remaining = business.remainingVolume[message.channel];
    if (remaining !== undefined && remaining < 1) reasons.push('volume_exhausted');
  }
  return { allowed: reasons.length === 0, reasons };
}

export interface RecipientEstimate { eligible: number; blocked: Partial<Record<BlockReason, number>>; total: number }

/**
 * Recipient estimate for a message preview. It runs the same gate per recipient, so the estimate cannot promise more than delivery will honour.
 * Volume is shared: eligible recipients beyond the remaining volume are counted as `volume_exhausted`.
 */
export function estimateRecipients(
  message: { channel: DeliveryChannel; kind: MessageKind },
  recipients: readonly RecipientFacts[],
  business: BusinessFacts,
  now: Date,
): RecipientEstimate {
  const blocked: Partial<Record<BlockReason, number>> = {};
  let eligible = 0;
  const volume = business.remainingVolume[message.channel];
  for (const r of recipients) {
    const decision = evaluateDelivery(message, r, business, now);
    if (!decision.allowed) {
      const first = decision.reasons[0]!;
      blocked[first] = (blocked[first] ?? 0) + 1;
    } else if (volume !== undefined && eligible >= volume) {
      blocked.volume_exhausted = (blocked.volume_exhausted ?? 0) + 1;
    } else {
      eligible += 1;
    }
  }
  return { eligible, blocked, total: recipients.length };
}
