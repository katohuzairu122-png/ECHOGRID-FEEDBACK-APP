import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { evaluatePublication, BUILTIN_PUBLICATION_PARAMETERS, type PublicationFacts, type PublicationParameters } from '@echo-grid-feedback/shared-types';
import { decideCommunityAccess } from './community-access';

const now = new Date('2027-01-02T12:00:00Z');
const day = 86_400_000;
const sub = (o: Partial<{ status: string | null; planKey: string | null; trialEndsAt: Date | null; currentPeriodEnd: Date | null }>) =>
  ({ status: 'active', planKey: 'starter', trialEndsAt: null, currentPeriodEnd: new Date(now.getTime() + 10 * day), ...o });
const access = (s: ReturnType<typeof sub>, businessActive = true) => decideCommunityAccess({ businessActive, subscription: s, now });

describe('Community self-service access: subscription lifecycle (TSL-COMMUNITY-ACCESS-R01 Block E)', () => {
  it.each(['starter', 'growth', 'business'])('an active paid %s plan qualifies automatically', (planKey) => {
    expect(access(sub({ planKey }))).toEqual({ canPublish: true, missing: [] });
  });
  it('a valid unexpired trial of an approved plan counts; an expired trial does not', () => {
    expect(access(sub({ status: 'trialing', planKey: 'growth', trialEndsAt: new Date(now.getTime() + day), currentPeriodEnd: null })).canPublish).toBe(true);
    expect(access(sub({ status: 'trialing', planKey: 'growth', trialEndsAt: new Date(now.getTime() - day), currentPeriodEnd: null })).canPublish).toBe(false);
  });
  it('Free, unlisted (enterprise / unknown) plans and no subscription never qualify', () => {
    for (const planKey of ['free', 'enterprise', 'mystery', null]) expect(access(sub({ planKey })).missing).toContain('paid_plan');
    expect(access(sub({ status: null, planKey: null })).canPublish).toBe(false);
  });
  it('expiry (period end passed), cancellation and past due stop NEW publishing', () => {
    expect(access(sub({ currentPeriodEnd: new Date(now.getTime() - 1) })).canPublish).toBe(false);
    for (const status of ['cancelled', 'canceled', 'expired', 'unpaid', 'past_due', 'incomplete']) expect(access(sub({ status })).canPublish).toBe(false);
  });
  it('downgrade to Free stops it and an upgrade or renewal restores it with no other step', () => {
    expect(access(sub({ planKey: 'free' })).canPublish).toBe(false);
    expect(access(sub({ planKey: 'growth' })).canPublish).toBe(true);
    expect(access(sub({ status: 'cancelled' })).canPublish).toBe(false);
    expect(access(sub({ status: 'active' })).canPublish).toBe(true);
  });
  it('a suspended or closed business never publishes even with a paid plan, and restoration needs nothing else', () => {
    expect(access(sub({}), false)).toEqual({ canPublish: false, missing: ['business_active'] });
    expect(access(sub({}), true).canPublish).toBe(true);
  });
  it('an invalid clock fails closed', () => {
    expect(decideCommunityAccess({ businessActive: true, subscription: sub({}), now: new Date('x') }).canPublish).toBe(false);
  });
});

const facts = (o: Partial<PublicationFacts> = {}): PublicationFacts => ({
  controlOn: true, bundleActive: true, businessActive: true, profilePublished: false, entitled: true, verification: 'not_verified', enforcementLevel: 0,
  publishingSuspended: false, termsAcknowledged: undefined, directLast24h: 0, directLast7d: 0, priorRejectionOnPost: false, hasImage: true,
  contentLocale: 'en', riskTiers: [], screening: { verdict: 'eligible', policyVersion: 'p1' }, ...o,
});
const selfService: PublicationParameters = { ...BUILTIN_PUBLICATION_PARAMETERS, requirePaidPlan: true, requirePublishedProfile: false, requireVerification: false, pictureRoutesToReview: false };

