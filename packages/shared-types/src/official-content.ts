import {
  BUILTIN_SCREENING_POLICY, screeningSimilarity, screeningSpamHit, screeningWordsOf, type ScreeningPolicy,
} from './community-screening';

/**
 * MEDIA-01B/C/D: the single definition of official Tentaship publication content, used by the editor preview, the API validators and the Feed renderer.
 *
 * Format: a small, closed Markdown-like subset stored as PLAIN TEXT. It is never HTML: `<` is rejected everywhere, nothing is ever injected as markup, and
 * the renderer builds elements from the typed tree below. Old plain-text posts parse as ordinary paragraphs, so every existing post renders unchanged.
 *   `# ` heading, `## ` sub-heading, `- ` or `* ` bullet, `1. ` numbered, `> ` quotation, blank line = new paragraph, newline = line break,
 *   `**bold**`, `*italic*`, `#hashtag` (any language), `@business-url-name` (a published business), `[label](https://...)` and bare https links.
 * Automated screening here is guidance plus a safe gate; it is not legal or safety certification.
 */
export const OFFICIAL_MAX_BODY_CHARS = 4000;
export const OFFICIAL_MAX_TITLE_CHARS = 120;
export const OFFICIAL_MAX_HASHTAGS = 10;
export const OFFICIAL_MAX_MENTIONS = 5;
export const OFFICIAL_MAX_LINKS = 5;
export const OFFICIAL_HASHTAG_MAX_CHARS = 50;

export type InlineNode =
  | { t: 'text'; v: string }
  | { t: 'br' }
  | { t: 'bold'; c: InlineNode[] }
  | { t: 'italic'; c: InlineNode[] }
  | { t: 'hashtag'; tag: string; norm: string }
  | { t: 'mention'; slug: string }
  | { t: 'link'; href: string; c: InlineNode[] };
export type BlockNode =
  | { t: 'p'; c: InlineNode[] }
  | { t: 'h'; level: 1 | 2; c: InlineNode[] }
  | { t: 'quote'; c: InlineNode[] }
  | { t: 'ul'; items: InlineNode[][] }
  | { t: 'ol'; items: InlineNode[][] };

export interface ParsedOfficialContent {
  blocks: BlockNode[];
  /** Unique, normalised (NFC, lower-case, without `#`). */
  hashtags: string[];
  /** Total hashtag occurrences before de-duplication. */
  hashtagOccurrences: number;
  mentions: string[];
  links: string[];
  /** Hrefs that failed validation (kept as plain text in the tree). */
  invalidLinks: string[];
}

// Matching control characters is the point of this rule.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE = /(?:\+?\d[\s().-]?){7,}/;
type ParsedUrl = { protocol: string; username: string; password: string; hostname: string; href: string };
declare const URL: new (input: string) => ParsedUrl;

