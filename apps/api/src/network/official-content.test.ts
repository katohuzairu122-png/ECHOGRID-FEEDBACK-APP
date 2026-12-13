import { describe, expect, it } from 'vitest';
import {
  evaluateOfficialScreening, parseOfficialContent, validateOfficialContent, normalizeHashtag, safeHttpsHref,
  OFFICIAL_MAX_BODY_CHARS, OFFICIAL_MAX_HASHTAGS, OFFICIAL_MAX_MENTIONS,
} from '@echo-grid-feedback/shared-types';
import { NETWORK_OFFICIAL_MAX_BODY_CHARS, NETWORK_DB_MAX_BODY_CHARS } from '../db/schema/network-posts';
import { WELCOME_BODY, WELCOME_HASHTAGS, WELCOME_TITLE } from '../../test/fixtures/welcome-to-tentaship';

const ctx = { resolvedMentions: [] as string[], recentBodies: [] as string[] };
const screen = (body: string, extra: Partial<Parameters<typeof evaluateOfficialScreening>[0]> = {}, c = ctx) =>
  evaluateOfficialScreening({ body, contentLocale: 'en', ...extra }, c);

describe('MEDIA-01 official content format', () => {
  it('keeps one 4,000-character limit across the shared validator, API schema constant and database constraint', () => {
    expect(OFFICIAL_MAX_BODY_CHARS).toBe(4000);
    expect(NETWORK_OFFICIAL_MAX_BODY_CHARS).toBe(OFFICIAL_MAX_BODY_CHARS);
    expect(NETWORK_DB_MAX_BODY_CHARS).toBe(OFFICIAL_MAX_BODY_CHARS);
    expect(validateOfficialContent({ body: 'a'.repeat(4000), contentLocale: 'en' }).problems).toEqual([]);
    expect(validateOfficialContent({ body: 'a'.repeat(4001), contentLocale: 'en' }).problems.map((p) => p.code)).toContain('body_too_long');
  });

  it('accepts the Owner fixture: hashtags are not a validation failure, and screening returns PASS', () => {
    const { problems, parsed } = validateOfficialContent({ title: WELCOME_TITLE, body: WELCOME_BODY, contentLocale: 'en' });
    expect(problems).toEqual([]);
    expect(parsed.hashtags).toEqual(WELCOME_HASHTAGS.map((h) => h.slice(1).toLowerCase()));
    const result = screen(WELCOME_BODY, { title: WELCOME_TITLE });
    expect(result.outcome).toBe('PASS');
    expect(result.findings).toEqual([]);
  });

  it('renders structure: headings, emphasis, lists, quotation, line breaks, links, hashtags and mentions', () => {
    const tree = parseOfficialContent('# Big news\n\nHello **bold** and *italic*\nnext line #Loyalty @cafe-one\n\n- one\n- two\n\n1. first\n2. second\n\n> quoted words\n\nsee [docs](https://tentaship.com/docs) or https://example.org/a.');
    const kinds = tree.blocks.map((b) => b.t);
    expect(kinds).toEqual(['h', 'p', 'ul', 'ol', 'quote', 'p']);
    const para = tree.blocks[1]!;
    expect(para.t === 'p' && para.c.some((n) => n.t === 'bold') && para.c.some((n) => n.t === 'italic') && para.c.some((n) => n.t === 'br')).toBe(true);
    expect(tree.hashtags).toEqual(['loyalty']);
    expect(tree.mentions).toEqual(['cafe-one']);
    expect(tree.links).toEqual(['https://tentaship.com/docs', 'https://example.org/a']);
  });

  it('treats a legacy plain-text post as ordinary paragraphs', () => {
    const tree = parseOfficialContent('Plain old announcement.\nSecond line.\n\nAnother paragraph.');
    expect(tree.blocks.map((b) => b.t)).toEqual(['p', 'p']);
    expect(tree.hashtags).toEqual([]);
  });

  it('supports multilingual hashtags and normalises duplicates', () => {
    const tree = parseOfficialContent('#Ödül #ödül #ÖDÜL #वफादारी #忠诚度 #الولاء #Café #café');
    expect(tree.hashtagOccurrences).toBe(8);
    expect(tree.hashtags).toEqual(['ödül', 'वफादारी', '忠诚度', 'الولاء', 'café']);
    expect(normalizeHashtag('#Café')).toBe('café');
  });

  it('does not treat digits-only tags, URL fragments or e-mail local parts as hashtags or mentions', () => {
    const tree = parseOfficialContent('#2024 see https://a.example/x#section and name@host.example');
    expect(tree.hashtags).toEqual([]);
    expect(tree.mentions).toEqual([]);
  });

  it('rejects markup, script injection and control characters instead of storing them', () => {
    for (const body of ['<script>alert(1)</script>', 'hi <img src=x onerror=alert(1)>', 'a <b>b</b>']) {
      expect(validateOfficialContent({ body, contentLocale: 'en' }).problems.map((p) => p.code)).toContain('markup_not_allowed');
    }
    expect(validateOfficialContent({ body: 'bad\u0007char', contentLocale: 'en' }).problems.map((p) => p.code)).toContain('control_characters');
    expect(validateOfficialContent({ title: '<b>x</b>', body: 'ok', contentLocale: 'en' }).problems.map((p) => p.code)).toContain('title_invalid');
  });

  it('only allows validated https links; javascript:, http, data: and credentials never become links', () => {
    expect(safeHttpsHref('https://example.org/a')).toBe('https://example.org/a');
    for (const bad of ['javascript:alert(1)', 'http://example.org', 'data:text/html;base64,AAAA', 'https://user:pw@example.org']) expect(safeHttpsHref(bad)).toBeNull();
    const t = parseOfficialContent('[x](https://user:pw@evil.example/) and [y](http://plain.example)');
    expect(t.links).toEqual([]);
    expect(t.invalidLinks.length).toBe(2);
    expect(validateOfficialContent({ body: '[x](https://user:pw@evil.example/)', contentLocale: 'en' }).problems.map((p) => p.code)).toContain('link_invalid');
  });

  it('limits hashtags, repeated hashtags, mentions and links (spam and abuse controls)', () => {
    const many = Array.from({ length: OFFICIAL_MAX_HASHTAGS + 1 }, (_, i) => `#tag${String.fromCharCode(97 + i)}`).join(' ');
    expect(validateOfficialContent({ body: `News ${many}`, contentLocale: 'en' }).problems.map((p) => p.code)).toContain('too_many_hashtags');
    expect(validateOfficialContent({ body: `News ${'#same '.repeat(25)}`, contentLocale: 'en' }).problems.map((p) => p.code)).toContain('hashtag_flood');
    const mentions = Array.from({ length: OFFICIAL_MAX_MENTIONS + 1 }, (_, i) => `@biz-${i}`).join(' ');
    expect(validateOfficialContent({ body: `Hi ${mentions}`, contentLocale: 'en' }).problems.map((p) => p.code)).toContain('too_many_mentions');
    const links = Array.from({ length: 6 }, (_, i) => `https://e${i}.example`).join(' ');
    expect(validateOfficialContent({ body: links, contentLocale: 'en' }).problems.map((p) => p.code)).toContain('too_many_links');
  });

  it('keeps privacy rules: e-mail and phone numbers need correction, URLs with digits do not', () => {
    expect(screen('write to me@example.com').outcome).toBe('CORRECTION_REQUIRED');
    expect(screen('call +44 7700 900123 now').outcome).toBe('CORRECTION_REQUIRED');
    expect(screen('read https://example.org/p/12345678901234 today').outcome).toBe('PASS');
  });
});

