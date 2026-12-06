import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BATCH_2_DRAFT_LOCALES, LOCALE_REGISTRY, localeSchema, resolveSupportedLocale, searchSupportedLocales,
} from '@echo-grid-feedback/shared-types';

const review = resolve(__dirname, '../../scripts/i18n-batch2-drafts.mjs');

describe('I18N-GLOBAL Batch 2 offline entry drafts', () => {
  it('reviews all twelve against the exact English source without changing availability', () => {
    const out = execFileSync(process.execPath, ['--experimental-strip-types', review], { encoding: 'utf8' });
    expect(out).toMatch(/12 draft locales: 51\/\d+ source keys each; 612 checked strings\. No locale activated\./);
    for (const code of BATCH_2_DRAFT_LOCALES) {
      expect(LOCALE_REGISTRY[code]).toMatchObject({ available: false, readiness: 'translation-in-development' });
      expect(localeSchema.safeParse(code).success).toBe(false);
      expect(resolveSupportedLocale(code)).toBe('en');
      expect(searchSupportedLocales(code)).not.toContain(code);
      expect(existsSync(resolve(__dirname, '../../messages', code))).toBe(false);
    }
  });

  it('exports translated sign-in copy without a functional form or outbound resources', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {readEntryReview,renderEntryPreview} from ${JSON.stringify(pathToFileURL(review).href)};
      process.stdout.write(renderEntryPreview(readEntryReview().dossiers));`,
    ], { encoding: 'utf8' });

    expect(out).toContain('<section data-locale="ur" lang="ur" dir="rtl">');
    expect(out).toContain('<bdi dir="ltr">review@example.test</bdi>');
    expect(out).toContain('default-src');
    expect(out.match(/data-sign-in-copy/g)).toHaveLength(12);
    expect(out).not.toMatch(/<(form|input|button|a|script)\b/i);
  });

  it('rejects missing or unchanged copy, wrong script, markup, altered branding and extra keys', () => {
    const out = execFileSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e',
      `import {validateDraft} from ${JSON.stringify(pathToFileURL(review).href)};
      const src={missing:'Search',same:'Language',brand:'New to Tentaship?',markup:'Close',plain:'Retry'};
      const draft={same:'Language',brand:'نئے ہیں؟',markup:'<img>بند',plain:'Retry please',extra:'اضافی'};
      process.stdout.write(JSON.stringify(validateDraft('ur',draft,src)));`,
    ], { encoding: 'utf8' });

    expect(JSON.parse(out)).toEqual(expect.arrayContaining([
      'ur:missing: missing or blank message',
      'ur:same: unchanged English',
      'ur:brand: missing product name',
      'ur:markup: invalid plain-text message',
      'ur:plain: expected script absent',
      'ur:extra: unexpected key outside the review scope',
    ]));
  });
});
