import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '../../src/i18n/load-messages';

/** QUALITY-01 batch 3: writes, per interface language (all 16, drafts included), the hydrated report-panel page with that language's REAL common catalogue. Synthetic data only. */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };

describe('render the quality report panel browser fixtures', () => {
  it('writes all 16 languages', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    mkdirSync(DIR, { recursive: true });
    const manifest: Record<string, unknown>[] = [];
    for (const locale of INTENDED_UI_LOCALES) {
      const all = (await loadMessages(locale, true)) as { common: { reportIssue: Record<string, unknown> } };
      const r = all.common.reportIssue as Record<string, string> & { categories: Record<string, string> };
      const dir = LOCALE_REGISTRY[locale].direction;
      writeFileSync(path.join(DIR, `quality-messages-${locale}.js`), `window.__MESSAGES__=${JSON.stringify({ common: all.common }).replace(/</g, '\\u003c')};`);
      writeFileSync(path.join(DIR, `quality-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Quality fixture</title><style>${css}</style></head><body class="bg-neutral-50 p-4"><main style="min-height:90vh"><p>Page content</p></main><div id="root"></div><script src="./quality-messages-${locale}.js"></script><script src="./quality-panel-entry.js"></script></body></html>`);
      manifest.push({ locale, dir, title: r.title, categoryLabel: r.categoryLabel, descriptionLabel: r.descriptionLabel, submit: r.submit, close: r.close, success: r.success, invalid: r.invalid, confidential: r.confidential, confidentialLink: r.confidentialLink, wrong: r.categories.WRONG_TRANSLATION, security: r.categories.SECURITY_VULNERABILITY, keyLabel: r.translationKeyLabel, anonymousNote: r.anonymousNote });
    }
    expect(manifest).toHaveLength(16);
    writeFileSync(path.join(DIR, 'quality-manifest.json'), JSON.stringify(manifest));
  });
});
