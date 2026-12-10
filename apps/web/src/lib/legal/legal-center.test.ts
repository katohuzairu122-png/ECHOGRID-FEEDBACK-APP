import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LEGAL_DOCUMENTS, buildDownloadText, downloadFilename, parseJurisdiction, parseLegalText, selectPublishedVersion,
  withEffectiveRanges, type PublicLegalVersion,
} from './legal-center';

const v = (over: Partial<PublicLegalVersion> = {}): PublicLegalVersion => ({
  slug: 'terms-of-service', versionId: '11111111-1111-4111-8111-111111111111', versionNo: 1, locale: 'en', jurisdiction: 'GLOBAL',
  status: 'published', title: 'Terms', contentDigest: 'a'.repeat(64), effectiveDate: '2027-01-01', publishedAt: '2026-12-20T10:00:00.000Z',
  supersededAt: null, translationStatus: 'not_applicable', governingLocale: null, body: 'Body.', ...over,
});

describe('Legal Center model (LEGAL-CENTER-01B)', () => {
  it('maps exactly the fourteen governance slugs of the API (no invented slug)', () => {
    const source = readFileSync(join(__dirname, '../../../../api/src/db/schema/legal-documents.ts'), 'utf8');
    const block = /LEGAL_DOCUMENT_SLUGS = \[([\s\S]*?)\] as const/.exec(source)![1]!;
    const apiSlugs = [...block.matchAll(/'([a-z0-9-]+)'/g)].map((m) => m[1]);
    expect(LEGAL_DOCUMENTS.map((d) => d.slug).sort()).toEqual([...apiSlugs].sort());
    expect(LEGAL_DOCUMENTS).toHaveLength(14);
  });

  it('accepts only a well-formed jurisdiction code, otherwise GLOBAL', () => {
    expect(parseJurisdiction('GB')).toBe('GB');
    expect(parseJurisdiction('US-CA')).toBe('US-CA');
    expect(parseJurisdiction('../etc')).toBe('GLOBAL');
    expect(parseJurisdiction('gb')).toBe('GLOBAL');
    expect(parseJurisdiction(undefined)).toBe('GLOBAL');
    expect(parseJurisdiction(['DE', 'FR'])).toBe('DE');
  });

  it('turns approved text into headings, lists, paragraphs and a table of contents, never HTML', () => {
    const { blocks, toc } = parseLegalText('# One\nIntro line\nsecond line\n\n## Two\n- a\n- b\n\n<script>alert(1)</script>');
    expect(toc.map((t) => [t.id, t.text, t.level])).toEqual([['section-1', 'One', 2], ['section-2', 'Two', 3]]);
    expect(blocks[1]).toEqual({ type: 'paragraph', text: 'Intro line\nsecond line' });
    expect(blocks[3]).toEqual({ type: 'list', items: ['a', 'b'] });
    expect(blocks.at(-1)).toEqual({ type: 'paragraph', text: '<script>alert(1)</script>' });
  });

  it('selects the requested approved version, or the governing English one with an explicit notice', () => {
    const en = v();
    expect(selectPublishedVersion('en', en, en)).toMatchObject({ state: 'published', translationUnavailableFor: null });
    const fr = v({ locale: 'fr', translationStatus: 'approved' });
    expect(selectPublishedVersion('fr', fr, en)).toMatchObject({ state: 'published', version: fr, translationUnavailableFor: null });
    expect(selectPublishedVersion('fr', null, en)).toMatchObject({ state: 'published', version: en, translationUnavailableFor: 'fr' });
    // A translation without its own approval is never presented as legally approved.
    expect(selectPublishedVersion('fr', v({ locale: 'fr', translationStatus: 'draft' }), en)).toMatchObject({ version: en, translationUnavailableFor: 'fr' });
    expect(selectPublishedVersion('en', null, null)).toEqual({ state: 'unavailable' });
    expect(selectPublishedVersion('ar', null, null)).toEqual({ state: 'unavailable' });
  });

  it('never selects a version without text or one that is not published', () => {
    expect(selectPublishedVersion('en', v({ status: 'superseded' }), v({ status: 'superseded' }))).toEqual({ state: 'unavailable' });
    const { body: _omit, ...noBody } = v();
    expect(selectPublishedVersion('en', noBody as PublicLegalVersion, noBody as PublicLegalVersion)).toEqual({ state: 'unavailable' });
  });

  it('derives which version was effective when, per language and jurisdiction', () => {
    const rows = withEffectiveRanges([
      v({ versionId: 'b', versionNo: 2, effectiveDate: '2027-06-01' }),
      v({ versionId: 'a', versionNo: 1, effectiveDate: '2027-01-01', status: 'superseded' }),
      v({ versionId: 'g', versionNo: 1, jurisdiction: 'GB', effectiveDate: '2027-02-01' }),
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.versionId, r.effectiveUntil]));
    expect(by).toEqual({ a: '2027-06-01', b: null, g: null });
  });

  it('builds a download of exactly the selected version, with its own digest and no newer text', () => {
    const old = v({ versionNo: 1, status: 'superseded', body: 'OLD TEXT' });
    const text = buildDownloadText(old);
    expect(text).toContain('OLD TEXT');
    expect(text).toContain('Version: 1');
    expect(text).toContain(`Content digest (SHA-256): ${'a'.repeat(64)}`);
    expect(downloadFilename(old)).toBe('tentaship-terms-of-service-v1-en-global.txt');
    expect(text).not.toMatch(/authorUserId|approvedBy|legalReviewReference/);
  });
});
