import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SCREENING_POLICY, SCREENING_CHECK_IDS, evaluateScreening, screeningResultCanonical, screeningSimilarity,
  type ScreeningCheckId, type ScreeningContext,
} from '@echo-grid-feedback/shared-types';
import { NETWORK_LOCALES } from '../db/schema/network-posts';
import { normalizeBusinessContent, NetworkContentError } from './network-post';

const server: ScreeningContext = { businessActive: true, profilePublished: true, allowedLinkHost: 'cafe.example', recentBodies: [], postsInLast24h: 0, dailyCap: 5 };
const status = (r: ReturnType<typeof evaluateScreening>, id: ScreeningCheckId) => r.checks.find((c) => c.id === id)!;

describe('Community Rules Checker (COMMUNITY-SCREEN-01B)', () => {
  it('reports every check once, in a stable order', () => {
    const r = evaluateScreening({ body: 'Hello there', contentLocale: 'en' }, server);
    expect(r.checks.map((c) => c.id)).toEqual([...SCREENING_CHECK_IDS]);
    expect(r.policyVersion).toBe(BUILTIN_SCREENING_POLICY.version);
  });

  it('a clean post from an eligible business is eligible with full progress; terms are not applicable while the policy does not require them', () => {
    const r = evaluateScreening({ body: 'We open a second counter this Saturday.', contentLocale: 'en' }, server);
    expect(r.verdict).toBe('eligible');
    expect(r.progress).toEqual({ passed: 9, total: 9 });
    expect(status(r, 'terms_acknowledgement')).toMatchObject({ applicable: false });
  });

  it('with no server context the client can only guess: server-only checks stay "checking" and the verdict is "checking", never "eligible"', () => {
    const r = evaluateScreening({ body: 'We open a second counter this Saturday.', contentLocale: 'en' });
    expect(r.verdict).toBe('checking');
    for (const id of ['duplicate_spam', 'posting_limit', 'business_account', 'profile_published'] as const) expect(status(r, id).status).toBe('checking');
    expect(status(r, 'body_length').status).toBe('passed'); // local rules still give immediate feedback
  });

  it('local hard rules give immediate correction even without server facts', () => {
    expect(status(evaluateScreening({ body: 'Mail me: a@b.co', contentLocale: 'en' }), 'contact_info')).toMatchObject({ status: 'needs_correction', reasonCode: 'email_or_phone' });
    expect(status(evaluateScreening({ body: 'x', contentLocale: 'en', linkUrl: 'ftp://x' }), 'link')).toMatchObject({ reasonCode: 'link_invalid' });
    expect(status(evaluateScreening({ body: 'x', contentLocale: 'en', linkUrl: 'https://cafe.example' }), 'link')).toMatchObject({ status: 'checking', reasonCode: 'link_not_checked' });
  });

  it('terms acknowledgement is enforced only when the policy requires it', () => {
    const policy = { ...BUILTIN_SCREENING_POLICY, termsAcknowledgementRequired: true };
    expect(status(evaluateScreening({ body: 'Hi', contentLocale: 'en' }, { ...server, termsAcknowledged: false }, policy), 'terms_acknowledgement')).toMatchObject({ status: 'needs_correction', reasonCode: 'terms_not_acknowledged' });
    expect(evaluateScreening({ body: 'Hi', contentLocale: 'en' }, { ...server, termsAcknowledged: true }, policy).verdict).toBe('eligible');
    expect(evaluateScreening({ body: 'Hi', contentLocale: 'en' }, server, policy).verdict).toBe('checking'); // unknown is never a pass
  });

  it('verdict precedence: correction beats review beats eligible', () => {
    expect(evaluateScreening({ body: 'Guaranteed returns, call 020 7946 0958', contentLocale: 'en' }, server).verdict).toBe('correction_required');
    expect(evaluateScreening({ body: 'Guaranteed returns for everyone', contentLocale: 'en' }, server).verdict).toBe('review_required');
  });

  it('wording rules only escalate to review, and the result carries a rule id, never the matched text', () => {
    const r = evaluateScreening({ body: 'Un remède miracle pour tous', contentLocale: 'fr' }, server);
    expect(status(r, 'prohibited_content')).toMatchObject({ status: 'review_required', reasonCode: 'rule_match', ruleId: 'claims-fr' });
    expect(screeningResultCanonical(r)).not.toMatch(/rem[eè]de|miracle|tous/i);
  });

  it('fails safe: a language without lexicon coverage, and any picture, go to review', () => {
    expect(status(evaluateScreening({ body: 'مرحبا', contentLocale: 'ar' }, server), 'prohibited_content')).toMatchObject({ reasonCode: 'coverage_limited' });
    expect(status(evaluateScreening({ body: 'Hello', contentLocale: 'en', hasImage: true }, server), 'prohibited_content')).toMatchObject({ status: 'review_required', reasonCode: 'image_not_screened' });
  });

  it('duplicates: exact repeats need a change (ignoring case and punctuation), near repeats go to review, unrelated text passes', () => {
    const recent = ['We are opening the new terrace on Friday for all our guests and neighbours'];
    const run = (body: string) => status(evaluateScreening({ body, contentLocale: 'en' }, { ...server, recentBodies: recent }), 'duplicate_spam');
    expect(run('we are opening the NEW terrace on friday, for all our guests and neighbours!')).toMatchObject({ status: 'needs_correction', reasonCode: 'duplicate_exact' });
    expect(run('We are opening the new terrace on Friday for all our guests and neighbours today')).toMatchObject({ status: 'review_required', reasonCode: 'duplicate_similar' });
    expect(run('Fresh pastries are baked every morning at six')).toMatchObject({ status: 'passed' });
    expect(screeningSimilarity('a b c d e', 'a b c d e')).toBe(1);
    expect(screeningSimilarity('a b c', '')).toBe(0);
  });

  it('spam heuristics ask for review: shouting, character runs, repeated words, punctuation runs', () => {
    const r = (body: string) => status(evaluateScreening({ body, contentLocale: 'en' }, server), 'duplicate_spam');
    expect(r('THIS IS THE BEST DEAL YOU WILL EVER SEE TODAY')).toMatchObject({ reasonCode: 'spam_pattern' });
    expect(r('sooooooooooooo good')).toMatchObject({ reasonCode: 'spam_pattern' });
    expect(r('deal deal deal deal deal deal deal deal')).toMatchObject({ reasonCode: 'spam_pattern' });
    expect(r('amazing!!!!!!!')).toMatchObject({ reasonCode: 'spam_pattern' });
    expect(r('A normal sentence about coffee.')).toMatchObject({ status: 'passed' });
  });

  it('daily cap, inactive business and unpublished profile are reported from server facts', () => {
    const r = evaluateScreening({ body: 'Hello', contentLocale: 'en' }, { ...server, postsInLast24h: 5, businessActive: false, profilePublished: false });
    expect(status(r, 'posting_limit')).toMatchObject({ status: 'needs_correction', reasonCode: 'daily_limit' });
    expect(status(r, 'business_account')).toMatchObject({ reasonCode: 'business_inactive' });
    expect(status(r, 'profile_published')).toMatchObject({ reasonCode: 'profile_unpublished' });
  });

  it('the result is deterministic and the canonical form is stable', () => {
    const a = screeningResultCanonical(evaluateScreening({ body: 'Same text', contentLocale: 'en' }, server));
    const b = screeningResultCanonical(evaluateScreening({ body: 'Same text', contentLocale: 'en' }, server));
    expect(a).toBe(b);
  });

  it('policy locales match the publication rules (no drift)', () => {
    expect([...BUILTIN_SCREENING_POLICY.supportedLocales]).toEqual([...NETWORK_LOCALES]);
    expect(BUILTIN_SCREENING_POLICY.maxBodyChars).toBe(2000);
  });
});

