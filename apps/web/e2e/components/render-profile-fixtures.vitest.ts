import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '../../src/i18n/load-messages';

/**
 * BDPN-FIX-03C: writes one hydrated-form page per interface language (all 16 intended locales, drafts included) with that language's REAL message catalogue
 * (only the namespaces the form reads) and a manifest of the exact texts the browser spec must find. Synthetic data only.
 */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };

describe('render the public-profile browser fixtures', () => {
  it('writes all 16 languages', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    mkdirSync(DIR, { recursive: true });
    const manifest: Record<string, unknown>[] = [];
    for (const locale of INTENDED_UI_LOCALES) {
      const all = (await loadMessages(locale, true)) as { dashboard: { publicProfile: Record<string, unknown> }; common: unknown };
      const pp = all.dashboard.publicProfile as { fieldErrors: Record<string, string>; errors: Record<string, string>; save?: string };
      const dir = LOCALE_REGISTRY[locale].direction;
      writeFileSync(path.join(DIR, `profile-messages-${locale}.js`), `window.__MESSAGES__=${JSON.stringify({ dashboard: { publicProfile: all.dashboard.publicProfile }, common: all.common }).replace(/</g, '\\u003c')};`);
      writeFileSync(path.join(DIR, `public-profile-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body class="bg-neutral-50 p-4"><main class="mx-auto max-w-2xl"><div id="root"></div></main><script src="./profile-messages-${locale}.js"></script><script src="./public-profile-entry.js"></script></body></html>`);
      manifest.push({ locale, dir, contactPattern: pp.fieldErrors.contactPattern, invalidCountry: pp.fieldErrors.invalidCountry, invalidUrl: pp.fieldErrors.invalidUrl, failed: pp.errors.FAILED });
    }
    expect(manifest).toHaveLength(16);
    writeFileSync(path.join(DIR, 'public-profile-manifest.json'), JSON.stringify(manifest));
  });
});