export function normalizeHashtag(raw: string): string {
  return raw.replace(/^#/, '').normalize('NFC').toLocaleLowerCase('en');
}

/** Validated https link: parseable, no credentials, bounded, no unsafe characters. Returns the normalised href or null. */
export function safeHttpsHref(raw: string): string | null {
  let url: ParsedUrl;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '' || url.hostname === '') return null;
  if (url.href.length > 2048 || /[\s<>"]/.test(url.href)) return null;
  return url.href;
}

const TOKEN = new RegExp([
  '\\[([^\\]\\n]{1,120})\\]\\((https?:\\/\\/[^\\s)<>"]{1,2000})\\)', // 1 label, 2 href
  '(https?:\\/\\/[^\\s<>"]{1,2000})', // 3 bare url
  '\\*\\*([^*\\n]+?)\\*\\*', // 4 bold
  '(?<![*\\p{L}\\p{N}])\\*(?![\\s*])([^*\\n]+?)(?<![\\s*])\\*(?![*\\p{L}\\p{N}])', // 5 italic
  `(?<![\\p{L}\\p{M}\\p{N}_/&#@])#([\\p{L}\\p{M}\\p{N}_]{1,${OFFICIAL_HASHTAG_MAX_CHARS}})(?![\\p{L}\\p{M}\\p{N}_])`, // 6 hashtag
  '(?<![\\p{L}\\p{N}_@./-])@([a-z0-9]+(?:-[a-z0-9]+)*)(?![\\p{L}\\p{N}_@-])', // 7 mention
].join('|'), 'gu');

interface Acc { hashtags: Set<string>; occurrences: number; mentions: Set<string>; links: string[]; invalidLinks: string[] }

function pushText(out: InlineNode[], v: string) {
  if (!v) return;
  const last = out[out.length - 1];
  if (last && last.t === 'text') last.v += v; else out.push({ t: 'text', v });
}

function parseInline(text: string, acc: Acc, depth = 0): InlineNode[] {
  const out: InlineNode[] = [];
  let cursor = 0;
  TOKEN.lastIndex = 0;
  const source = text;
  const re = new RegExp(TOKEN.source, 'gu');
  for (let m = re.exec(source); m; m = re.exec(source)) {
    pushText(out, source.slice(cursor, m.index));
    cursor = m.index + m[0].length;
    if (m[2] !== undefined) {
      const href = safeHttpsHref(m[2]);
      if (href && depth === 0) { acc.links.push(href); out.push({ t: 'link', href, c: [{ t: 'text', v: m[1]! }] }); }
      else { acc.invalidLinks.push(m[2]); pushText(out, m[0]); }
    } else if (m[3] !== undefined) {
      let raw = m[3]; let trail = '';
      while (/[.,;:!?)]$/.test(raw)) { trail = raw.slice(-1) + trail; raw = raw.slice(0, -1); }
      const href = safeHttpsHref(raw);
      if (href && depth === 0) { acc.links.push(href); out.push({ t: 'link', href, c: [{ t: 'text', v: raw }] }); }
      else { acc.invalidLinks.push(raw); pushText(out, raw); }
      pushText(out, trail);
    } else if (m[4] !== undefined) {
      out.push({ t: 'bold', c: depth > 1 ? [{ t: 'text', v: m[4] }] : parseInline(m[4], acc, depth + 1) });
    } else if (m[5] !== undefined) {
      out.push({ t: 'italic', c: depth > 1 ? [{ t: 'text', v: m[5] }] : parseInline(m[5], acc, depth + 1) });
    } else if (m[6] !== undefined) {
      if (/\p{L}/u.test(m[6])) {
        const norm = normalizeHashtag(m[6]);
        acc.occurrences += 1; acc.hashtags.add(norm);
        out.push({ t: 'hashtag', tag: m[6].normalize('NFC'), norm });
      } else pushText(out, m[0]);
    } else if (m[7] !== undefined) {
      acc.mentions.add(m[7]); out.push({ t: 'mention', slug: m[7] });
    }
  }
  pushText(out, source.slice(cursor));
  return out;
}

function lines(inline: string[], acc: Acc): InlineNode[] {
  const out: InlineNode[] = [];
  inline.forEach((line, i) => { if (i > 0) out.push({ t: 'br' }); out.push(...parseInline(line, acc)); });
  return out;
}

export function parseOfficialContent(body: string): ParsedOfficialContent {
  const acc: Acc = { hashtags: new Set(), occurrences: 0, mentions: new Set(), links: [], invalidLinks: [] };
  const blocks: BlockNode[] = [];
  const rows = body.normalize('NFC').replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = []; let quote: string[] = [];
  let list: { kind: 'ul' | 'ol'; items: string[] } | null = null;
  const flush = () => {
    if (para.length) blocks.push({ t: 'p', c: lines(para, acc) });
    if (quote.length) blocks.push({ t: 'quote', c: lines(quote, acc) });
    if (list) blocks.push({ t: list.kind, items: list.items.map((i) => parseInline(i, acc)) });
    para = []; quote = []; list = null;
  };
  for (const raw of rows) {
    const line = raw.trimEnd();
    if (line.trim() === '') { flush(); continue; }
    const heading = /^(#{1,2})\s+(\S.*)$/u.exec(line);
    const bullet = /^\s{0,3}[-*•]\s+(\S.*)$/u.exec(line);
    const numbered = /^\s{0,3}\d{1,3}[.)]\s+(\S.*)$/u.exec(line);
    const quoted = /^>\s?(.*)$/u.exec(line);
    if (heading) { flush(); blocks.push({ t: 'h', level: heading[1]!.length === 1 ? 1 : 2, c: parseInline(heading[2]!, acc) }); }
    else if (bullet) { if (!list || list.kind !== 'ul') { flush(); list = { kind: 'ul', items: [] }; } list.items.push(bullet[1]!); }
    else if (numbered) { if (!list || list.kind !== 'ol') { flush(); list = { kind: 'ol', items: [] }; } list.items.push(numbered[1]!); }
    else if (quoted) { if (!quote.length) flush(); quote.push(quoted[1]!); }
    else { if (list || quote.length) flush(); para.push(line); }
  }
  flush();
  return { blocks, hashtags: [...acc.hashtags], hashtagOccurrences: acc.occurrences, mentions: [...acc.mentions], links: acc.links, invalidLinks: acc.invalidLinks };
}

/** Stable, machine-readable problems. The interface maps each code to plain language; they never contain post text. */
export const OFFICIAL_CONTENT_ERROR_CODES = [
  'body_empty', 'body_too_long', 'title_too_long', 'title_invalid', 'markup_not_allowed', 'control_characters', 'locale_unsupported',
  'personal_data', 'too_many_hashtags', 'hashtag_flood', 'too_many_mentions', 'too_many_links', 'link_invalid',
] as const;
export type OfficialContentErrorCode = (typeof OFFICIAL_CONTENT_ERROR_CODES)[number];
export interface OfficialContentProblem { code: OfficialContentErrorCode; field: 'title' | 'body' | 'locale' }

export interface OfficialContentInput { title?: string | null | undefined; body: string; contentLocale: string }

/** Deterministic structural validation (no database). Anything returned here must be corrected by the author; nothing here approves content. */
export function validateOfficialContent(input: OfficialContentInput, locales: readonly string[] = BUILTIN_SCREENING_POLICY.supportedLocales): { problems: OfficialContentProblem[]; parsed: ParsedOfficialContent } {
  const problems: OfficialContentProblem[] = [];
  const body = input.body.normalize('NFC').trim();
  const parsed = parseOfficialContent(body);
  const length = [...body].length;
  if (length < 1) problems.push({ code: 'body_empty', field: 'body' });
  if (length > OFFICIAL_MAX_BODY_CHARS) problems.push({ code: 'body_too_long', field: 'body' });
  if (/</.test(body)) problems.push({ code: 'markup_not_allowed', field: 'body' });
  if (CONTROL.test(body)) problems.push({ code: 'control_characters', field: 'body' });
  const title = input.title?.normalize('NFC').trim() ?? '';
  if ([...title].length > OFFICIAL_MAX_TITLE_CHARS) problems.push({ code: 'title_too_long', field: 'title' });
  if (/[<>]/.test(title) || CONTROL.test(title) || /\n/.test(title)) problems.push({ code: 'title_invalid', field: 'title' });
  if (!locales.includes(input.contentLocale)) problems.push({ code: 'locale_unsupported', field: 'locale' });
  const withoutLinks = body.replace(/https?:\/\/[^\s)]+/g, ' ');
  if (EMAIL.test(withoutLinks) || PHONE.test(withoutLinks)) problems.push({ code: 'personal_data', field: 'body' });
  if (parsed.hashtags.length > OFFICIAL_MAX_HASHTAGS) problems.push({ code: 'too_many_hashtags', field: 'body' });
  if (parsed.hashtagOccurrences > OFFICIAL_MAX_HASHTAGS * 2) problems.push({ code: 'hashtag_flood', field: 'body' });
  if (parsed.mentions.length > OFFICIAL_MAX_MENTIONS) problems.push({ code: 'too_many_mentions', field: 'body' });
  if (parsed.links.length > OFFICIAL_MAX_LINKS) problems.push({ code: 'too_many_links', field: 'body' });
  if (parsed.invalidLinks.length > 0) problems.push({ code: 'link_invalid', field: 'body' });
  return { problems, parsed };
}