/**
 * Drift guard: the objective rules in the checker must agree with the ones the API enforces when a post is stored. A string that the publication path
 * refuses must be reported as needing correction, and a string it accepts must not be.
 */
describe('parity with the publication content rules', () => {
  const corpus: { body: string; contentLocale: string; linkUrl?: string }[] = [
    { body: 'Plain friendly text', contentLocale: 'en' }, { body: '', contentLocale: 'en' }, { body: '   ', contentLocale: 'en' },
    { body: 'x'.repeat(2000), contentLocale: 'en' }, { body: 'x'.repeat(2001), contentLocale: 'en' },
    { body: 'bold <b>tag</b>', contentLocale: 'en' }, { body: 'tab\u0007bell', contentLocale: 'en' }, { body: 'line\nbreak is fine', contentLocale: 'en' },
    { body: '#sale today', contentLocale: 'en' }, { body: 'hi @friend', contentLocale: 'en' }, { body: 'email a@b.co now', contentLocale: 'en' },
    { body: 'call +44 20 7946 0958', contentLocale: 'en' }, { body: 'order 123 items', contentLocale: 'en' }, { body: 'year 2026 plan', contentLocale: 'en' },
    { body: 'Bonjour à tous', contentLocale: 'fr' }, { body: 'Hola amigos', contentLocale: 'es' }, { body: 'مرحبا', contentLocale: 'ar' }, { body: 'Hallo', contentLocale: 'de' },
    { body: 'ok', contentLocale: 'en', linkUrl: 'https://cafe.example/menu' }, { body: 'ok', contentLocale: 'en', linkUrl: 'http://cafe.example' },
    { body: 'ok', contentLocale: 'en', linkUrl: 'https://user:pw@cafe.example' }, { body: 'ok', contentLocale: 'en', linkUrl: 'not a url' },
    { body: 'ok', contentLocale: 'en', linkUrl: 'https://cafe.example/a b' }, { body: 'ok', contentLocale: 'en', linkUrl: 'https://www.cafe.example' },
  ];
  it.each(corpus.map((c, i) => [i, c] as const))('case %i agrees', (_i, input) => {
    let refused = false;
    try { normalizeBusinessContent(input); } catch (e) { if (e instanceof NetworkContentError) refused = true; else throw e; }
    const host = input.linkUrl ? (() => { try { return new URL(input.linkUrl!).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'cafe.example'; } })() : 'cafe.example';
    const r = evaluateScreening(input, { ...server, allowedLinkHost: host });
    const objective = r.checks.filter((c) => ['body_length', 'language_format', 'contact_info', 'link'].includes(c.id));
    expect(objective.some((c) => c.status === 'needs_correction')).toBe(refused);
  });
});

describe('MEDIA-02F titles are screened with the body', () => {
  const ctx = { ...server, allowedLinkHost: 'cafe.example' };
  it('a title with contact details, markup or a mention needs correction; a clean title passes', () => {
    const verdict = (title: string) => evaluateScreening({ title, body: 'Fresh bread today', contentLocale: 'en' }, ctx).verdict;
    expect(verdict('Morning bakes')).toBe('eligible');
    expect(verdict('Call +44 20 7946 0958')).toBe('correction_required');
    expect(verdict('<b>Sale</b>')).toBe('correction_required');
    expect(verdict('Thanks @someone')).toBe('correction_required');
  });
});
