/**
 * MSG-D01: may this business contact this customer in-app? Pure and deterministic; callers supply the current facts.
 * Fail-closed: a missing or non-active fact blocks. Every failed check is reported, in a fixed order, so the audit
 * trail and the API error can say exactly why. Nothing here sends or stores anything.
 *
 * Facts used (all already stored, no new schema): the loyalty account, the business-customer membership, the
 * customer's `join_loyalty` consent for THIS business (withdrawal or expiry blocks contact) and the customer's own
 * account status. Per-channel marketing suppression applies to campaigns (communications/delivery-gate.ts); an
 * in-app one-to-one thread is a service conversation, not marketing, so it is not gated on marketing consent.
 */
export type ContactBlockReason =
  | 'not_enrolled'
  | 'account_suspended'
  | 'membership_not_active'
  | 'no_consent'
  | 'consent_withdrawn'
  | 'customer_not_active';

export interface ContactFacts {
  enrolled: boolean;
  loyaltyStatus: 'active' | 'suspended' | null;
  membershipStatus: string | null;
  /** Latest state of the customer's join_loyalty consent for this business. */
  consent: 'granted' | 'withdrawn' | 'none';
  customerStatus: string | null;
}

export interface ContactDecision {
  allowed: boolean;
  reasons: ContactBlockReason[];
}

export function evaluateStaffContact(facts: ContactFacts): ContactDecision {
  const reasons: ContactBlockReason[] = [];
  if (!facts.enrolled) reasons.push('not_enrolled');
  else if (facts.loyaltyStatus !== 'active') reasons.push('account_suspended');
  if (facts.enrolled && facts.membershipStatus !== 'active') reasons.push('membership_not_active');
  if (facts.consent === 'withdrawn') reasons.push('consent_withdrawn');
  else if (facts.consent === 'none') reasons.push('no_consent');
  if (facts.customerStatus !== 'active') reasons.push('customer_not_active');
  return { allowed: reasons.length === 0, reasons };
}

/** Abuse control, not a commercial limit: at most this many NEW conversations per staff member per rolling hour. */
export const MAX_NEW_CONVERSATIONS_PER_STAFF_PER_HOUR = 30;
export const NEW_CONVERSATION_WINDOW_MS = 3_600_000;