// ---- MEDIA-01D: risk-based screening ---------------------------------------------------------------------------------------------------------------

export const OFFICIAL_SCREENING_OUTCOMES = ['PASS', 'CORRECTION_REQUIRED', 'REVIEW_REQUIRED', 'BLOCKED', 'SCREENING_UNAVAILABLE'] as const;
export type OfficialScreeningOutcome = (typeof OFFICIAL_SCREENING_OUTCOMES)[number];
export type OfficialFindingSeverity = 'correction' | 'review' | 'block' | 'unavailable';
export interface OfficialFinding { code: string; severity: OfficialFindingSeverity; field: 'title' | 'body' | 'locale'; ruleId?: string }
export interface OfficialScreeningResult {
  outcome: OfficialScreeningOutcome;
  policyVersion: string;
  findings: OfficialFinding[];
  hashtags: string[];
  mentions: string[];
}

/** Facts only the server knows. `undefined` means "could not be established", which yields SCREENING_UNAVAILABLE and never an implied pass. */
export interface OfficialScreeningContext {
  /** Mentioned url names that resolve to a published, active business. Undefined = not looked up. */
  resolvedMentions?: readonly string[] | undefined;
  /** Bodies of recent official posts, excluding the one being checked. Undefined = not looked up. */
  recentBodies?: readonly string[] | undefined;
}

