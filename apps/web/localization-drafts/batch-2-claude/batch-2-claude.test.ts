// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createTranslator } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { BATCH_2_DRAFT_LOCALES, LOCALE_REGISTRY, isOwnerActivatedUnreviewed, localeSchema, resolveSupportedLocale } from '@echo-grid-feedback/shared-types';
// @ts-expect-error plain ESM tooling (not part of the application)
import { build, DOT_OWNED, NAMESPACES } from './scope.mjs';
// @ts-expect-error plain ESM tooling (not part of the application)
import { LOCALES, icuArguments, validateAll, validateEntry } from './validate.mjs';

const dir = resolve(__dirname);
const json = (name: string) => JSON.parse(readFileSync(resolve(dir, name), 'utf8')) as Record<string, string>;
const result = validateAll() as { problems: string[]; shards: Record<string, Record<string, string>>; manifest: Array<{ key: string; batch: string }>; merged: Record<string, string[]> };

describe('Batch 2 Part B offline drafts (batch-2-claude)', () => {
  it('uses exactly the twelve draft locales, available only through the registry release gate', () => {
    expect([...LOCALES]).toEqual([...BATCH_2_DRAFT_LOCALES]);
    for (const code of BATCH_2_DRAFT_LOCALES) {
      const active = LOCALE_REGISTRY[code].available;
      expect(LOCALE_REGISTRY[code].readiness).toBe(active ? (isOwnerActivatedUnreviewed(code) ? 'owner-activated-unreviewed' : 'approved') : 'translation-in-development');
      expect(localeSchema.safeParse(code).success).toBe(active);
      expect(resolveSupportedLocale(code)).toBe(active ? code : 'en');
      expect(existsSync(resolve(__dirname, '../../messages', code))).toBe(false);
    }
  });

  it('keeps the English snapshot identical to current English and out of other workstreams', () => {
    const { source, skipped } = build();
    expect(json('source.en.json')).toEqual(source);
    const entry = new Set(Object.keys(JSON.parse(readFileSync(resolve(__dirname, '../batch-2-entry/source.en.json'), 'utf8')).common ? flat(JSON.parse(readFileSync(resolve(__dirname, '../batch-2-entry/source.en.json'), 'utf8'))) : {}));
    for (const key of Object.keys(source)) {
      expect(NAMESPACES).toContain(key.split('.')[0]);
      expect(entry.has(key)).toBe(false);
      expect(DOT_OWNED).not.toContain(key);
    }
    expect(skipped.dotOwned.length).toBe(DOT_OWNED.length);
  });

  it('validates every drafted entry against current English with no drift, duplicates or out-of-scope keys', () => {
    expect(result.problems).toEqual([]);
  });

  it('keeps the committed shards in sync with the batches and each shard to the same key set', () => {
    const keys = Object.keys(result.merged).sort();
    for (const locale of LOCALES as string[]) {
      const shard = json(`${locale}.json`);
      expect(Object.keys(shard).sort()).toEqual(keys);
      expect(shard).toEqual(result.shards[locale]);
    }
  });

  it('formats every ICU message in every locale without leftover syntax', () => {
    const { source } = build();
    for (const locale of LOCALES as string[]) {
      const shard = json(`${locale}.json`);
      const flatMessages = shard;
      const values: Record<string, string | number> = { count: 0, total: 0, positive: 0, neutral: 0, negative: 0, name: 'N', email: 'e@x.test', date: 'D', version: '1', hash: 'h', plan: 'P', limit: 1, remaining: 1, required: 1, percent: 1, digest: 'd', goal: 1, reward: 'R', threshold: 1, rating: 1, points: 1 };
      for (const [key, text] of Object.entries(flatMessages)) {
        const t = createTranslator({ locale: locale === 'fil' ? 'fil' : locale, messages: { m: { v: text } } as never, onError: () => undefined });
        const needs = (icuArguments(source[key]) as Array<{ name: string }>).map((a) => a.name);
        const args = Object.fromEntries(needs.map((n) => [n, values[n] ?? 1]));
        for (const count of [0, 1, 2, 5, 21]) {
          const out = t('v' as never, { ...args, ...(needs.includes('count') ? { count } : {}) } as never);
          expect(out, `${locale} ${key}`).not.toMatch(/[{}]/);
          expect(out, `${locale} ${key}`).not.toContain('#');
        }
      }
    }
  });

  it('keeps Urdu in Arabic script for right-to-left review and brand names untouched', () => {
    const ur = json('ur.json');
    const invariant = json('invariant.json') as unknown as Record<string, string | Record<string, string>>;
    for (const [key, value] of Object.entries(ur)) {
      const kept = invariant[key];
      if (typeof kept === 'string' || (kept && 'ur' in kept)) continue; // reviewed invariant (brand, plan name, endonym)
      if (/\p{L}/u.test(value.replace(/\{[^{}]*\}/g, '').replace(/\b(Tentaship|QR|Share|Add to Home Screen|Badges|Shuffle|Drops)\b/g, ''))) expect(value, key).toMatch(/\p{Script=Arabic}/u);
      expect(value).not.toMatch(/[‎‏‪-‮⁦-⁩]/u);
    }
    for (const locale of LOCALES as string[]) {
      const shard = json(`${locale}.json`);
      expect(shard['common.appName']).toBe('Tentaship');
      expect(shard['common.tentashipBadges.title']).toBe('Tentaship Badges');
      expect(shard['common.tentashipCampaign.title']).toBe('Tentaship Shuffle');
    }
  });
});

describe('validator rejects the failure modes it exists for', () => {
  const plural = '{count, plural, one {# visit} other {# visits}}';
  it('placeholder drift, missing plural categories, English carry-over, wrong script, numeric and markup drift', () => {
    expect(validateEntry('k', 'Hello {name}', 'Hallo {nome}', 'de').join()).toMatch(/ICU argument drift/);
    expect(validateEntry('k', plural, '{count, plural, one {# визит} other {# визитов}}', 'ru').join()).toMatch(/lacks CLDR category/);
    expect(validateEntry('k', plural, '{count, plural, other {# 次访问}}', 'zh-Hans')).toEqual([]);
    expect(validateEntry('k', plural, '{count, plural, one {# besuch} other {# besuche}}', 'de')).toEqual([]);
    expect(validateEntry('k', 'Save changes', 'Save changes', 'tr').join()).toMatch(/identical to English/);
    expect(validateEntry('k', 'Save changes', 'Save', 'hi').join()).toMatch(/no hi script/);
    expect(validateEntry('k', 'Up to 200 characters', 'Hingga 20 karakter', 'id').join()).toMatch(/numeric tokens differ/);
    expect(validateEntry('k', 'Plain', '<b>Plain</b>', 'de').join()).toMatch(/markup/);
    expect(validateEntry('k', 'Open Tentaship', 'Öffnen', 'de').join()).toMatch(/token 'Tentaship'/);
  });
});

function flat(value: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof value === 'string') out[prefix] = value;
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) flat(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}
