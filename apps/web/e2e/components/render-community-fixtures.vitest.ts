import { describe, it, expect, vi } from 'vitest';

// The components import server actions and the router; the static fixture renders markup only, so both are stubs here.
vi.mock('../../src/lib/actions/business-notices', () => ({ appealNoticeAction: async () => ({}) }));
vi.mock('../../src/lib/actions/business-posts', () => ({ archivePostAction: async () => ({}), savePostAction: async () => ({}), submitPostAction: async () => ({}), uploadPostImageAction: async () => ({}), previewScreeningAction: async () => ({ state: 'closed' }) }));
vi.mock('../../src/lib/actions/community-reports', () => ({ reportPostAction: async () => ({}) }));
vi.mock('../../src/components/legal-center/legal-context-link', () => ({ LegalContextLink: () => null }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh() {} }) }));
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import enBc from '../../messages/en/businessCommunity.json';
import frBc from '../../messages/fr/businessCommunity.json';
import esBc from '../../messages/es/businessCommunity.json';
import arBc from '../../messages/ar/businessCommunity.json';
import enLoyalty from '../../messages/en/loyalty.json';
import frLoyalty from '../../messages/fr/loyalty.json';
import esLoyalty from '../../messages/es/loyalty.json';
import arLoyalty from '../../messages/ar/loyalty.json';
import { NoticeList } from '../../src/app/dashboard/community/notices/notice-list';
import { PublicationNotice, PostError } from '../../src/app/dashboard/community/posts/posts-manager';
import { ResponsibilityNotice } from '../../src/app/dashboard/community/responsibility-notice';
import { ReportPost } from '../../src/app/loyalty/dashboard/community/feed/report-post';
import { publicationView } from '../../src/lib/community-publication-view';
import type { BusinessNotice } from '../../src/lib/business-notices-view';

/** Static pages for the real-Chromium community moderation spec: the app's OWN compiled Tailwind CSS, synthetic data only, four live languages, Day and Night. */
export const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/community-moderation-fixtures');
const BC = { en: enBc, fr: frBc, es: esBc, ar: arBc } as const;
const LOYALTY = { en: enLoyalty, fr: frLoyalty, es: esLoyalty, ar: arLoyalty } as const;
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };
const NOW = Date.parse('2026-01-10T00:00:00Z');
const n = (id: string, over: Partial<BusinessNotice>): BusinessNotice => ({
  id: `3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e${id}`, kind: 'post_removal', reasonCode: 'spam_or_duplicate', effectCode: 'post_removed', automatedChecksContributed: true,
  postHandle: 'AbCdEfGhIjKlMnOpQrStUv', createdAt: '2026-01-01T10:00:00.000Z', appealDeadlineAt: '2026-01-31T10:00:00.000Z', appealed: false, appealOutcome: null, ...over,
});
const notices = [
  n('01', {}),
  n('02', { kind: 'rejection', effectCode: 'revision_rejected', reasonCode: 'misleading_claim', appealDeadlineAt: '2026-01-05T00:00:00Z' }),
  n('03', { kind: 'level_change', effectCode: 'level_1', reasonCode: null, appealed: true }),
  n('04', { kind: 'appeal_outcome', effectCode: 'appeal_overturned_post_restored', reasonCode: null, automatedChecksContributed: false, appealed: true, appealOutcome: 'overturned' }),
];
const dates = Object.fromEntries(notices.map((x) => [x.id, { created: '1 Jan 2026', deadline: '31 Jan 2026' }]));

describe('render community moderation fixtures', () => {
  it('writes every fixture', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    expect(css.length).toBeGreaterThan(1000);
    mkdirSync(FIXTURE_DIR, { recursive: true });
    for (const locale of ['en', 'fr', 'es', 'ar'] as const) for (const theme of ['light', 'dark'] as const) {
      const markup = renderToStaticMarkup(createElement(NextIntlClientProvider as never, { locale, timeZone: 'UTC', messages: { businessCommunity: BC[locale], loyalty: LOYALTY[locale] } } as never,
        createElement('div', { className: 'space-y-4' },
          createElement('section', { 'data-testid': 'states' },
            createElement(PublicationNotice, { view: publicationView('live', { outcome: 'publish_direct', reasons: [] }) }),
            createElement(PublicationNotice, { view: publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['picture_attached', 'not_verified', 'terms_not_acknowledged'] }) }),
            createElement(PublicationNotice, { view: publicationView('awaiting_review', { outcome: 'route_to_review', reasons: ['terms_not_acknowledged'] }) }),
            createElement(PostError, { error: 'correction' }), createElement(PostError, { error: 'unavailable' })),
          createElement(NoticeList, { notices, now: NOW, dates }),
          createElement(ResponsibilityNotice),
          createElement('div', { 'data-testid': 'report' }, createElement(ReportPost, { handle: 'AbCdEfGhIjKlMnOpQrStUv' })))));
      writeFileSync(path.join(FIXTURE_DIR, `moderation-${locale}-${theme}.html`),
        `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body style="margin:0"><div data-ws-root="" data-ws-theme="${theme}" style="min-height:100vh;background:var(--ws-canvas);padding:16px"><main class="mx-auto max-w-xl space-y-4">${markup}</main></div></body></html>`);
    }
  });
});