/** Reasons that mean the content itself is unacceptable (never merely promotional). */
const BLOCKING_REASONS: ReadonlySet<string> = new Set(['threats', 'illegal_goods_services', 'sexual_content', 'hate_or_harassment']);
const OFFICIAL_SPAM = { maxUpperRatio: 0.7, minLettersForRatio: 40, maxCharRun: 8, maxWordRepeat: 25, maxPunctuationRun: 6 } as const;
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'cutt.ly', 'rebrand.ly', 'shorturl.at']);

function hostOf(href: string): string { try { return new URL(href).hostname.toLowerCase(); } catch { return ''; } }
const IP_LITERAL = /^(?:\d{1,3}\.){3}\d{1,3}$|^\[.*\]$/;

/**
 * Pure and deterministic. Promotional wording, ordinary hashtags and supported formatting are NOT findings. Findings exist for structure, privacy (contact
 * data), fraud and misleading-claim wording, abusive volume (hashtag density, duplicates), and risky links. Severity order: unavailable beats block beats
 * correction beats review beats pass, so content that needs screening is never silently published.
 */
export function evaluateOfficialScreening(input: OfficialContentInput, context: OfficialScreeningContext, policy: ScreeningPolicy = BUILTIN_SCREENING_POLICY): OfficialScreeningResult {
  const { problems, parsed } = validateOfficialContent(input, policy.supportedLocales);
  const findings: OfficialFinding[] = problems.map((p) => ({ code: p.code, severity: 'correction' as const, field: p.field }));
  const body = input.body.normalize('NFC').trim();
  const title = input.title?.normalize('NFC').trim() ?? '';

  for (const href of parsed.links) {
    const host = hostOf(href);
    if (IP_LITERAL.test(host)) findings.push({ code: 'link_ip_literal', severity: 'block', field: 'body' });
    else if (host.split('.').some((l) => l.startsWith('xn--'))) findings.push({ code: 'link_lookalike_domain', severity: 'review', field: 'body' });
    else if (SHORTENERS.has(host)) findings.push({ code: 'link_shortener', severity: 'review', field: 'body' });
  }
  const words = screeningWordsOf(body).length;
  if (parsed.hashtagOccurrences >= 5 && words > 0 && parsed.hashtagOccurrences / (words + parsed.hashtagOccurrences) > 0.5) findings.push({ code: 'hashtag_density', severity: 'review', field: 'body' });
  if (screeningSpamHit(body, OFFICIAL_SPAM)) findings.push({ code: 'spam_pattern', severity: 'review', field: 'body' });

  // Prohibited content: the existing lexicon. Only severe categories block; the rest go to a person. Locales without lexicon coverage need a person (fail safe).
  if (policy.lexiconLocales.includes(input.contentLocale)) {
    for (const text of [body, title]) {
      if (!text) continue;
      const hit = policy.lexicon.find((rule) => rule.locales.includes(input.contentLocale) && rule.patterns.some((p) => new RegExp(p, 'iu').test(text)));
      if (hit) { findings.push({ code: 'rule_match', severity: BLOCKING_REASONS.has(hit.reasonCode) ? 'block' : 'review', field: text === title && text !== body ? 'title' : 'body', ruleId: hit.id }); break; }
    }
  } else findings.push({ code: 'coverage_limited', severity: 'review', field: 'body' });

  if (parsed.mentions.length > 0) {
    if (context.resolvedMentions === undefined) findings.push({ code: 'mentions_not_checked', severity: 'unavailable', field: 'body' });
    else for (const slug of parsed.mentions) if (!context.resolvedMentions.includes(slug)) findings.push({ code: 'mention_unknown', severity: 'correction', field: 'body' });
  }
  if (context.recentBodies === undefined) findings.push({ code: 'duplicates_not_checked', severity: 'unavailable', field: 'body' });
  else {
    const normal = screeningWordsOf(body).join(' ');
    for (const other of context.recentBodies) {
      if (normal && screeningWordsOf(other).join(' ') === normal) { findings.push({ code: 'duplicate_exact', severity: 'correction', field: 'body' }); break; }
      if (screeningSimilarity(body, other, policy.duplicate.shingleSize) >= policy.duplicate.similarReviewAt) { findings.push({ code: 'duplicate_similar', severity: 'review', field: 'body' }); break; }
    }
  }

  const has = (s: OfficialFindingSeverity) => findings.some((f) => f.severity === s);
  const outcome: OfficialScreeningOutcome = has('unavailable') ? 'SCREENING_UNAVAILABLE' : has('block') ? 'BLOCKED' : has('correction') ? 'CORRECTION_REQUIRED' : has('review') ? 'REVIEW_REQUIRED' : 'PASS';
  return { outcome, policyVersion: `official-${policy.version}-1`, findings, hashtags: parsed.hashtags, mentions: parsed.mentions };
}