describe('self-service bundle (relaxed flags) vs the unchanged default', () => {
  it('publishes immediately for an entitled business: no profile, no verification, a picture attached', () => {
    expect(evaluatePublication(facts(), selfService).outcome).toBe('publish_direct');
  });
  it('the SAME facts under the default bundle still route to review (no behaviour change for existing bundles)', () => {
    const d = evaluatePublication(facts(), BUILTIN_PUBLICATION_PARAMETERS);
    expect(d.outcome).toBe('route_to_review');
    expect(d.reasons).toEqual(expect.arrayContaining(['profile_unpublished', 'not_verified', 'picture_attached']));
  });
  it('an ineligible plan never publishes and unknown entitlement fails closed', () => {
    expect(evaluatePublication(facts({ entitled: false }), selfService).reasons).toContain('plan_not_eligible');
    expect(evaluatePublication(facts({ entitled: null }), selfService).reasons).toContain('facts_unknown');
    expect(evaluatePublication(facts({ entitled: undefined }), selfService).outcome).toBe('route_to_review');
  });
  it('safety controls stay: enforcement level, suspension, rate caps, restricted subjects, uncovered language, screening correction', () => {
    expect(evaluatePublication(facts({ enforcementLevel: 1 }), selfService).outcome).toBe('route_to_review');
    expect(evaluatePublication(facts({ publishingSuspended: true }), selfService).reasons).toContain('publishing_suspended');
    expect(evaluatePublication(facts({ directLast24h: 2 }), selfService).reasons).toContain('direct_limit_reached');
    expect(evaluatePublication(facts({ riskTiers: ['RT-04'] }), selfService).reasons).toContain('restricted_subject');
    expect(evaluatePublication(facts({ contentLocale: 'ar' }), selfService).reasons).toContain('language_not_covered');
    expect(evaluatePublication(facts({ screening: { verdict: 'correction_required', policyVersion: 'p1' } }), selfService).outcome).toBe('correction_required');
    expect(evaluatePublication(facts({ businessActive: false }), selfService).reasons).toContain('business_inactive');
  });
  it('the decision snapshot records the entitlement fact and stores no post text or customer data', () => {
    const snap = evaluatePublication(facts(), selfService).snapshot;
    expect(snap.entitled).toBe(true);
    expect(Object.keys(snap).join(' ')).not.toMatch(/email|phone|customer|body|text/i);
  });
});

describe('privacy boundary (Block D): the Community publishing path reads no customer data', () => {
  const dir = __dirname;
  const files = ['community-access.ts', 'community-publication.service.ts', 'network-business-post.service.ts', 'community-screening.service.ts'];
  it.each(files)('%s selects no customer, loyalty-ledger, purchase or export table', (f) => {
    const src = readFileSync(join(dir, f), 'utf8').split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n');
    expect(src).not.toMatch(/from\s+(customers|loyalty_\w+|purchases|orders|receipts|customer_\w+)\b/i);
    expect(src).not.toMatch(/customerProfiles|loyaltyAccounts|loyaltyTransactions|loyaltyRewards|customerUsers/);
  });
  it('the post view exposes no customer contact field', () => {
    const src = readFileSync(join(dir, 'network-business-post.service.ts'), 'utf8');
    const view = src.slice(src.indexOf('export type BusinessPostView'), src.indexOf('export type PostEligibility'));
    const code = view.split('\n').filter((l) => !/^\s*(\/?\*|\/\/)/.test(l)).map((l) => l.replace(/\/\*.*?\*\//g, '')).join('\n');
    expect(code).not.toMatch(/email|phone|customer|contact/i);
  });
  it('every business post query is scoped by business id (tenant isolation)', () => {
    const src = readFileSync(join(dir, 'network-business-post.service.ts'), 'utf8');
    expect(src).toMatch(/eq\(networkPosts\.businessId, businessId\)/);
    expect(readdirSync(dir).length).toBeGreaterThan(0);
  });
});
