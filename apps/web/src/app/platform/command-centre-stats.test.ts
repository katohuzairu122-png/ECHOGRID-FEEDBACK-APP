import { vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { describe, expect, it } from 'vitest';
import { parseSummary, tilesFor } from './command-centre-stats';

const base = { generatedAt: '2026-01-01T00:00:00Z', businesses: { total: 5, active: 4, suspended: 1, archived: 0 } };

describe('command centre summary', () => {
  it('accepts a billing-shaped summary and tiles only what is present', () => {
    const s = parseSummary({ ...base, subscriptions: { active: 2, trialing: 1, attention: 0 } });
    expect(s).not.toBeNull();
    expect(tilesFor(s!).map((t) => t.key)).toEqual(['businesses', 'activeBusinesses', 'subscriptions', 'billingAttention']);
  });
  it('adds attention tiles for admin', () => {
    const s = parseSummary({ ...base, customers: { total: 3, restricted: 1 }, attention: { openAccountReports: 1, businessVerificationsToReview: 2, networkPostsAwaitingReview: 0, openContentReports: 4 } });
    expect(tilesFor(s!).map((t) => t.key)).toContain('contentReports');
  });
  it('rejects malformed data instead of inventing numbers', () => {
    expect(parseSummary(null)).toBeNull();
    expect(parseSummary({ ...base, businesses: { total: -1, active: 0, suspended: 0, archived: 0 } })).toBeNull();
    expect(parseSummary({ ...base, customers: { total: 'x', restricted: 0 } })).toBeNull();
  });
});
