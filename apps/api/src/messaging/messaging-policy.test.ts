import { describe, expect, it } from 'vitest';
import { DEFAULT_MESSAGING_POLICY, evaluateNewConversationLimit, POLICY_BOUNDS } from './messaging-policy';

describe('evaluateNewConversationLimit (MSG-A8)', () => {
  it('keeps the Owner-retained default of 30 new conversations per staff identity per hour, with no business ceiling', () => {
    expect(DEFAULT_MESSAGING_POLICY).toEqual({ newConversationsPerStaffPerHour: 30, newConversationsPerBusinessPerHour: null });
    expect(evaluateNewConversationLimit(DEFAULT_MESSAGING_POLICY, { staffIdentityInWindow: 29, businessInWindow: 999 })).toEqual({ allowed: true });
    expect(evaluateNewConversationLimit(DEFAULT_MESSAGING_POLICY, { staffIdentityInWindow: 30, businessInWindow: 0 })).toEqual({ allowed: false, scope: 'staff' });
  });
  it('honours a platform-configured per-staff limit', () => {
    const policy = { newConversationsPerStaffPerHour: 5, newConversationsPerBusinessPerHour: null };
    expect(evaluateNewConversationLimit(policy, { staffIdentityInWindow: 4, businessInWindow: 0 }).allowed).toBe(true);
    expect(evaluateNewConversationLimit(policy, { staffIdentityInWindow: 5, businessInWindow: 0 }).allowed).toBe(false);
  });
  it('applies the optional business ceiling so several staff identities cannot multiply the limit', () => {
    const policy = { newConversationsPerStaffPerHour: 30, newConversationsPerBusinessPerHour: 40 };
    expect(evaluateNewConversationLimit(policy, { staffIdentityInWindow: 1, businessInWindow: 39 }).allowed).toBe(true);
    expect(evaluateNewConversationLimit(policy, { staffIdentityInWindow: 1, businessInWindow: 40 })).toEqual({ allowed: false, scope: 'business' });
  });
  it('declares the administrable bounds', () => {
    expect(POLICY_BOUNDS.perStaffPerHour).toEqual({ min: 1, max: 200 });
    expect(POLICY_BOUNDS.perBusinessPerHour).toEqual({ min: 1, max: 5000 });
  });
});
