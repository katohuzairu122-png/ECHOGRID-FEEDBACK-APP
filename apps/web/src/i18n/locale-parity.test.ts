import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadMessages } from './load-messages';
import { isProtectedDraftCopy } from './draft-messages';
import { EXISTING_UI_LOCALES, BATCH_2_DRAFT_LOCALES } from '@echo-grid-feedback/shared-types';

/**
 * CCP-FINAL-07 (CONT-22): every message file exists in all four locales with the same keys, and each message keeps the same ICU arguments ({name}, plural
 * counts) so a translation can never drop a value or invent one. English is the reference.
 */
const root = join(__dirname, '../../messages');
// I18N-D01: derived from the published contract, so a language added to SUPPORTED_LOCALES is held to full parity automatically.
const LOCALES = EXISTING_UI_LOCALES;
type Tree = { [k: string]: string | Tree };

function leaves(value: unknown, path: string[] = []): Array<[string, string]> {
  if (typeof value === 'string') return [[path.join('.'), value]];
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value as Tree).flatMap(([k, v]) => leaves(v, [...path, k]));
}
/** ICU argument names used by a message (plain {name} and the selector of plural/select), ignoring literal text inside plural branches. */
export function icuArgs(message: string): string[] {
  const names = new Set<string>();
  let depth = 0; let token = '';
  const flush = () => { const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:,|$)/.exec(token); if (m) names.add(m[1]!); token = ''; };
  for (const ch of message) {
    if (ch === '{') { if (depth === 0) token = ''; depth += 1; if (depth > 1) token += ch; continue; }
    if (ch === '}') { depth -= 1; if (depth === 0) flush(); else token += ch; continue; }
    if (depth >= 1) token += ch;
  }
  return [...names].sort();
}
const load = (locale: string, file: string): Array<[string, string]> => leaves(JSON.parse(readFileSync(join(root, locale, file), 'utf8')));

describe('locale parity (CCP-FINAL-07)', () => {
  const files = readdirSync(join(root, 'en')).filter((f) => f.endsWith('.json'));
  for (const file of files) {
    it(`${file}: every locale has exactly the English keys`, () => {
      const ref = load('en', file).map(([k]) => k).sort();
      for (const locale of LOCALES.filter((l) => l !== 'en')) {
        const got = new Set(load(locale, file).map(([k]) => k));
        const missing = ref.filter((k) => !got.has(k));
        const extra = [...got].filter((k) => !new Set(ref).has(k));
        expect({ locale, missing: missing.slice(0, 10), extra: extra.slice(0, 10) }).toEqual({ locale, missing: [], extra: [] });
      }
    });
    it(`${file}: translations keep the same ICU arguments as English`, () => {
      const en = new Map(load('en', file));
      const bad: string[] = [];
      for (const locale of LOCALES.filter((l) => l !== 'en')) {
        for (const [k, v] of load(locale, file)) {
          const ref = en.get(k);
          if (ref !== undefined && icuArgs(ref).join() !== icuArgs(v).join()) bad.push(`${locale}:${k}`);
        }
      }
      expect(bad.slice(0, 15)).toEqual([]);
    });
  }
  it('has the same set of message files in every locale', () => {
    for (const locale of LOCALES) expect(readdirSync(join(root, locale)).filter((f) => f.endsWith('.json')).sort()).toEqual([...files].sort());
  });
});

describe('icuArgs', () => {
  it('finds plain, plural and select arguments', () => {
    expect(icuArgs('Hello {name}')).toEqual(['name']);
    expect(icuArgs('{count, plural, one {# visit} other {# visits}}')).toEqual(['count']);
    expect(icuArgs('{n, plural, one {{x} item} other {# items}} for {who}')).toEqual(['n', 'who']);
    expect(icuArgs('No arguments')).toEqual([]);
  });
});

// Priority languages are composed from two shards, not standalone messages directories.
// Check the actual rendering input even before a release is approved.
describe('priority composed interface parity', () => {
  it.each(BATCH_2_DRAFT_LOCALES)('%s preserves the complete key set, arguments and protected copy', async locale => {
    const reference = new Map(leaves(await loadMessages('en')));
    const candidate = new Map(leaves(await loadMessages(locale, true)));
    expect([...candidate.keys()].sort()).toEqual([...reference.keys()].sort());
    const bad = [...reference].flatMap(([key, source]) => {
      const translated = candidate.get(key);
      if (translated === undefined || !translated.trim()) return [key + ':missing'];
      if (isProtectedDraftCopy(key) && translated !== source) return [key + ':protected'];
      if (icuArgs(source).join() !== icuArgs(translated).join()) return [key + ':arguments'];
      return [];
    });
    expect(bad.slice(0, 30)).toEqual([]);
  });
});
