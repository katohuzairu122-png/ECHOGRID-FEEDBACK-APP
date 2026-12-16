import { describe, expect, it } from 'vitest';
import { RANKING_WEIGHTS, EXPOSURE_WINDOW_DAYS, NEWCOMER_WINDOW_DAYS, baseScore, isModeEligible, rankDiscovery, seededJitter, type Candidate, type CustomerSignals } from './ranking';

const now = new Date('2026-12-16T12:00:00Z');
const day = 86_400_000;
const cand = (id: string, over: Partial<Candidate> = {}): Candidate => ({
  businessId: id, categoryId: 'cat-a', countries: [], cities: [], participatingSince: new Date(now.getTime() - 400 * day), exposures: [],
  hasRelationship: false, viaPartner: false, b2bParticipant: false, ...over,
});
const none: CustomerSignals = { interestCategoryIds: new Set(), country: null, city: null };

describe('TSH-D06 ranking weights are pinned', () => {
  it('matches the documented values', () => {
    expect(RANKING_WEIGHTS).toEqual({ categoryMatch: 40, locationCity: 25, locationCountry: 12, relationship: 5, newcomer: 10, exposurePerShow: 10, exposureCap: 30, shownRecently: 20, diversityPerSameCategory: 8, jitterMax: 3 });
    expect([EXPOSURE_WINDOW_DAYS, NEWCOMER_WINDOW_DAYS]).toEqual([14, 30]);
    expect(Object.isFrozen(RANKING_WEIGHTS)).toBe(true);
  });
  it('jitter is smaller than every real signal and deterministic', () => {
    expect(RANKING_WEIGHTS.jitterMax).toBeLessThan(Math.min(RANKING_WEIGHTS.relationship, RANKING_WEIGHTS.newcomer, RANKING_WEIGHTS.diversityPerSameCategory));
    expect(seededJitter('s', 'b1')).toBe(seededJitter('s', 'b1'));
    for (let i = 0; i < 200; i++) { const j = seededJitter('x', String(i)); expect(j).toBeGreaterThanOrEqual(0); expect(j).toBeLessThan(RANKING_WEIGHTS.jitterMax); }
  });
});

describe('factors', () => {
  it('category match and location add the documented points', () => {
    const s: CustomerSignals = { interestCategoryIds: new Set(['cat-a']), country: 'GB', city: 'London' };
    expect(baseScore('business', cand('1', { countries: ['GB'], cities: ['london'] }), s, now).score).toBe(40 + 25);
    expect(baseScore('business', cand('1', { countries: ['GB'], cities: ['leeds'] }), s, now).score).toBe(40 + 12);
    expect(baseScore('business', cand('1', { categoryId: 'cat-b' }), s, now).score).toBe(0);
  });
  it('newcomer uplift expires, relationship adds a small amount', () => {
    expect(baseScore('business', cand('1', { participatingSince: new Date(now.getTime() - 5 * day) }), none, now).score).toBe(10);
    expect(baseScore('business', cand('1', { participatingSince: new Date(now.getTime() - 31 * day) }), none, now).score).toBe(0);
    expect(baseScore('business', cand('1', { hasRelationship: true }), none, now).score).toBe(5);
  });
  it('exposure lowers the score within the window only, capped', () => {
    const e = (d: number) => new Date(now.getTime() - d * day);
    expect(baseScore('business', cand('1', { exposures: [e(5)] }), none, now).score).toBe(-10);
    expect(baseScore('business', cand('1', { exposures: [e(5), e(6), e(7), e(8)] }), none, now).score).toBe(-30);
    expect(baseScore('business', cand('1', { exposures: [new Date(now.getTime() - 3_600_000)] }), none, now).score).toBe(-10 - 20);
    expect(baseScore('business', cand('1', { exposures: [e(20)] }), none, now).score).toBe(0);
  });
  it('no input can carry payment: the candidate type has no commercial field', () => {
    expect(Object.keys(cand('1')).sort()).toEqual(['b2bParticipant', 'businessId', 'categoryId', 'cities', 'countries', 'exposures', 'hasRelationship', 'participatingSince', 'viaPartner']);
  });
});

describe('modes', () => {
  const s: CustomerSignals = { interestCategoryIds: new Set(['cat-a']), country: 'GB', city: null };
  it('local requires the selected country; interest filters by category but explores freely with none; network excludes related; b2b needs participation', () => {
    expect(isModeEligible('local', cand('1', { countries: ['GB'] }), s)).toBe(true);
    expect(isModeEligible('local', cand('1', { countries: ['FR'] }), s)).toBe(false);
    expect(isModeEligible('local', cand('1', { countries: ['GB'] }), none)).toBe(false);
    expect(isModeEligible('interest', cand('1', { categoryId: 'cat-b' }), s)).toBe(false);
    expect(isModeEligible('interest', cand('1', { categoryId: 'cat-b' }), none)).toBe(true);
    expect(isModeEligible('network', cand('1', { viaPartner: true }), s)).toBe(true);
    expect(isModeEligible('network', cand('1', { viaPartner: true, hasRelationship: true }), s)).toBe(false);
    expect(isModeEligible('b2b', cand('1'), s)).toBe(false);
    expect(isModeEligible('b2b', cand('1', { b2bParticipant: true }), s)).toBe(true);
  });
});

describe('rankDiscovery', () => {
  it('is deterministic for a seed, honours the limit and orders by score', () => {
    const cs = [cand('a'), cand('b', { categoryId: 'cat-b' }), cand('c', { categoryId: 'cat-c' })];
    const s: CustomerSignals = { interestCategoryIds: new Set(['cat-b']), country: null, city: null };
    const r1 = rankDiscovery('business', cs, s, now, 'seed', 2);
    const r2 = rankDiscovery('business', cs, s, now, 'seed', 2);
    expect(r1.map((x) => x.candidate.businessId)).toEqual(r2.map((x) => x.candidate.businessId));
    expect(r1).toHaveLength(2);
    expect(r1[0]!.candidate.businessId).toBe('b');
  });
  it('diversity re-ranking spreads categories', () => {
    const cs = [cand('a1'), cand('a2'), cand('a3'), cand('b1', { categoryId: 'cat-b' })];
    const ids = rankDiscovery('business', cs, none, now, 's', 4).map((x) => x.candidate.businessId);
    expect(ids.indexOf('b1')).toBeLessThan(3);
  });
  it('a recently shown business sinks below an unseen equal; newcomers surface', () => {
    const shown = cand('shown', { exposures: [new Date(now.getTime() - 3_600_000)] });
    const fresh = cand('fresh');
    expect(rankDiscovery('business', [shown, fresh], none, now, 's', 2)[0]!.candidate.businessId).toBe('fresh');
    const newc = cand('new', { participatingSince: new Date(now.getTime() - day) });
    expect(rankDiscovery('business', [fresh, newc], none, now, 's', 2)[0]!.candidate.businessId).toBe('new');
  });
  it('clamps the limit and reports reasons', () => {
    const cs = Array.from({ length: 40 }, (_, i) => cand(`b${i}`, { categoryId: `c${i % 5}` }));
    expect(rankDiscovery('business', cs, none, now, 's', 999)).toHaveLength(24);
    expect(rankDiscovery('business', [cand('x')], none, now, 's', 5)[0]!.reasons).toEqual(['EXPLORE']);
  });
});
