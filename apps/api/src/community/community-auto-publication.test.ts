import { describe, expect, it } from 'vitest';
import {
  evaluateOfficialScreening, evaluateScreening, evaluatePublication,
  type PublicationFacts, type ScreeningContext,
} from '@echo-grid-feedback/shared-types';
import { isCustomerDirectPublicationEnabled } from './community-social-controls';
import { isCommunityDirectPublicationEnabled } from '../network/network-flag';

/**
 * COMMUNITY-AUTO-01: a business or customer may publish a screened text post
 * without an administrator approving each routine submission. These tests
 * guard the independent feature switches and fail-closed screening contracts;
 * they do NOT activate the switches or substitute for live database acceptance.
 */
const businessContext: ScreeningContext = {
  businessActive: true,
  profilePublished: true,
  allowedLinkHost: 'shop.example',
  recentBodies: [],
  postsInLast24h: 0,
  dailyCap: 5,
};

const eligibleBusiness: PublicationFacts = {
  controlOn: true,
  bundleActive: true,
  businessActive: true,
  profilePublished: true,
  verification: 'verified',
  enforcementLevel: 0,
  publishingSuspended: false,
  termsAcknowledged: undefined,
  directLast24h: 0,
  directLast7d: 0,
  priorRejectionOnPost: false,
  hasImage: false,
  contentLocale: 'en',
  riskTiers: [],
  screening: { verdict: 'eligible', policyVersion: 'builtin-provisional-1' },
};

const customer = (body: string, options: { locale?: string; recentBodies?: string[] } = {}) =>
  evaluateOfficialScreening(
    { body, contentLocale: options.locale ?? 'en' },
    { resolvedMentions: [], recentBodies: options.recentBodies ?? [] },
  );

describe('COMMUNITY-AUTO-01 — business and customer no-routine-review contracts', () => {
  it('never enables direct publication by default or through the Feed switch alone', () => {
    expect(isCommunityDirectPublicationEnabled({})).toBe(false);
    expect(isCommunityDirectPublicationEnabled({ COMMUNITY_DIRECT_PUBLICATION_ENABLED: 'false' })).toBe(false);
    expect(isCustomerDirectPublicationEnabled({})).toBe(false);
    expect(isCustomerDirectPublicationEnabled({ NETWORK_FEED_ENABLED: 'true' })).toBe(false);
  });

  it('requires a distinct customer-post control in addition to customer direct publishing and Feed', () => {
    const flags = { COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED: 'true', COMMUNITY_CUSTOMER_POSTS_ENABLED: 'true', NETWORK_FEED_ENABLED: 'true' };
    expect(isCustomerDirectPublicationEnabled(flags)).toBe(true);
    expect(isCustomerDirectPublicationEnabled({ ...flags, COMMUNITY_CUSTOMER_POSTS_ENABLED: 'false' })).toBe(false);
    expect(isCustomerDirectPublicationEnabled({ ...flags, NETWORK_FEED_ENABLED: 'false' })).toBe(false);
    expect(isCustomerDirectPublicationEnabled({ ...flags, COMMUNITY_CUSTOMER_DIRECT_PUBLICATION_ENABLED: 'TRUE' })).toBe(false);
  });

  it('a low-risk business text can qualify for direct publishing without a per-post administrator review', () => {
    const screened = evaluateScreening({ body: 'Our bakery opens at eight tomorrow.', contentLocale: 'en' }, businessContext);
    expect(screened.verdict).toBe('eligible');
    expect(evaluatePublication({ ...eligibleBusiness, screening: { verdict: screened.verdict, policyVersion: screened.policyVersion } }).outcome).toBe('publish_direct');
  });

  it('business direct publication is withheld when authorization or screening facts cannot be established', () => {
    const withUnknown = evaluateScreening({ body: 'Our bakery opens tomorrow.', contentLocale: 'en' });
    expect(withUnknown.verdict).toBe('checking');
    expect(evaluatePublication({ ...eligibleBusiness, screening: { verdict: withUnknown.verdict, policyVersion: withUnknown.policyVersion } }).outcome).toBe('route_to_review');
    expect(evaluatePublication({ ...eligibleBusiness, bundleActive: false }).outcome).toBe('route_to_review');
    expect(evaluatePublication({ ...eligibleBusiness, verification: 'not_verified' }).outcome).toBe('route_to_review');
    expect(evaluatePublication({ ...eligibleBusiness, hasImage: true }).outcome).toBe('route_to_review');
  });

  it('a clean customer text receives PASS; a threat is blocked and an ambiguous claim requires review', () => {
    expect(customer('The coffee was delicious this morning.').outcome).toBe('PASS');
    expect(customer('We will kill you').outcome).toBe('BLOCKED');
    expect(customer('Guaranteed returns for every member').outcome).toBe('REVIEW_REQUIRED');
  });

  it('customer privacy violations must be corrected, and screening without duplicate context is never PASS', () => {
    expect(customer('Call +44 7700 900123').outcome).toBe('CORRECTION_REQUIRED');
    expect(customer('The coffee was delicious this morning.', { recentBodies: ['The coffee was delicious this morning.'] }).outcome).toBe('CORRECTION_REQUIRED');
    expect(evaluateOfficialScreening({ body: 'Hello', contentLocale: 'en' }, { resolvedMentions: [] }).outcome).toBe('SCREENING_UNAVAILABLE');
  });

  it('uncovered language must not silently receive auto-publication', () => {
    expect(customer('مرحبا بكم', { locale: 'ar' }).outcome).toBe('REVIEW_REQUIRED');
    expect(evaluatePublication({ ...eligibleBusiness, contentLocale: 'ar' }).outcome).toBe('route_to_review');
  });
});
