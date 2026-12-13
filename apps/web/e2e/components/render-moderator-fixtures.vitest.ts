import { describe, it, expect, vi } from 'vitest';

// The queues import server actions; the static fixture renders markup only, so they are stubs here.
vi.mock('../../src/app/platform/network-moderation/triage-actions', () => ({ triageReportAction: async () => ({}), decideAppealAction: async () => ({}) }));
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import { ReportQueue } from '../../src/app/platform/network-moderation/reports/report-queue';
import { AppealQueue } from '../../src/app/platform/network-moderation/appeals/appeal-queue';
import englishPlatform from '../../messages/en/platform.json';
import arabicPlatform from '../../messages/ar/platform.json';

function appealLabels(copy: typeof englishPlatform.communityModeration) {
  return { ...copy, outcomes: { upheld: copy.uphold, overturned: copy.overturn, modified: copy.modify } };
}

/** Static pages for the real-Chromium spec of the platform moderator queues (English and Arabic). Synthetic data only; the app's OWN compiled Tailwind CSS. */
export const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/moderator-queue-fixtures');
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };
const H = (n: number) => `AbCdEfGhIjKlMnOpQrSt${String(n).padStart(2, '0')}`;
const groups = [
  { postHandle: H(1), postState: 'published', businessName: 'Morning Brew Cafe with a very long business name that must wrap on small screens', urgent: true, reportCount: 3, reasons: ['scam', 'spam', 'threat'], oldestAt: '2026-01-01T00:00:00.000Z', hiddenPending: false },
  { postHandle: H(2), postState: 'suspended', businessName: 'Corner Bakery', urgent: true, reportCount: 1, reasons: ['personal_data'], oldestAt: '2026-01-02T00:00:00.000Z', hiddenPending: true },
  { postHandle: H(3), postState: 'published', businessName: null, urgent: false, reportCount: 2, reasons: ['misleading', 'other'], oldestAt: '2026-01-03T00:00:00.000Z', hiddenPending: false },
];
const appeals = [
  { id: '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e01', filedAt: '2026-01-02T00:00:00.000Z', statement: 'The post was a genuine offer. Please look again. '.repeat(6), businessName: 'Morning Brew Cafe', postHandle: H(1), decisionKind: 'post_removal', severity: 'S2', reasonCode: 'spam_or_duplicate', requiredReviewer: 'moderator' },
  { id: '3f2b8c1e-5d4a-4b7e-9c10-1a2b3c4d5e02', filedAt: '2026-01-03T00:00:00.000Z', statement: 'مرحبا — هذا القرار خاطئ.', businessName: null, postHandle: null, decisionKind: 'level_change', severity: 'S1', reasonCode: null, requiredReviewer: 'administrator' },
];

describe('render moderator queue fixtures', () => {
  it('writes every fixture', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    expect(css.length).toBeGreaterThan(1000);
    mkdirSync(FIXTURE_DIR, { recursive: true });
    const page = (body: React.ReactElement, locale: 'en' | 'ar' = 'en') => `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body style="margin:0;background:#fff;color:#111"><main class="mx-auto max-w-3xl p-4">${renderToStaticMarkup(body)}</main></body></html>`;
    writeFileSync(path.join(FIXTURE_DIR, 'reports.html'), page(createElement(ReportQueue, { groups, labels: englishPlatform.communityModeration })));
    writeFileSync(path.join(FIXTURE_DIR, 'reports-empty.html'), page(createElement(ReportQueue, { groups: [], labels: englishPlatform.communityModeration })));
    writeFileSync(path.join(FIXTURE_DIR, 'appeals.html'), page(createElement(AppealQueue, { rows: appeals, labels: appealLabels(englishPlatform.communityModeration) })));
    writeFileSync(path.join(FIXTURE_DIR, 'appeals-empty.html'), page(createElement(AppealQueue, { rows: [], labels: appealLabels(englishPlatform.communityModeration) })));
    writeFileSync(path.join(FIXTURE_DIR, 'appeals-ar.html'), page(createElement(AppealQueue, { rows: appeals, labels: appealLabels(arabicPlatform.communityModeration) }), 'ar'));
  });
});
