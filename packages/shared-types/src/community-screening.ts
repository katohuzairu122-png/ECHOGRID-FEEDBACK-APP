/**
 * COMMUNITY-SCREEN-01B: the Community Rules Checker, one pure and deterministic module used by the browser (immediate guidance) and by the API
 * (the only authoritative evaluation). It decides nothing about publication: it reports, per rule, whether a post passes, needs correction, needs
 * human review, or cannot be judged yet. The API recomputes everything from the stored revision and the database; a client-reported result is never trusted.
 *
 * Honest limits (shown to the business): these are automated, rule-based checks. They are guidance, not legal, safety or compliance certification, and a
 * pass does not mean a post complies with law or with the Community Standards. The built-in rule set is PROVISIONAL until the Owner and counsel approve
 * the post content policy (COMMUNITY-SCREEN-01 decision SCR-D3). Nothing in this module changes who may publish.
 */

export const SCREENING_CHECK_IDS = [
  'body_length', 'language_format', 'contact_info', 'link', 'duplicate_spam', 'prohibited_content',
  'posting_limit', 'business_account', 'profile_published', 'terms_acknowledgement',
] as const;
export type ScreeningCheckId = (typeof SCREENING_CHECK_IDS)[number];

/** `checking` = not yet decidable here (a server-only fact is missing, or an async check is running). The server never reports it for a completed evaluation. */
export const SCREENING_STATUSES = ['passed', 'needs_correction', 'checking', 'review_required'] as const;
export type ScreeningStatus = (typeof SCREENING_STATUSES)[number];

export const SCREENING_VERDICTS = ['checking', 'correction_required', 'review_required', 'eligible'] as const;
export type ScreeningVerdict = (typeof SCREENING_VERDICTS)[number];

/** Stable machine reasons. They are codes, never post text; the interface maps each one to a plain-language instruction. */
export const SCREENING_REASON_CODES = [
  'body_empty', 'body_too_long', 'locale_unsupported', 'markup_or_control', 'email_or_phone', 'mention_or_hashtag',
  'link_invalid', 'link_domain', 'link_not_checked', 'duplicate_exact', 'duplicate_similar', 'spam_pattern',
  'rule_match', 'coverage_limited', 'image_not_screened', 'daily_limit', 'business_inactive', 'profile_unpublished',
  'terms_not_acknowledged',
] as const;
export type ScreeningReasonCode = (typeof SCREENING_REASON_CODES)[number];

export interface ScreeningLexiconRule {
  /** Stable id of the rule inside its policy version. */
  id: string;
  /** One of the existing network reason codes (NETWORK_REASON_CODES), so a later human decision uses the same vocabulary. */
  reasonCode: string;
  /** Locales whose wording this rule covers. */
  locales: readonly string[];
  /** Case-insensitive, Unicode regular expression sources. A match sends the post to review; it never rejects on its own. */
  patterns: readonly string[];
}

export interface ScreeningPolicy {
  /** Immutable label of this rule set, recorded with every decision. */
  version: string;
  maxBodyChars: number;
  supportedLocales: readonly string[];
  /** Locales for which the lexicon below is considered to cover prohibited wording. Any other locale needs human review (fail safe). */
  lexiconLocales: readonly string[];
  lexicon: readonly ScreeningLexiconRule[];
  /** Spam heuristics; a hit asks for review, never rejects. */
  spam: { maxUpperRatio: number; minLettersForRatio: number; maxCharRun: number; maxWordRepeat: number; maxPunctuationRun: number };
  /** Word-shingle similarity with the business's recent posts: exact copies need correction, near copies need review. */
  duplicate: { similarReviewAt: number; shingleSize: number };
  /** A picture cannot be screened by these rules, so a post with one needs review (SCR-D5 recommendation). */
  imagesRequireReview: boolean;
  /** Off until Community terms are approved (SCR-D8); when off the check is not applicable and not counted. */
  termsAcknowledgementRequired: boolean;
}