describe('MEDIA-01D screening outcomes', () => {
  it('does not flag legitimate promotion, ordinary hashtags or formatting', () => {
    expect(screen('# Summer offer\n\nGet **20% off** this week at participating Tentaship businesses! #Tentaship #Summer').outcome).toBe('PASS');
  });
  it('requires correction for unresolved mentions and exact duplicates', () => {
    expect(screen('Hello @ghost-shop', {}, { resolvedMentions: [], recentBodies: [] }).findings.map((f) => f.code)).toContain('mention_unknown');
    expect(screen('Hello @cafe-one', {}, { resolvedMentions: ['cafe-one'], recentBodies: [] }).outcome).toBe('PASS');
    expect(screen('Same text here', {}, { resolvedMentions: [], recentBodies: ['same   text here'] }).outcome).toBe('CORRECTION_REQUIRED');
  });
  it('sends fraud wording, near-duplicates, shorteners and unsupported-coverage languages to review', () => {
    expect(screen('Guaranteed returns for every member').outcome).toBe('REVIEW_REQUIRED');
    expect(screen('see https://bit.ly/abc').outcome).toBe('REVIEW_REQUIRED');
    expect(screen('Hello world', { contentLocale: 'ar' }).outcome).toBe('REVIEW_REQUIRED');
    const near = 'Tentaship brings customers and businesses together through one connected loyalty network so that every member can collect points redeem rewards and manage every account from a single simple place that stays available every day of the year';
    expect(screen(near.replace('year', 'season'), {}, { resolvedMentions: [], recentBodies: [near] }).findings.map((f) => f.code)).toEqual(expect.arrayContaining(['duplicate_similar']));
  });
  it('blocks threats, illegal goods and IP-literal links', () => {
    expect(screen('We will kill you').outcome).toBe('BLOCKED');
    expect(screen('Buy counterfeit passports here').outcome).toBe('BLOCKED');
    expect(screen('click https://192.168.4.4/login').outcome).toBe('BLOCKED');
  });
  it('is SCREENING_UNAVAILABLE, never PASS, when server facts are missing', () => {
    expect(screen('Hello', {}, { resolvedMentions: [] } as never).outcome).toBe('SCREENING_UNAVAILABLE');
    expect(screen('Hello @cafe-one', {}, { recentBodies: [] } as never).outcome).toBe('SCREENING_UNAVAILABLE');
  });
});
