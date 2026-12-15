import { vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { describe, expect, it } from 'vitest';
import { commercialGroups, loyaltyGroups, publishingGroups } from './department-overview';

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
});
