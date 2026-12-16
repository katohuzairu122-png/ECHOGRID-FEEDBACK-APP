/**
 * TSH-D06 / R03: the transparent Tentaship Shuffle ranking model. PURE (no I/O, no clock, no randomness of its own): the caller supplies the candidates, the
 * customer's voluntary signals, the current time and a seed. There is NO payment, sponsorship or entitlement input anywhere in this file, so ranking cannot be
 * bought. Randomness only breaks near-ties for diversity; it never decides a prize, because the redesigned Shuffle has none.
 *
 * The weights and windows below are code constants, deliberately NOT runtime-editable and not configurable through the public API. Changing them is a
 * reviewed code change; `docs/architecture/builds/TENTASHIP/TSH_R02_R04_DISCOVERY_ENGINE.md` documents them and ranking.test.ts pins them.
 */
export const DISCOVERY_MODE_LIST = ['business', 'local', 'interest', 'network', 'b2b'] as const;
export type RankingMode = (typeof DISCOVERY_MODE_LIST)[number];

export const RANKING_WEIGHTS = Object.freeze({
  /** The business category is one of the customer's selected interests. */
  categoryMatch: 40,
  /** Customer chose country and city and the business has a published location in both / in the country only. */
  locationCity: 25,
  locationCountry: 12,
  /** Existing relationship (follow or active membership). Familiarity is a small positive; Network mode excludes related businesses instead. */
  relationship: 5,
  /** The business joined discovery within NEWCOMER_WINDOW_DAYS: a fixed uplift so new businesses get first exposure. */
  newcomer: 10,
  /** Subtracted per exposure to THIS customer inside EXPOSURE_WINDOW_DAYS (capped), and once more if shown within the last day. */
  exposurePerShow: 10,
  exposureCap: 30,
  shownRecently: 20,
  /** Subtracted per already-selected business of the same category during diversity re-ranking. */
  diversityPerSameCategory: 8,
  /** Maximum seeded tie-break jitter (exclusive). Smaller than every real signal. */
  jitterMax: 3,
});
export const EXPOSURE_WINDOW_DAYS = 14;
export const SHOWN_RECENTLY_HOURS = 24;
export const NEWCOMER_WINDOW_DAYS = 30;
export const DEFAULT_PAGE_SIZE = 12;
export const MAX_PAGE_SIZE = 24;
/** Hard retention of exposure rows; the purge job deletes older rows. */
export const EXPOSURE_RETENTION_DAYS = 90;

export type ReasonCode = 'CATEGORY_MATCH' | 'LOCAL_CITY' | 'LOCAL_COUNTRY' | 'RELATIONSHIP' | 'NEWCOMER' | 'RECENTLY_SHOWN' | 'DIVERSITY_ADJUSTED' | 'EXPLORE';

export interface Candidate {
  businessId: string;
  categoryId: string;
  /** Published location country/city values (lower-cased city). Never street addresses. */
  countries: readonly string[];
  cities: readonly string[];
  participatingSince: Date;
  /** Exposure timestamps of THIS customer to this business inside the retention window. */
  exposures: readonly Date[];
  hasRelationship: boolean;
  /** Network mode: relationship through a B2B partner of a business the customer already follows. */
  viaPartner: boolean;
  b2bParticipant: boolean;
}

export interface CustomerSignals {
  interestCategoryIds: ReadonlySet<string>;
  country: string | null;
  city: string | null;
}

export interface Ranked {
  candidate: Candidate;
  score: number;
  reasons: ReasonCode[];
}

const DAY_MS = 86_400_000;

