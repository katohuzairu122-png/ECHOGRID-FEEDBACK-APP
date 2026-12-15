import { vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { describe, expect, it } from 'vitest';
import { accessGroups, commercialGroups, communicationsGroups, governanceGroups, loyaltyGroups, operationsGroups, publishingGroups } from './department-overview';

describe('department overview groups (PCC-07/08/09)', () => {
  it('maps loyalty and B2B figures straight from the API fields, defaulting only an absent field to 0', () => {
    const g = loyaltyGroups({
      controls: { badges: false, shuffle: false, drops: false },
      communityPoints: { accountsActive: 4, accountsSuspended: 1, rulesActive: 2, rulesDraftOrPaused: 3, issuedLast30Days: 120, redeemedLast30Days: 40, adjustmentsLast30Days: 2 },
      b2b: { participationsActive: 5, partnershipsActive: 2, openInquiries: 7, openAbuseReports: 1 },
    });
    expect(g.find((x) => x.key === 'pointFlow')!.rows).toEqual([{ key: 'issued', value: 120 }, { key: 'redeemed', value: 40 }, { key: 'adjustments', value: 2 }]);
    expect(g.find((x) => x.key === 'b2bParticipations')!.rows).toEqual([{ key: 'active', value: 5 }, { key: 'suspended', value: 0 }]);
    expect(g.filter((x) => x.href).every((x) => x.href === '/platform/business-network')).toBe(true);
  });
  it('maps publishing figures and links moderation groups to the existing moderation workspace', () => {
    const g = publishingGroups({ networkPosts: { published: 9, awaitingReview: 2 }, customerPosts: { published: 3, pending: 1, removed: 0 }, customerMedia: { pending: 1, approved: 4 }, reports: { openCommunity: 2, openBusinessPosts: 1 }, delegations: { active: 1, suspended: 0 } });
    expect(g.find((x) => x.key === 'networkPosts')!.rows[1]).toEqual({ key: 'awaiting', value: 2 });
    expect(g.find((x) => x.key === 'reports')!.href).toBe('/platform/network-moderation/reports');
  });
  it('maps commercial figures without deriving any revenue', () => {
    const g = commercialGroups({ plans: { active: 3, inactive: 1 }, subscriptions: { active: 8, trialing: 2, attention: 1, canceled: 4, cancelingAtPeriodEnd: 1 }, byPlan: [] });
    expect(g.map((x) => x.key)).toEqual(['plans', 'subscriptions']);
    expect(g[1]!.rows.map((r) => r.key)).toEqual(['active', 'trialing', 'attention', 'canceled', 'canceling']);
    expect(JSON.stringify(g)).not.toMatch(/revenue|mrr|cents/i);
  });
  it('maps governance, communications and access figures, and omits messaging limits when no policy exists', () => {
    const g = governanceGroups({ cases: { open: 2, escalated: 1, underReview: 0, decidedLast30Days: 5 }, overrides: { requested: 1 }, customerSanctionsLast30Days: { warning: 3, ban: 1 }, legal: { documents: 4 } });
    expect(g.find((x) => x.key === 'sanctions')!.rows.map((r) => r.value)).toEqual([3, 0, 0, 1, 0]);
    const noPolicy = communicationsGroups({ supportCases: { open: 1 }, supportAppeals: {}, messagingPolicy: null });
    expect(noPolicy.map((x) => x.key)).toEqual(['supportCases', 'supportAppeals']);
    const withPolicy = communicationsGroups({ supportCases: {}, supportAppeals: {}, messagingPolicy: { newConversationsPerStaffPerHour: 20, newConversationsPerBusinessPerHour: 50 } });
    expect(withPolicy.at(-1)!.rows).toEqual([{ key: 'perStaff', value: 20 }, { key: 'perBusiness', value: 50 }]);
    const a = accessGroups({ staff: { admin: 2, support: 1, billing: 1, suspended: 0 }, ownerDesignated: true, activity: { auditEventsLast24Hours: 9 } });
    expect(a[0]!.rows.map((r) => r.key)).toEqual(['admins', 'supportStaff', 'billingStaff', 'inactiveStaff']);
    expect(JSON.stringify([g, a])).not.toMatch(/complaint|email|name/i);
  });
  it('maps operations signals and never invents a health or uptime figure', () => {
    const g = operationsGroups({ environment: 'production', release: 'abc123', alertDeliveryConfigured: true, jobs: { mediaFailedLast7Days: 2, mediaStalled: 1, shuffleDeliveriesFailedLast24Hours: 0 }, payments: { providerEventConflicts: 3, providerEventConflictsLast7Days: 1 } });
    expect(g.map((x) => x.key)).toEqual(['jobs', 'payments']);
    expect(g[0]!.rows).toEqual([{ key: 'mediaFailed7', value: 2 }, { key: 'mediaStalled', value: 1 }, { key: 'deliveriesFailed24', value: 0 }]);
    expect(JSON.stringify(g)).not.toMatch(/uptime|health|percent/i);
  });
});
