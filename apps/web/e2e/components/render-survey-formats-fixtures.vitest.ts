import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '../../src/i18n/load-messages';

/** SURVEY-01: writes, per interface language (all 16, drafts included), the hydrated survey-format fixture with that language's REAL catalogue. Synthetic data only. */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };

describe('render the survey format browser fixtures', () => {
  it('writes all 16 languages', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    mkdirSync(DIR, { recursive: true });
    const manifest: Array<{ locale: string; dir: string; heading: string }> = [];
    for (const locale of INTENDED_UI_LOCALES) {
      const all = (await loadMessages(locale, true)) as { loyalty: { surveyFormats: { gallery: { heading: string } } } };
      const formats = all.loyalty.surveyFormats;
      expect(formats.gallery.heading, locale).toBeTruthy();
      const dir = LOCALE_REGISTRY[locale].direction;
      writeFileSync(path.join(DIR, `survey-formats-messages-${locale}.js`), `window.__MESSAGES__=${JSON.stringify({ loyalty: { surveyFormats: formats } }).replace(/</g, '\\u003c')};`);
      writeFileSync(
        path.join(DIR, `survey-formats-${locale}.html`),
        `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Survey formats fixture</title><style>${css}</style></head><body><div id="root"></div><script src="survey-formats-messages-${locale}.js"></script><script src="survey-formats-entry.js"></script></body></html>`,
      );
      manifest.push({ locale, dir, heading: formats.gallery.heading });
    }
    expect(manifest).toHaveLength(16);
    writeFileSync(path.join(DIR, 'survey-formats-manifest.json'), JSON.stringify(manifest));
  });
});
