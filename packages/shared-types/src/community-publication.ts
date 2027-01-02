/**
 * COMMUNITY-SCREEN-01E: the pure direct-publication decision. No I/O, no clock, no randomness: every fact arrives as an argument, so a decision is
 * reproducible from its stored snapshot. `undefined`/`null` always means UNKNOWN and never passes. Every numeric parameter below is a PROPOSED DEFAULT
 * from the 01D policy package and is NOT Owner-approved; nothing publishes unless the independent control is on AND an active bundle exists.
 */
import type { ScreeningResult } from './community-screening';

export const PUBLICATION_OUTCOMES = ['correction_required', 'publish_direct', 'route_to_review'] as const;
export type PublicationOutcome = (typeof PUBLICATION_OUTCOMES)[number];

export const PUBLICATION_ROUTE_REASONS = [
  'not_verified', 'verification_expired', 'enforcement_level_l1', 'publishing_suspended', 'terms_not_acknowledged', 'direct_limit_reached',
  'resubmission_after_rejection', 'restricted_subject', 'picture_attached', 'language_not_covered', 'policy_inactive', 'facts_unknown', 'control_off',
  'business_inactive', 'profile_unpublished', 'screening_review_required', 'plan_not_eligible',
] as const;
export type PublicationRouteReason = (typeof PUBLICATION_ROUTE_REASONS)[number];

export const RISK_TIER_IDS = ['RT-01', 'RT-02', 'RT-03', 'RT-04', 'RT-05', 'RT-06', 'RT-07', 'RT-08', 'RT-09'] as const;
export type RiskTierId = (typeof RISK_TIER_IDS)[number];

/** RT-10, RT-11 and RT-12 are structural (picture, language, resubmission) and are decided from facts, not wording. */
export interface RiskTierRule { id: RiskTierId; patterns: string[] }

/**
 * Extended wording lists (English, French, Spanish). Deliberately broad: a match only ROUTES to a human, it never rejects. Arabic has no reliable
 * list, which is why RT-11 sends every uncovered language to review.
 */
export const BUILTIN_RISK_TIER_RULES: readonly RiskTierRule[] = [
  { id: 'RT-01', patterns: ['\\b(cures?|heals?|treats?|detox|miracle|weight[ -]?loss|clinically proven|anti[- ]?aging|supplements?)\\b', '\\b(gu[eé]rit|traitement m[eé]dical|perte de poids|cura|adelgaz\\w*|tratamiento m[eé]dico)'] },
  { id: 'RT-02', patterns: ['\\b(invest\\w*|crypto\\w*|bitcoin|forex|loans?|credit|mortgage|returns?|trading|dividends?)\\b', '\\b(pr[eê]t|cr[eé]dit|placement|inversi[oó]n|pr[eé]stamo)'] },
  { id: 'RT-03', patterns: ['\\b(legal advice|tax advice|attorney|lawyer|immigration|visa services?|accountant)\\b', '\\b(avocat|conseil juridique|abogado|asesor[ií]a legal)'] },
  { id: 'RT-04', patterns: ['\\b(alcohol|beer|wine|whisk(?:e)?y|vodka|tobacco|cigar\\w*|vap(?:e|ing)|casino|betting|gambl\\w*|lottery)\\b', '\\b(alcool|tabac|paris|apuestas|cerveza|tabaco)'] },
  { id: 'RT-05', patterns: ['\\b(kids?|children|child|minors?|teens?|toddlers?|babies|baby|under ?1[0-8])\\b', '\\b(enfants?|mineurs?|ni[nñ]os?|menores)'] },
  { id: 'RT-06', patterns: ['\\b(\\d{1,3} ?% ?off|discounts?|giveaways?|contest|prize|win (?:a|an|your)|free gift|coupon|promo code|sale|bogo)\\b', '[$€£]\\s?\\d', '\\b(\\d+ ?(?:usd|eur|gbp|ugx|kes))\\b', '\\b(concours|r[eé]duction|soldes|sorteo|descuento|oferta)'] },
  { id: 'RT-07', patterns: ['\\b(award[- ]winning|best in|number ?one|no\\.? ?1|top[- ]rated|certified|endorsed|testimonials?|five[- ]star|5[- ]star)\\b', '\\b(meilleur|primé|certifi[eé]|mejor|premiado)'] },
  { id: 'RT-08', patterns: ['\\b(better than|unlike (?:other|our competitors)|beats?|cheaper than|worse than|than (?:the )?competit\\w+)\\b', '\\b(meilleur que|mejor que|mejor qu[ée] la competencia)'] },
  { id: 'RT-09', patterns: ['\\b(elections?|vote|voting|candidate|campaign|political|politician|party|parliament|referendum)\\b', '\\b([eé]lections?|candidat|voto|elecci[oó]n|partido)'] },
];