/** FNV-1a 32-bit: a small, stable, dependency-free hash for the seeded tie-break. */
export function seededJitter(seed: string, businessId: string): number {
  let h = 0x811c9dc5;
  const s = `${seed}:${businessId}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return (h % 1000) / 1000 * RANKING_WEIGHTS.jitterMax;
}

export function isModeEligible(mode: RankingMode, c: Candidate, s: CustomerSignals): boolean {
  switch (mode) {
    case 'business': return true;
    case 'local': return s.country !== null && c.countries.includes(s.country);
    // Unrestricted exploration when the customer selected no interests (TSH-D05).
    case 'interest': return s.interestCategoryIds.size === 0 || s.interestCategoryIds.has(c.categoryId);
    case 'network': return c.viaPartner && !c.hasRelationship;
    case 'b2b': return c.b2bParticipant;
  }
}

export function baseScore(mode: RankingMode, c: Candidate, s: CustomerSignals, now: Date): { score: number; reasons: ReasonCode[] } {
  const w = RANKING_WEIGHTS;
  const reasons: ReasonCode[] = [];
  let score = 0;
  if (s.interestCategoryIds.size > 0 && s.interestCategoryIds.has(c.categoryId)) { score += w.categoryMatch; reasons.push('CATEGORY_MATCH'); }
  if (s.country !== null && c.countries.includes(s.country)) {
    if (s.city !== null && c.cities.includes(s.city.toLowerCase())) { score += w.locationCity; reasons.push('LOCAL_CITY'); }
    else { score += w.locationCountry; reasons.push('LOCAL_COUNTRY'); }
  }
  if (c.hasRelationship) { score += w.relationship; reasons.push('RELATIONSHIP'); }
  if (now.getTime() - c.participatingSince.getTime() <= NEWCOMER_WINDOW_DAYS * DAY_MS) { score += w.newcomer; reasons.push('NEWCOMER'); }
  const windowStart = now.getTime() - EXPOSURE_WINDOW_DAYS * DAY_MS;
  const recent = c.exposures.filter((d) => d.getTime() >= windowStart);
  if (recent.length > 0) {
    score -= Math.min(w.exposureCap, recent.length * w.exposurePerShow);
    if (recent.some((d) => now.getTime() - d.getTime() <= SHOWN_RECENTLY_HOURS * 3_600_000)) { score -= w.shownRecently; reasons.push('RECENTLY_SHOWN'); }
  }
  if (reasons.length === 0 || (reasons.length === 1 && reasons[0] === 'RECENTLY_SHOWN')) reasons.push('EXPLORE');
  return { score, reasons };
}

/**
 * Filters by mode, scores, then greedily selects `limit` businesses, subtracting a diversity penalty for each already-selected business of the same
 * category. Deterministic for a given (candidates, signals, now, seed).
 */
export function rankDiscovery(mode: RankingMode, candidates: readonly Candidate[], signals: CustomerSignals, now: Date, seed: string, limit: number = DEFAULT_PAGE_SIZE): Ranked[] {
  const size = Math.max(1, Math.min(MAX_PAGE_SIZE, Math.floor(limit)));
  const pool: Ranked[] = candidates
    .filter((c) => isModeEligible(mode, c, signals))
    .map((candidate) => {
      const { score, reasons } = baseScore(mode, candidate, signals, now);
      return { candidate, score: score + seededJitter(seed, candidate.businessId), reasons };
    });
  const picked: Ranked[] = [];
  const perCategory = new Map<string, number>();
  while (picked.length < size && pool.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i]!;
      const adjusted = p.score - (perCategory.get(p.candidate.categoryId) ?? 0) * RANKING_WEIGHTS.diversityPerSameCategory;
      if (adjusted > bestScore || (adjusted === bestScore && p.candidate.businessId < pool[bestIdx]!.candidate.businessId)) { bestScore = adjusted; bestIdx = i; }
    }
    const [chosen] = pool.splice(bestIdx, 1);
    const n = perCategory.get(chosen!.candidate.categoryId) ?? 0;
    const reasons = n > 0 ? [...chosen!.reasons, 'DIVERSITY_ADJUSTED' as const] : chosen!.reasons;
    picked.push({ candidate: chosen!.candidate, score: Math.round(bestScore * 100) / 100, reasons });
    perCategory.set(chosen!.candidate.categoryId, n + 1);
  }
  return picked;
}
