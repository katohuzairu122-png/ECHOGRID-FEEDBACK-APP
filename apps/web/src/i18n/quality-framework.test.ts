import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without type declarations
import * as qa from '../../scripts/i18n-quality-framework.mjs';

type Result = { locale: string; keys: number; checked: number; missing: string[]; extra: string[]; errorCount: number; findings: { key: string; errors: string[] }[] };
const english = qa.loadEnglish() as Record<string, string>;
const inv = JSON.parse(readFileSync(resolve(__dirname, '../../localization-drafts/batch-2-claude/invariant.json'), 'utf8')) as Record<string, unknown>;
const LOCALES = [...(qa.REVIEWED as string[]), ...(qa.DRAFTED as string[])];

describe('MASTER-04 offline translation QA framework (not a semantic review)', () => {
  it('covers the 15 non-English catalogues', () => {
    expect(LOCALES).toHaveLength(15);
  });
  it.each(LOCALES)('%s: full coverage, placeholder/markup/brand/format integrity, zero blocking findings', (locale) => {
    const r = qa.runLocale(locale, english, inv) as Result;
    expect(r.missing).toEqual([]);
    expect(r.extra).toEqual([]);
    expect(r.keys).toBe(Object.keys(english).length);
    expect(r.findings.filter((f) => f.errors.length).map((f) => `${f.key}: ${f.errors.join('; ')}`)).toEqual([]);
  });
  it('detects planted defects (checker is not vacuous)', () => {
    const base = 'Hello {name}, you have <b>5</b> points on Tentaship.';
    expect(qa.checkEntry('de', 'k', base, 'Hallo, Sie haben <b>5</b> Punkte auf Tentaship.', false).errors.join()).toMatch(/placeholder|argument/i);
    expect(qa.checkEntry('de', 'k', base, 'Hallo {name}, Sie haben 5 Punkte auf Tentaship.', false).errors.join()).toMatch(/tag|markup/i);
    expect(qa.checkEntry('de', 'k', base, 'Hallo {name}, Sie haben <b>9</b> Punkte auf Tentaship.', false).errors.join()).toMatch(/numbers/);
    expect(qa.checkEntry('de', 'k', base, 'Hallo {name}, Sie haben <b>5</b> Punkte auf Echo Grid.', false).errors.join()).toMatch(/brand/);
    expect(qa.checkEntry('ru', 'k', 'Save your changes today', 'Save your changes today', false).errors.length + qa.checkEntry('ru', 'k', 'Save your changes today', 'Save your changes today', false).warnings.length).toBeGreaterThan(0);
  });
});
