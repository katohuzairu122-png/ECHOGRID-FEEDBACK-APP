import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY, translationNoticeApplies } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '../../src/i18n/load-messages';

/** I18N-GOV-02I: writes, per interface language (all 16, drafts included), the hydrated notice / workspace page with that language's REAL common and platform catalogues. Synthetic data only. */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };

describe('render the translation governance browser fixtures', () => {
  it('writes all 16 languages', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    mkdirSync(DIR, { recursive: true });
    const manifest: Record<string, unknown>[] = [];
    for (const locale of INTENDED_UI_LOCALES) {
      const all = (await loadMessages(locale, true)) as { common: { translationNotice: Record<string, string>; language: Record<string, string> }; platform: { console: { translation: Record<string, unknown>; quality: Record<string, string> } } };
      const n = all.common.translationNotice; const t = all.platform.console.translation as Record<string, string> & { class: Record<string, string>; statuses: Record<string, string> }; const q = all.platform.console.quality;
      const dir = LOCALE_REGISTRY[locale].direction;
      writeFileSync(path.join(DIR, `translation-messages-${locale}.js`), `window.__MESSAGES__=${JSON.stringify({ common: all.common, platform: all.platform }).replace(/</g, '\\u003c')};`);
      writeFileSync(path.join(DIR, `translation-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Translation fixture</title><style>${css}</style></head><body class="bg-neutral-50 p-4"><main class="mx-auto max-w-3xl"><div id="root"></div></main><script src="./translation-messages-${locale}.js"></script><script src="./translation-entry.js"></script></body></html>`);
      manifest.push({
        locale, dir, applies: translationNoticeApplies(locale), title: n.title, body: n.body, understood: n.understood, chooseLanguage: n.chooseLanguage,
        classLabel: t.class.AI_TRANSLATED, colClass: t.colClass, createTitle: t.createTitle, createSubmit: t.createSubmit, createKey: t.createKey, createText: t.createText,
        toLabel: q.formTo, submit: q.formSubmit, saved: q.saved, errAdmin: t.errAdmin, validation: t.statuses.VALIDATION, released: t.statuses.RELEASED, formRelease: t.formRelease,
      });
    }
    expect(manifest).toHaveLength(16);
    writeFileSync(path.join(DIR, 'translation-manifest.json'), JSON.stringify(manifest));
  });
});