export interface PublicationParameters {
  /** Eligibility-rules version recorded on every decision. */
  rulesVersion: string;
  directPer24h: number;
  directPer7d: number;
  /** Seconds a publish_direct decision stays usable by the publication path. */
  decisionValiditySeconds: number;
  riskTierRules: readonly RiskTierRule[];
  /** Locales for which the screening rule set has reliable wording lists. */
  coveredLocales: readonly string[];
  termsAcknowledgementRequired: boolean;
  /**
   * TSL-COMMUNITY-ACCESS-R01 (self-service policy). Every flag is OPTIONAL and an absent flag keeps the original, stricter behaviour, so bundles stored before
   * this block evaluate exactly as they did. A self-service bundle sets `requirePaidPlan: true` and relaxes the others; the independent approval of that
   * bundle is still required before it can be active.
   */
  /** true: the business must hold an eligible paid plan (fact `entitled`). */
  requirePaidPlan?: boolean;
  /** false: a published public profile is not needed to publish. Default true. */
  requirePublishedProfile?: boolean;
  /** false: business verification is not needed to publish. Default true (B2B verification is unrelated either way). */
  requireVerification?: boolean;
  /** false: a post with a picture is published like any other once the picture passes media validation. Default true (pictures wait for review). */
  pictureRoutesToReview?: boolean;
}

export const BUILTIN_PUBLICATION_PARAMETERS: PublicationParameters = {
  rulesVersion: 'elig-0.1.0-proposed',
  directPer24h: 2,
  directPer7d: 7,
  decisionValiditySeconds: 300,
  riskTierRules: BUILTIN_RISK_TIER_RULES,
  coveredLocales: ['en', 'fr', 'es'],
  termsAcknowledgementRequired: false,
};

/** Returns the restricted-subject categories a text touches (empty = low tier on wording). Invalid patterns are skipped, never thrown. */
export function matchRiskTiers(text: string, rules: readonly RiskTierRule[] = BUILTIN_RISK_TIER_RULES): RiskTierId[] {
  const hit: RiskTierId[] = [];
  for (const rule of rules) {
    for (const p of rule.patterns) {
      let re: RegExp;
      try { re = new RegExp(p, 'iu'); } catch { continue; }
      if (re.test(text)) { hit.push(rule.id); break; }
    }
  }
  return hit;
}

/* ---------------------------------- enforcement ledger and levels ---------------------------------- */

export const ENFORCEMENT_SEVERITIES = ['S1', 'S2', 'S3'] as const;
export type EnforcementSeverity = (typeof ENFORCEMENT_SEVERITIES)[number];

export const ENFORCEMENT_EVENT_KINDS = ['pre_publication_rejection', 'post_removal', 'reinstatement', 'voided'] as const;
export type EnforcementEventKind = (typeof ENFORCEMENT_EVENT_KINDS)[number];

/** Reason code -> severity (01D matrix). Unknown codes are treated as S2 (never silently lenient). */
export const REASON_SEVERITY: Readonly<Record<string, EnforcementSeverity>> = {
  threats: 'S1', hate_or_harassment: 'S1', sexual_content: 'S1', illegal_goods_services: 'S1', fraud_or_scam: 'S1',
  impersonation: 'S2', personal_data: 'S2', misleading_claim: 'S2', unsafe_link: 'S2',
  competitor_disparagement: 'S3', spam_or_duplicate: 'S3',
};
export const severityForReason = (code: string): EnforcementSeverity => REASON_SEVERITY[code] ?? 'S2';

