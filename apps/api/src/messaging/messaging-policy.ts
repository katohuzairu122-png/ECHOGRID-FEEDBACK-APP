import { MAX_NEW_CONVERSATIONS_PER_STAFF_PER_HOUR } from './contact-policy';

/**
 * MSG-A8: pure rules for the platform-administered limit on starting NEW customer conversations. Replies in existing conversations are not counted
 * (callers only evaluate this when a conversation would actually be created). The staff identity is the user id, counted across EVERY business, so one
 * person cannot multiply the limit by holding roles in several businesses; the optional business ceiling covers several staff identities in one business.
 */
export const POLICY_BOUNDS = {
  perStaffPerHour: { min: 1, max: 200 },
  perBusinessPerHour: { min: 1, max: 5000 },
} as const;

export interface MessagingPolicy {
  newConversationsPerStaffPerHour: number;
  /** null = no aggregate business ceiling (the Owner has not set one). */
  newConversationsPerBusinessPerHour: number | null;
}

export const DEFAULT_MESSAGING_POLICY: MessagingPolicy = {
  newConversationsPerStaffPerHour: MAX_NEW_CONVERSATIONS_PER_STAFF_PER_HOUR,
  newConversationsPerBusinessPerHour: null,
};

export type LimitDecision = { allowed: true } | { allowed: false; scope: 'staff' | 'business' };

export function evaluateNewConversationLimit(
  policy: MessagingPolicy,
  counts: { staffIdentityInWindow: number; businessInWindow: number },
): LimitDecision {
  if (counts.staffIdentityInWindow >= policy.newConversationsPerStaffPerHour) return { allowed: false, scope: 'staff' };
  const cap = policy.newConversationsPerBusinessPerHour;
  if (cap !== null && counts.businessInWindow >= cap) return { allowed: false, scope: 'business' };
  return { allowed: true };
}
