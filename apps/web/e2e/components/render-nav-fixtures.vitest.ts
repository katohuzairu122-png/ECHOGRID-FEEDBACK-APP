import { describe, it, expect } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import { INTENDED_UI_LOCALES, LOCALE_REGISTRY } from '@echo-grid-feedback/shared-types';
import { loadMessages } from '../../src/i18n/load-messages';

/** NAV-UI-02: writes, per interface language (all 16, drafts included), the hydrated workspace navigation page with that language's REAL catalogue labels. Synthetic data only. */
const DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };

describe('render the workspace navigation browser fixtures', () => {
  it('writes all 16 languages', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    mkdirSync(DIR, { recursive: true });
    const manifest: Record<string, unknown>[] = [];
    for (const locale of INTENDED_UI_LOCALES) {
      const all = (await loadMessages(locale, true)) as {
        common: { workspace: Record<string, string>; language: Record<string, string> };
        dashboard: { nav: Record<string, string> };
        landing: { marketing: { footer: Record<string, string> } };
        legal: { footer: Record<string, string> };
        loyalty: { customer: { shell: Record<string, string>; messages: Record<string, string>; rewardNotifications: Record<string, string> } };
      };
      const w = all.common.workspace;
      const c = all.loyalty.customer;
      const labels = {
        workspace: w.customer, menu: w.menu, skip: w.skip, close: w.close ?? 'Close', community: w.community, messages: c.messages.title, alerts: c.rewardNotifications.navLabel,
        profile: c.shell.myProfile, qr: w.qr, loyalty: w.settlements ?? w.surveys ?? c.shell.myProfile,
      };
      for (const [k, v] of Object.entries(labels)) expect(typeof v, `${locale} label ${k}`).toBe('string');
      const dir = LOCALE_REGISTRY[locale].direction;
      writeFileSync(path.join(DIR, `nav-messages-${locale}.js`), `window.__MESSAGES__=${JSON.stringify({ common: all.common, landing: { marketing: { footer: all.landing.marketing.footer } }, legal: { footer: all.legal.footer } }).replace(/</g, '\\u003c')};window.__NAV_LABELS__=${JSON.stringify({ ...labels, bizCommunity: all.dashboard.nav.community, bizLoyalty: all.dashboard.nav.loyalty, bizMessages: all.dashboard.nav.messages, bizMenu: all.dashboard.nav.menu }).replace(/</g, '\\u003c')};`);
      writeFileSync(
        path.join(DIR, `nav-${locale}.html`),
        `<!doctype html><html lang="${locale}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Navigation fixture</title><style>${css}</style><link rel="stylesheet" href="nav/web.css"></head><body><div id="root"></div><script src="nav-messages-${locale}.js"></script><script src="nav/nav-entry.js"></script></body></html>`,
      );
      manifest.push({ locale, dir, language: all.common.language.label });
    }
    expect(manifest).toHaveLength(16);
    writeFileSync(path.join(DIR, 'nav-manifest.json'), JSON.stringify(manifest));
  });
});