const DAY_MS = 86_400_000;
/** points and active days per (kind, severity). S1 is disqualifying on its own. */
export function enforcementWeight(kind: EnforcementEventKind, severity: EnforcementSeverity): { points: number; days: number; disqualifying: boolean } {
  if (kind === 'pre_publication_rejection') return severity === 'S1' ? { points: 3, days: 365, disqualifying: true } : { points: 1, days: 30, disqualifying: false };
  if (kind === 'post_removal') {
    if (severity === 'S1') return { points: 6, days: 365, disqualifying: true };
    if (severity === 'S2') return { points: 2, days: 180, disqualifying: false };
    return { points: 1, days: 90, disqualifying: false };
  }
  return { points: 0, days: 0, disqualifying: false };
}

export interface EnforcementEvent {
  id: string;
  kind: EnforcementEventKind;
  severity: EnforcementSeverity;
  occurredAt: string;
  /** Set on a `voided` event: the id of the event it cancels. Set on a `reinstatement`: null. */
  voidsEventId?: string | null;
}

export interface EnforcementLevel {
  level: 0 | 1 | 2;
  points: number;
  /** Ledger event ids that were counted (recorded in the decision snapshot). */
  counted: string[];
  /** Earliest time the level can fall (null at level 0). Informational. */
  until: string | null;
}

/**
 * Deterministic level from a ledger at a given instant. L0 clean; L1 at >=3 points or any S1 in its window; L2 at S1 plus another event, >=6 points,
 * or two S2 removals in 90 days. A `reinstatement` event clears S1 disqualification that occurred before it. A voided event never counts.
 * Level 3 is account governance and is never computed here.
 */
export function computeEnforcementLevel(events: readonly EnforcementEvent[], now: Date): EnforcementLevel {
  const t = now.getTime();
  const voided = new Set(events.filter((e) => e.kind === 'voided' && e.voidsEventId).map((e) => e.voidsEventId as string));
  const lastReinstate = Math.max(0, ...events.filter((e) => e.kind === 'reinstatement' && !voided.has(e.id)).map((e) => Date.parse(e.occurredAt)));
  let points = 0; let s1 = 0; let s2Recent = 0; const counted: string[] = []; let until = 0;
  for (const e of events) {
    if (e.kind === 'voided' || e.kind === 'reinstatement' || voided.has(e.id)) continue;
    const at = Date.parse(e.occurredAt);
    if (!Number.isFinite(at) || at > t) continue;
    const w = enforcementWeight(e.kind, e.severity);
    if (t >= at + w.days * DAY_MS) continue;
    if (w.disqualifying && at < lastReinstate) continue;
    counted.push(e.id); points += w.points; until = Math.max(until, at + w.days * DAY_MS);
    if (w.disqualifying) s1 += 1;
    if (e.kind === 'post_removal' && e.severity === 'S2' && t < at + 90 * DAY_MS) s2Recent += 1;
  }
  let level: 0 | 1 | 2 = 0;
  if (points >= 3 || s1 > 0) level = 1;
  if ((s1 > 0 && counted.length > 1) || points >= 6 || s2Recent >= 2) level = 2;
  return { level, points, counted: counted.sort(), until: level === 0 ? null : new Date(until).toISOString() };
}

/* ---------------------------------- the decision ---------------------------------- */

export type Tri = boolean | null;

/** Everything the decision reads. The API builds it from the database; nothing here comes from the browser. `null` = unknown. */
export interface PublicationFacts {
  controlOn: boolean;
  bundleActive: boolean;
  businessActive: Tri;
  profilePublished: Tri;
  /** Server-derived paid-plan entitlement. undefined = the active bundle does not require it; null = required but unknown. */
  entitled?: boolean | null | undefined;
  verification: 'verified' | 'expired' | 'not_verified' | null;
  enforcementLevel: 0 | 1 | 2 | null;
  publishingSuspended: Tri;
  /** undefined = not required by the active bundle; null = required but unknown. */
  termsAcknowledged: boolean | null | undefined;
  directLast24h: number | null;
  directLast7d: number | null;
  priorRejectionOnPost: Tri;
  hasImage: boolean;
  contentLocale: string;
  riskTiers: readonly RiskTierId[];
  screening: Pick<ScreeningResult, 'verdict' | 'policyVersion'> | null;
}

