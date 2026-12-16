import { describe, it, expect, vi } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTranslator } from 'next-intl';
import tailwind from '@tailwindcss/postcss';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '../../src/i18n/load-messages';

/**
 * TSH-OD-02 Group 5: writes, per interface language (all 16, drafts included), the hydrated discovery-form page (customer preferences, business participation)
 * and a static render of the analytics panel (shown, suppressed and locked states) with that language's REAL common catalogue. Synthetic data only.
 */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };
const current = { locale: 'en', messages: {} as Record<string, unknown> };
vi.mock('next-intl/server', () => ({ getTranslations: async (ns: string) => createTranslator({ locale: current.locale, messages: current.messages as never, namespace: ns as never }) }));

describe('render the discovery browser fixtures', () => {
  it('writes all 16 languages', async () => {
    const { AnalyticsPanel } = await import('../../src/app/dashboard/discovery/analytics-panel');
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    mkdirSync(DIR, { recursive: true });
    const shown = (value: number) => ({ state: 'shown' as const, value });
    const hidden = { state: 'suppressed' as const };
    const manifest: Record<string, unknown>[] = [];
    for (const locale of INTENDED_UI_LOCALES) {
      const all = (await loadMessages(locale, true)) as { common: Record<string, unknown> };
      current.locale = locale; current.messages = { common: all.common };
      const dir = LOCALE_REGISTRY[locale].direction;
      const d = (all.common as { discovery: { business: { analytics: Record<string, string> } & Record<string, unknown>; customer: { prefs: Record<string, string> } } }).discovery;
      const b = d.business as unknown as Record<string, string> & { errors: Record<string, string> };
      writeFileSync(path.join(DIR, `discovery-messages-${locale}.js`), `window.__MESSAGES__=${JSON.stringify({ common: all.common }).replace(/</g, '\\u003c')};`);
      const page = (body: string, scripts: string) => `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Discovery fixture</title><style>${css}</style></head><body class="bg-neutral-50 p-4"><main class="mx-auto max-w-2xl"><div data-ws-root id="root">${body}</div></main>${scripts}</body></html>`;
      writeFileSync(path.join(DIR, `discovery-${locale}.html`), page('', `<script src="./discovery-messages-${locale}.js"></script><script src="./discovery-entry.js"></script>`));
      for (const [name, props] of [
        ['shown', { rangeDays: 30, minimumGroupSize: 10, reach: shown(42), impressions: shown(318), advanced: null }],
        ['suppressed', { rangeDays: 30, minimumGroupSize: 10, reach: hidden, impressions: hidden, advanced: null }],
        ['advanced', { rangeDays: 30, minimumGroupSize: 10, reach: shown(42), impressions: shown(318), advanced: { opened: shown(120), followed: hidden, followRatePercent: hidden, conversionWindowDays: 7, byMode: { business: shown(30), local: hidden, interest: shown(25), network: hidden, b2b: shown(11) } } }],
      ] as const) {
        const html = renderToStaticMarkup(await AnalyticsPanel({ analytics: props as never, advancedLocked: name === 'shown', range: 30 }));
        writeFileSync(path.join(DIR, `discovery-analytics-${name}-${locale}.html`), page(html, ''));
      }
      manifest.push({ locale, dir, save: d.customer.prefs.save, clear: d.customer.prefs.clear, saved: d.customer.prefs.saved, cleared: d.customer.prefs.cleared, unavailable: d.customer.prefs.unavailable, optIn: b.optIn, withdraw: b.withdraw, optedIn: b.optedIn, withdrawnDone: b.withdrawnDone, bizUnavailable: b.errors.unavailable, hidden: (d.business.analytics.hidden ?? '').replace('{k}', '10') });
    }
    expect(manifest).toHaveLength(16);
    writeFileSync(path.join(DIR, 'discovery-manifest.json'), JSON.stringify(manifest));
  });
});
