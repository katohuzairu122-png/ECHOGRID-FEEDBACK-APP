import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '../../src/i18n/load-messages';

/** QUALITY-01 batch 5: writes, per interface language (all 16, drafts included), the hydrated cashier Account report-card page with that language's REAL common catalogue. Synthetic data only. */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };

describe('render the cashier report card browser fixtures', () => {
  it('writes all 16 languages', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    mkdirSync(DIR, { recursive: true });
    const manifest: Record<string, unknown>[] = [];
    for (const locale of INTENDED_UI_LOCALES) {
      const all = (await loadMessages(locale, true)) as { common: { reportIssue: Record<string, unknown> } };
      const r = all.common.reportIssue as Record<string, string> & { categories: Record<string, string> };
      const dir = LOCALE_REGISTRY[locale].direction;
      writeFileSync(path.join(DIR, `cashier-report-messages-${locale}.js`), `window.__MESSAGES__=${JSON.stringify({ common: all.common }).replace(/</g, '\\u003c')};`);
      writeFileSync(path.join(DIR, `cashier-report-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Cashier report fixture</title><link rel="stylesheet" href="./cashier-report-entry.css"><style>${css}</style></head><body class="p-4"><div data-ws-root="" class="min-h-dvh bg-neutral-50 text-neutral-900"><main style="padding:1rem"><div id="root"></div></main></div><script src="./cashier-report-messages-${locale}.js"></script><script src="./cashier-report-entry.js"></script></body></html>`);
      manifest.push({ locale, dir, title: r.title, categoryLabel: r.categoryLabel, descriptionLabel: r.descriptionLabel, submit: r.submit, close: r.close, success: r.success, invalid: r.invalid, confidential: r.confidential, confidentialLink: r.confidentialLink, wrong: r.categories.WRONG_TRANSLATION, security: r.categories.SECURITY_VULNERABILITY, keyLabel: r.translationKeyLabel });
    }
    expect(manifest).toHaveLength(16);
    writeFileSync(path.join(DIR, 'cashier-report-manifest.json'), JSON.stringify(manifest));
  });
});