/** PROVISIONAL built-in rule set. Wording lists are deliberately short, conservative and review-only; they are placeholders for the approved policy. */
export const BUILTIN_SCREENING_POLICY: ScreeningPolicy = {
  version: 'builtin-provisional-1',
  maxBodyChars: 2000,
  supportedLocales: ['en', 'fr', 'es', 'ar'],
  lexiconLocales: ['en', 'fr', 'es'],
  lexicon: [
    { id: 'scam-returns', reasonCode: 'fraud_or_scam', locales: ['en'], patterns: ['guaranteed (returns|profits?|income)', 'double your money', 'wire (the )?money', 'gift cards? (only|payment)'] },
    { id: 'scam-returns-fr', reasonCode: 'fraud_or_scam', locales: ['fr'], patterns: ['gains? garantis?', 'doublez? votre argent', 'virement (urgent|immédiat)'] },
    { id: 'scam-returns-es', reasonCode: 'fraud_or_scam', locales: ['es'], patterns: ['ganancias? garantizadas?', 'duplica tu dinero', 'transferencia (urgente|inmediata)'] },
    { id: 'claims-en', reasonCode: 'misleading_claim', locales: ['en'], patterns: ['\\bmiracle\\b', '\\bcures?\\b', '100 ?% (safe|effective|guaranteed)', 'risk[- ]free'] },
    { id: 'claims-fr', reasonCode: 'misleading_claim', locales: ['fr'], patterns: ['\\bmiracle\\b', '\\bguérit\\b', '100 ?% (sûr|efficace|garanti)', 'sans risque'] },
    { id: 'claims-es', reasonCode: 'misleading_claim', locales: ['es'], patterns: ['\\bmilagro\\b', '\\bcura\\b', '100 ?% (seguro|eficaz|garantizado)', 'sin riesgo'] },
    { id: 'illegal-en', reasonCode: 'illegal_goods_services', locales: ['en'], patterns: ['counterfeit', 'fake (id|passport|documents?)', 'illegal drugs?'] },
    { id: 'threats-en', reasonCode: 'threats', locales: ['en'], patterns: ['(i|we) (will|am going to|are going to) (kill|hurt|destroy) you'] },
  ],
  spam: { maxUpperRatio: 0.6, minLettersForRatio: 20, maxCharRun: 8, maxWordRepeat: 6, maxPunctuationRun: 6 },
  duplicate: { similarReviewAt: 0.85, shingleSize: 3 },
  imagesRequireReview: true,
  termsAcknowledgementRequired: false,
};

export interface ScreeningInput {
  /** MEDIA-02F: optional publication title (at most 120 characters). Screened with the body for markup, contact details, spam and prohibited content. */
  title?: string | null | undefined;
  body: string;
  linkUrl?: string | null | undefined;
  contentLocale: string;
  hasImage?: boolean | undefined;
}

/**
 * Facts only the server can know. A field that is `undefined` means "unknown here", which keeps the related check at `checking`. The browser never
 * supplies these as authority; the API builds them from the database for every evaluation.
 */
export interface ScreeningContext {
  businessActive?: boolean | undefined;
  profilePublished?: boolean | undefined;
  /** TSL-COMMUNITY-ACCESS-R01: false when the active self-service bundle does not require a published public profile (the check is then not applicable). Absent = required. */
  profileRequired?: boolean | undefined;
  /** Hostname of the website on the PUBLISHED profile, or null when there is none. */
  allowedLinkHost?: string | null | undefined;
  /** Normalised bodies (or raw bodies) of the business's recent posts, excluding the post being checked. */
  recentBodies?: readonly string[] | undefined;
  /** Posts this business created in the last 24 hours, excluding the post being checked. */
  postsInLast24h?: number | undefined;
  dailyCap?: number | undefined;
  /** null/undefined = unknown. Only consulted when the policy requires it. */
  termsAcknowledged?: boolean | null | undefined;
}

export interface ScreeningCheckResult {
  id: ScreeningCheckId;
  status: ScreeningStatus;
  /** False when the policy does not apply this check; it is then excluded from progress and from the verdict. */
  applicable: boolean;
  reasonCode?: ScreeningReasonCode;
  /** Policy rule id when a lexicon rule matched (never the matched text). */
  ruleId?: string;
}

export interface ScreeningResult {
  policyVersion: string;
  checks: ScreeningCheckResult[];
  verdict: ScreeningVerdict;
  progress: { passed: number; total: number };
}

/** This package compiles without DOM typings; the URL parser is a runtime global in browsers and Workers. Only what the link rules read is declared. */
type ParsedUrl = { protocol: string; username: string; password: string; hostname: string; href: string };
declare const URL: new (input: string) => ParsedUrl;