export interface PublicationDecision {
  outcome: PublicationOutcome;
  reasons: PublicationRouteReason[];
  /** The boolean/enumerated value of each fact used (EL-01..EL-12); stores no post text. */
  snapshot: Record<string, string | number | boolean | null | string[]>;
}

export function evaluatePublication(facts: PublicationFacts, params: PublicationParameters = BUILTIN_PUBLICATION_PARAMETERS): PublicationDecision {
  const reasons = new Set<PublicationRouteReason>();
  const snapshot: PublicationDecision['snapshot'] = {
    controlOn: facts.controlOn, bundleActive: facts.bundleActive, businessActive: facts.businessActive, profilePublished: facts.profilePublished,
    entitled: facts.entitled === undefined ? 'not_required' : facts.entitled,
    verification: facts.verification, enforcementLevel: facts.enforcementLevel, publishingSuspended: facts.publishingSuspended,
    termsAcknowledged: facts.termsAcknowledged === undefined ? 'not_required' : facts.termsAcknowledged,
    directLast24h: facts.directLast24h, directLast7d: facts.directLast7d, priorRejectionOnPost: facts.priorRejectionOnPost,
    hasImage: facts.hasImage, contentLocale: facts.contentLocale, riskTiers: [...facts.riskTiers],
    screeningVerdict: facts.screening?.verdict ?? null, screeningPolicyVersion: facts.screening?.policyVersion ?? null, rulesVersion: params.rulesVersion,
  };
  // A correction is the customer's to make and never depends on publication facts.
  if (facts.screening?.verdict === 'correction_required') return { outcome: 'correction_required', reasons: [], snapshot };

  if (!facts.controlOn) reasons.add('control_off');
  if (!facts.bundleActive) reasons.add('policy_inactive');
  if (facts.businessActive === null || (params.requirePublishedProfile !== false && facts.profilePublished === null) || facts.enforcementLevel === null || facts.publishingSuspended === null
    || facts.directLast24h === null || facts.directLast7d === null || facts.priorRejectionOnPost === null || facts.termsAcknowledged === null
    || (params.requirePaidPlan === true && (facts.entitled === null || facts.entitled === undefined))
    || (params.requireVerification !== false && facts.verification === null) || facts.screening === null || facts.screening.verdict === 'checking') reasons.add('facts_unknown');
  if (facts.businessActive === false) reasons.add('business_inactive');
  if (params.requirePublishedProfile !== false && facts.profilePublished === false) reasons.add('profile_unpublished');
  if (params.requirePaidPlan === true && facts.entitled === false) reasons.add('plan_not_eligible');
  if (params.requireVerification !== false && facts.verification === 'not_verified') reasons.add('not_verified');
  if (params.requireVerification !== false && facts.verification === 'expired') reasons.add('verification_expired');
  if (facts.enforcementLevel !== null && facts.enforcementLevel >= 1) reasons.add('enforcement_level_l1');
  if (facts.publishingSuspended === true) reasons.add('publishing_suspended');
  if (facts.termsAcknowledged === false) reasons.add('terms_not_acknowledged');
  if (facts.directLast24h !== null && facts.directLast24h >= params.directPer24h) reasons.add('direct_limit_reached');
  if (facts.directLast7d !== null && facts.directLast7d >= params.directPer7d) reasons.add('direct_limit_reached');
  if (facts.priorRejectionOnPost === true) reasons.add('resubmission_after_rejection');
  if (facts.riskTiers.length > 0) reasons.add('restricted_subject');
  if (facts.hasImage && params.pictureRoutesToReview !== false) reasons.add('picture_attached');
  if (!params.coveredLocales.includes(facts.contentLocale)) reasons.add('language_not_covered');
  if (facts.screening?.verdict === 'review_required') reasons.add('screening_review_required');

  if (reasons.size === 0 && facts.screening?.verdict === 'eligible') return { outcome: 'publish_direct', reasons: [], snapshot };
  return { outcome: 'route_to_review', reasons: [...reasons].sort(), snapshot };
}

/** Stable canonical text of a decision (sorted keys) for hashing. */
export function publicationSnapshotCanonical(d: PublicationDecision): string {
  const sorted = Object.keys(d.snapshot).sort().map((k) => [k, d.snapshot[k]]);
  return JSON.stringify({ outcome: d.outcome, reasons: d.reasons, snapshot: sorted });
}