/** Same expressions as the publication rules in the API (`network/network-post.ts`); a parity test keeps them aligned. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\+?\d[\s().-]?){7,}/;
// MEDIA-02F: hashtags are allowed in business posts (the shared parser renders them); mentions of other accounts stay a correction.
const MENTION_OR_HASHTAG = /(^|\s)@[\p{L}\p{N}_]/u;

const result = (id: ScreeningCheckId, status: ScreeningStatus, extra: Partial<ScreeningCheckResult> = {}): ScreeningCheckResult => ({ id, status, applicable: true, ...extra });

/** Link syntax rules, identical to the API's `normalizeHttpsLink`. Returns the hostname when valid, otherwise a reason. */
function linkSyntax(raw: string): { ok: true; host: string } | { ok: false } {
  let url: ParsedUrl;
  try { url = new URL(raw.trim()); } catch { return { ok: false }; }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.hostname === '') return { ok: false };
  if (url.href.length > 2048 || /[\s<>"]/.test(url.href)) return { ok: false };
  return { ok: true, host: url.hostname.toLowerCase() };
}

/** Same host rule as the API: the profile's website host, `www.` of it, or a subdomain. */
function hostAllowed(host: string, website: string): boolean {
  const site = website.toLowerCase().replace(/^www\./, '');
  return host === site || host === `www.${site}` || host.endsWith(`.${site}`);
}

function wordsOf(text: string): string[] {
  return text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}
function shingles(words: string[], size: number): Set<string> {
  const out = new Set<string>();
  if (words.length < size) { if (words.length) out.add(words.join(' ')); return out; }
  for (let i = 0; i + size <= words.length; i += 1) out.add(words.slice(i, i + size).join(' '));
  return out;
}
export function screeningSimilarity(a: string, b: string, size = 3): number {
  const sa = shingles(wordsOf(a), size); const sb = shingles(wordsOf(b), size);
  if (sa.size === 0 || sb.size === 0) return 0;
  let inter = 0;
  for (const s of sa) if (sb.has(s)) inter += 1;
  return inter / (sa.size + sb.size - inter);
}

function spamHit(body: string, p: ScreeningPolicy['spam']): boolean {
  const letters = [...body].filter((ch) => /\p{L}/u.test(ch));
  if (letters.length >= p.minLettersForRatio) {
    const upper = letters.filter((ch) => ch !== ch.toLowerCase() && ch === ch.toUpperCase()).length;
    if (upper / letters.length > p.maxUpperRatio) return true;
  }
  if (new RegExp(`(.)\\1{${p.maxCharRun},}`, 'u').test(body)) return true;
  if (new RegExp(`[!?.]{${p.maxPunctuationRun},}`).test(body)) return true;
  const counts = new Map<string, number>();
  for (const w of wordsOf(body)) { const n = (counts.get(w) ?? 0) + 1; counts.set(w, n); if (w.length > 2 && n > p.maxWordRepeat) return true; }
  return false;
}

export function evaluateScreening(input: ScreeningInput, context: ScreeningContext = {}, policy: ScreeningPolicy = BUILTIN_SCREENING_POLICY): ScreeningResult {
  const body = input.body.normalize('NFC').trim();
  const title = input.title?.normalize('NFC').trim() ?? '';
  const text = title === '' ? body : `${title}\n${body}`;
  const length = [...body].length;
  const checks: ScreeningCheckResult[] = [];

  checks.push(length < 1 ? result('body_length', 'needs_correction', { reasonCode: 'body_empty' })
    : length > policy.maxBodyChars ? result('body_length', 'needs_correction', { reasonCode: 'body_too_long' })
      : result('body_length', 'passed'));

  checks.push(!policy.supportedLocales.includes(input.contentLocale) ? result('language_format', 'needs_correction', { reasonCode: 'locale_unsupported' })
    : (/[<>]/.test(text) || CONTROL.test(text)) ? result('language_format', 'needs_correction', { reasonCode: 'markup_or_control' })
      : result('language_format', 'passed'));

  checks.push(MENTION_OR_HASHTAG.test(text) ? result('contact_info', 'needs_correction', { reasonCode: 'mention_or_hashtag' })
    : (EMAIL.test(text) || PHONE.test(text)) ? result('contact_info', 'needs_correction', { reasonCode: 'email_or_phone' })
      : result('contact_info', 'passed'));

  // Link: syntax is checked everywhere; the destination rule needs the server's knowledge of the published website.
  const link = input.linkUrl?.trim() ?? '';
  if (link === '') checks.push(result('link', 'passed'));
  else {
    const syntax = linkSyntax(link);
    if (!syntax.ok) checks.push(result('link', 'needs_correction', { reasonCode: 'link_invalid' }));
    else if (context.allowedLinkHost === undefined) checks.push(result('link', 'checking', { reasonCode: 'link_not_checked' }));
    else if (context.allowedLinkHost === null || !hostAllowed(syntax.host, context.allowedLinkHost)) checks.push(result('link', 'needs_correction', { reasonCode: 'link_domain' }));
    else checks.push(result('link', 'passed'));
  }

  // Duplicate and spam. Exact copies of a recent post need a change; near copies and spam patterns go to a person.
  const spam = spamHit(text, policy.spam);
  let dup: 'none' | 'exact' | 'similar' | 'unknown' = 'none';
  if (context.recentBodies === undefined) dup = 'unknown';
  else {
    const normal = wordsOf(body).join(' ');
    for (const other of context.recentBodies) {
      if (wordsOf(other).join(' ') === normal && normal !== '') { dup = 'exact'; break; }
      if (screeningSimilarity(body, other, policy.duplicate.shingleSize) >= policy.duplicate.similarReviewAt) dup = 'similar';
    }
  }
  checks.push(dup === 'exact' ? result('duplicate_spam', 'needs_correction', { reasonCode: 'duplicate_exact' })
    : dup === 'similar' ? result('duplicate_spam', 'review_required', { reasonCode: 'duplicate_similar' })
      : spam ? result('duplicate_spam', 'review_required', { reasonCode: 'spam_pattern' })
        : dup === 'unknown' ? result('duplicate_spam', 'checking')
          : result('duplicate_spam', 'passed'));

  // Prohibited content / Community Standards: lexicon rules plus fail-safe cases. Only ever sends to review, never rejects by itself.
  let prohibited: ScreeningCheckResult | null = null;
  if (policy.lexiconLocales.includes(input.contentLocale)) {
    for (const rule of policy.lexicon) {
      if (!rule.locales.includes(input.contentLocale)) continue;
      if (rule.patterns.some((p) => new RegExp(p, 'iu').test(text))) { prohibited = result('prohibited_content', 'review_required', { reasonCode: 'rule_match', ruleId: rule.id }); break; }
    }
  } else {
    prohibited = result('prohibited_content', 'review_required', { reasonCode: 'coverage_limited' });
  }
  if (!prohibited && policy.imagesRequireReview && input.hasImage) prohibited = result('prohibited_content', 'review_required', { reasonCode: 'image_not_screened' });
  checks.push(prohibited ?? result('prohibited_content', 'passed'));

  checks.push(context.postsInLast24h === undefined || context.dailyCap === undefined ? result('posting_limit', 'checking')
    : context.postsInLast24h >= context.dailyCap ? result('posting_limit', 'needs_correction', { reasonCode: 'daily_limit' })
      : result('posting_limit', 'passed'));

  checks.push(context.businessActive === undefined ? result('business_account', 'checking')
    : context.businessActive ? result('business_account', 'passed') : result('business_account', 'needs_correction', { reasonCode: 'business_inactive' }));

  checks.push(context.profileRequired === false ? { id: 'profile_published', status: 'passed', applicable: false } : context.profilePublished === undefined ? result('profile_published', 'checking')
    : context.profilePublished ? result('profile_published', 'passed') : result('profile_published', 'needs_correction', { reasonCode: 'profile_unpublished' }));

  checks.push(!policy.termsAcknowledgementRequired ? { id: 'terms_acknowledgement', status: 'passed', applicable: false }
    : context.termsAcknowledged === undefined || context.termsAcknowledged === null ? result('terms_acknowledgement', 'checking')
      : context.termsAcknowledged ? result('terms_acknowledgement', 'passed') : result('terms_acknowledgement', 'needs_correction', { reasonCode: 'terms_not_acknowledged' }));

  const applicable = checks.filter((c) => c.applicable);
  const verdict: ScreeningVerdict = applicable.some((c) => c.status === 'checking') ? 'checking'
    : applicable.some((c) => c.status === 'needs_correction') ? 'correction_required'
      : applicable.some((c) => c.status === 'review_required') ? 'review_required' : 'eligible';
  return { policyVersion: policy.version, checks, verdict, progress: { passed: applicable.filter((c) => c.status === 'passed').length, total: applicable.length } };
}

/** Canonical JSON of a result (ids, statuses, codes only; no text) for storing and for the idempotency digest. */
export function screeningResultCanonical(r: ScreeningResult): string {
  return JSON.stringify({ v: r.policyVersion, verdict: r.verdict, checks: r.checks.map((c) => [c.id, c.status, c.applicable, c.reasonCode ?? null, c.ruleId ?? null]) });
}

/** MEDIA-01D reuses the same deterministic helpers for official content; exported so the rules are not duplicated. */
export const screeningSpamHit = spamHit;
export const screeningWordsOf = wordsOf;
