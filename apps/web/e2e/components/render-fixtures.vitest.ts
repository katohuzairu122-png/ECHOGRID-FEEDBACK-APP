import { describe, it, expect, vi } from 'vitest';

// The programme form imports a server action; the static fixture renders the form only, so the action is a stub here.
vi.mock('../../src/lib/actions/card-designs', () => ({ cardDesignAction: async () => ({}) }));
vi.mock('../../src/lib/actions/card-assets', () => ({ uploadCardAssetAction: async () => ({}) }));
vi.mock('../../src/lib/actions/loyalty-customer', () => ({ loadCardQrAction: async () => ({ status: 'ok', token: 'synthetic-fixture-token', expiresAt: new Date(Date.now() + 86400000).toISOString() }), refreshCustomerQrAction: async () => ({ token: 'synthetic-fixture-token', expiresAt: new Date(Date.now() + 86400000).toISOString() }), revokeCustomerQrAction: async () => ({}) }));
vi.mock('../../src/lib/actions/loyalty-programmes', () => ({ programmeAction: async () => ({}) }));
vi.mock('../../src/lib/actions/loyalty-transition', () => ({ previewTransitionAction: async () => ({}), enrolSecondFactorAction: async () => ({}), activateSecondFactorAction: async () => ({}), confirmSecondFactorAction: async () => ({}), executeTransitionAction: async () => ({}) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement('a', { href, ...rest }, children as never) }));
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { createRequire } from 'node:module';
import tailwind from '@tailwindcss/postcss';
import en from '../../messages/en/common.json';
import ar from '../../messages/ar/common.json';
import es from '../../messages/es/common.json';
import fr from '../../messages/fr/common.json';
import enLoyalty from '../../messages/en/loyalty.json';
import enDashboard from '../../messages/en/dashboard.json';
import arLoyalty from '../../messages/ar/loyalty.json';
import arDashboard from '../../messages/ar/dashboard.json';
import esLoyalty from '../../messages/es/loyalty.json';
import esDashboard from '../../messages/es/dashboard.json';
import frLoyalty from '../../messages/fr/loyalty.json';
import frDashboard from '../../messages/fr/dashboard.json';
import { ProgrammeCards } from '../../src/components/loyalty-programmes/programme-cards';
import { ProgrammeForm } from '../../src/components/loyalty-programmes/programme-form';
import { ActiveProgrammePanel } from '../../src/components/loyalty-programmes/programme-panels';
import { PointsProgrammeCard } from '../../src/components/loyalty-programme-card/points-programme-card';
import { CustomerProgrammeCard } from '../../src/components/loyalty-programme-card/customer-programme-card';
import { LoyaltyCardFace } from '../../src/components/loyalty-card/loyalty-card-face';
import { CardDesigner } from '../../src/components/card-designer/card-designer';
import { STARTER_LOOKS, STARTER_STYLES, type CardFaceDesign, type CustomerProgrammeCardDto } from '@echo-grid-feedback/shared-types';
import { SponsorshipReport } from '../../src/components/tentaship-drops-report/sponsorship-report';
import { CampaignStatusCard } from '../../src/components/tentaship-campaign/campaign-status-card';
import { parseSponsorshipReport } from '../../src/lib/tentaship-drops-report-types';
import { parseCampaign } from '../../src/lib/tentaship-campaign-types';
import { SponsorApplicationStatus } from '../../src/components/tentaship-governance/sponsor-application-status';
import { GovernanceCaseSummary } from '../../src/components/tentaship-governance/governance-case-summary';
import { parseGovernanceCase, parseSponsorApplication } from '../../src/lib/tentaship-governance-types';

/** Writes one static HTML page per component, state and language, using the app's OWN compiled Tailwind CSS. Synthetic data only. */
export const FIXTURE_DIR = path.resolve(__dirname, '../../node_modules/.cache/tentaship-component-fixtures');
const LOCALES = { en, ar, es, fr } as const;
const LOYALTY = { en: enLoyalty, ar: arLoyalty, es: esLoyalty, fr: frLoyalty } as const;
const DASHBOARD = { en: enDashboard, ar: arDashboard, es: esDashboard, fr: frDashboard } as const;
const REGISTRY = [...(['LP-01', 'LP-02', 'LP-03', 'LP-04', 'LP-05', 'LP-06', 'LP-07'] as const).map((type) => ({ type, available: true })), { type: 'LP-08' as const, available: false, unavailableReason: 'NEEDS_ITEM_LEVEL_EVIDENCE' as const }];
const PRIZES = [{ id: '6f0f1c5e-0000-4000-8000-0000000000a1', name: 'Free coffee' }, { id: '6f0f1c5e-0000-4000-8000-0000000000a2', name: 'Voucher' }];
const report = { sponsorshipId: 's1', status: 'available', metrics: { total: 120, available: 40, reserved: 20, allocated: 30, collected: 20, allocationsExpired: 10, reservationsCreated: 95, holdsReleased: 3, holdsExpired: 2, outstandingCollection: 30, collectionCompletionRate: 0.4, reconciled: true } };
const hiddenReport = { ...report, metrics: { ...report.metrics, reserved: { available: false, reason: 'SUPPRESSED_SMALL_GROUP' }, collectionCompletionRate: { available: false, reason: 'NO_ALLOCATION_YET' }, reconciled: false } };
const campaign = { campaignId: 'c1', status: 'draft', termsVersion: 'draft-1', disclosure: { en: 'The outcome is determined by the server after the entry deadline.', ar: 'يحدد الخادم النتيجة بعد الموعد النهائي للدخول.' }, disclosureHash: 'a'.repeat(64), eligibility: 'met', participation: 'admitted', outcomeRecorded: false };

// OD-37: synthetic LP-01 (Buy X, get reward) customer cards built from the shared starter looks. Synthetic names and balances only.
const lp01Design = (style: (typeof STARTER_STYLES)[number], extra: Partial<CardFaceDesign> = {}): CardFaceDesign => {
  const l = STARTER_LOOKS[style];
  return { programmeName: 'Morning Brew', backgroundColor: l.backgroundColor, textColor: l.textColor, accentColor: l.accentColor, stampIcon: l.icon, progressStyle: 'stamps_grid', layout: l.layout, typography: l.typography, showRewardAvailability: true, showQr: false, termsText: 'Valid at all branches. Programme terms apply.', ...extra };
};
const lp01Card = (design: CardFaceDesign, stamps: number, completedCards: number, waiting: boolean): CustomerProgrammeCardDto => ({
  currency: 'USD', design,
  programme: { type: 'LP-01', rewardNames: { r1: 'Free coffee' }, view: { kind: 'stamps', stamps, threshold: 5, rewardId: 'r1', completedCards, expiresAt: null, expired: false, fraction: stamps / 5 } },
  earnedRewards: waiting ? [{ rewardName: 'Free coffee', expiresAt: null }] : [],
});
// OD-37 LP-04 milestone / LP-05 streak cards. Synthetic only.
const lp0x = (design: CardFaceDesign, type: 'LP-04' | 'LP-05' | 'LP-06' | 'LP-07', view: never, waiting = false): CustomerProgrammeCardDto => ({ currency: 'USD', design, programme: { type, rewardNames: { r1: 'Free coffee', r2: 'Free lunch', r3: 'Gift card' }, view }, earnedRewards: waiting ? [{ rewardName: 'Free coffee', expiresAt: null }] : [] });
const ladder = (n: number) => [{ threshold: '5', rewardId: 'r1', achieved: n >= 1 }, { threshold: '10', rewardId: 'r2', achieved: n >= 2 }, { threshold: '20', rewardId: 'r3', achieved: n >= 3 }];
const mile = (design: CardFaceDesign, earned: number, current: string, waiting = false) => lp0x(design, 'LP-04', { kind: 'milestones', metric: 'visits', current, ladder: ladder(earned), fraction: 0.5 } as never, waiting);
const strk = (design: CardFaceDesign, streak: number, completed = 0, waiting = false) => lp0x(design, 'LP-05', { kind: 'streak', period: 'week', streak, required: 6, gracePeriods: 1, rewardId: 'r1', completedStreaks: completed, fraction: streak / 6 } as never, waiting);
// OD-37 block 5: synthetic business images as data URIs (the real path is the same-origin proxy; static fixtures cannot call it).
const svg = (body: string, w: number, h: number) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)}`;
const IMG = {
  logo: svg('<circle cx="40" cy="40" r="38" fill="#f5c542"/><text x="40" y="49" font-size="26" text-anchor="middle" font-family="sans-serif" font-weight="700" fill="#1f3d36">MB</text>', 80, 80),
  background: svg('<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14532d"/><stop offset="1" stop-color="#0f172a"/></linearGradient></defs><rect width="600" height="360" fill="url(#g)"/><circle cx="520" cy="60" r="140" fill="#ffffff" fill-opacity="0.07"/><circle cx="80" cy="330" r="110" fill="#ffffff" fill-opacity="0.06"/>', 600, 360),
  product: svg('<rect width="120" height="120" rx="16" fill="#fde68a"/><path d="M30 50h50v30a18 18 0 01-18 18H48a18 18 0 01-18-18zM80 56h8a8 8 0 010 18h-8" fill="none" stroke="#7c2d12" stroke-width="7" stroke-linecap="round"/>', 120, 120),
};
const STAMP_IMG = {
  earnedStamp: svg('<circle cx="32" cy="32" r="29" fill="#f97316"/><path d="M32 14l5.5 11.2 12.3 1.8-8.9 8.7 2.1 12.3L32 42.2 21 48l2.1-12.3-8.9-8.7 12.3-1.8z" fill="#ffffff"/>', 64, 64),
  unearnedStamp: svg('<circle cx="32" cy="32" r="29" fill="none" stroke="#9ca3af" stroke-width="3" stroke-dasharray="5 5"/><path d="M32 14l5.5 11.2 12.3 1.8-8.9 8.7 2.1 12.3L32 42.2 21 48l2.1-12.3-8.9-8.7 12.3-1.8z" fill="none" stroke="#9ca3af" stroke-width="2.5"/>', 64, 64),
};
const imgFace = (state: 'in_progress' | 'reward_ready', layout: CardFaceDesign['layout']) => createElement(LoyaltyCardFace, {
  design: lp01Design('classic', { layout, showQr: false }), state, stamps: state === 'reward_ready' ? 5 : 3, threshold: 5, images: IMG,
  labels: { count: '3 of 5', reward: 'Free coffee', state: state === 'reward_ready' ? 'Reward ready' : 'Collecting', poweredBy: 'Powered by Tentaship' },
});
const DEFAULT_DESIGN_FIXTURE = { backgroundColor: '#1f3d36', textColor: '#ffffff', accentColor: '#f5c542', stampIcon: 'coffee', progressStyle: 'stamps_grid', layout: 'classic', typography: 'sans', showTier: false, showRewardAvailability: true, showQr: false, termsText: 'Programme terms apply.' };
// OD-37 LP-06 off-peak / LP-07 missions cards. Synthetic only.
const offp = (design: CardFaceDesign, waiting = false) => lp0x(design, 'LP-06', { kind: 'offpeak', windows: [{ days: [1, 2, 3, 4], start: '14:00', end: '17:00', multiplier: '2' }, { days: [0, 6], start: '09:00', end: '11:00', bonusPoints: 20 }], effectiveFrom: null, effectiveUntil: '2027-03-31T00:00:00.000Z' } as never, waiting);
const mis = (design: CardFaceDesign, statuses: ('not_started' | 'active' | 'completed' | 'expired')[], waiting = false) => lp0x(design, 'LP-07', { kind: 'missions', missions: statuses.map((status, i) => ({ key: `m${i}`, objective: (['visits', 'purchases', 'spend'] as const)[i % 3], target: ['3', '4', '50.00'][i % 3], current: status === 'completed' ? ['3', '4', '50.00'][i % 3] : status === 'active' ? ['1', '2', '20.00'][i % 3] : '0', status, endsAt: status === 'active' ? '2027-01-15T00:00:00.000Z' : null, rewardId: 'r1', fraction: status === 'completed' ? 1 : status === 'active' ? 0.4 : 0 })) } as never, waiting);
// OD-37 LP-02/LP-03 points cards. Synthetic balances and rewards only.
const ptsRewards = [{ name: 'Free coffee', pointsCost: 100, status: 'active' }, { name: 'Free pastry', pointsCost: 250, status: 'active' }] as never;
const ptsCard = (style: (typeof STARTER_STYLES)[number], points: number, waiting = false, redeemedBefore = false) =>
  createElement(PointsProgrammeCard, { design: lp01Design(style, { progressStyle: 'progress_bar', showQr: false }), points, rewards: ptsRewards, rewardWaiting: waiting, redeemedBefore });
const sponsorApp = { status: 'suspended', reason: 'Recorded synthetic reason for the suspension.', changedAt: '2026-11-26T08:00:00.000Z' };
const govCase = { kind: 'fraud', status: 'decided', decision: 'upheld', evidenceCount: 2, policyVersion: 3, chain: 'ok' };
const govBroken = { kind: 'dispute', status: 'open', decision: null, evidenceCount: 0, policyVersion: null, chain: 'broken' };

// postcss is a dependency of @tailwindcss/postcss, not of this app: resolve it from that package (strict pnpm layout).
const postcss = createRequire(createRequire(__filename).resolve('@tailwindcss/postcss'))('postcss') as (plugins: unknown[]) => { process(css: string, o: { from: string }): Promise<{ css: string }> };

describe('render static fixtures for the real-browser spec', () => {
  it('writes every fixture', async () => {
    const from = path.resolve(__dirname, '../../src/app/globals.css');
    const css = (await postcss([tailwind({ base: path.resolve(__dirname, '../..') })]).process(readFileSync(from, 'utf8'), { from })).css;
    expect(css.length).toBeGreaterThan(1000);
    mkdirSync(FIXTURE_DIR, { recursive: true });
    const page = (locale: keyof typeof LOCALES, body: React.ReactElement, theme?: 'light' | 'dark') => {
      const markup = renderToStaticMarkup(createElement(NextIntlClientProvider as never, { locale, timeZone: 'UTC', messages: { common: LOCALES[locale], loyalty: LOYALTY[locale], dashboard: DASHBOARD[locale] } } as never, body));
      return `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>${theme ? `<body style="margin:0"><div data-ws-root="" data-ws-theme="${theme}" style="min-height:100vh;background:var(--ws-canvas);padding:16px"><main class="mx-auto max-w-xl space-y-4">${markup}</main></div></body>` : `<body class="bg-neutral-50 p-4"><main class="mx-auto max-w-xl space-y-4">${markup}</main></body>`}</html>`;
    };
    for (const locale of Object.keys(LOCALES) as (keyof typeof LOCALES)[]) {
      writeFileSync(path.join(FIXTURE_DIR, `report-${locale}.html`), page(locale, createElement(SponsorshipReport, { result: parseSponsorshipReport(report) })));
      writeFileSync(path.join(FIXTURE_DIR, `report-hidden-${locale}.html`), page(locale, createElement(SponsorshipReport, { result: parseSponsorshipReport(hiddenReport) })));
      writeFileSync(path.join(FIXTURE_DIR, `campaign-${locale}.html`), page(locale, createElement(CampaignStatusCard, { result: parseCampaign(campaign) })));
      writeFileSync(path.join(FIXTURE_DIR, `governance-${locale}.html`), page(locale, createElement('div', { className: 'space-y-4' }, createElement(SponsorApplicationStatus, { result: parseSponsorApplication(sponsorApp) }), createElement(GovernanceCaseSummary, { result: parseGovernanceCase(govCase) }))));
      writeFileSync(path.join(FIXTURE_DIR, `programme-cards-${locale}.html`), page(locale, createElement('div', { className: 'space-y-4' }, createElement(ActiveProgrammePanel, { active: undefined }), createElement(ProgrammeCards, { registry: REGISTRY, activeType: 'LP-03' }))));
      writeFileSync(path.join(FIXTURE_DIR, `programme-lp06-${locale}.html`), page(locale, createElement(ProgrammeForm, { type: 'LP-06', config: {}, rewards: PRIZES, currency: 'KWD', replaces: 'LP-03' })));
      writeFileSync(path.join(FIXTURE_DIR, `programme-lp06-activate-${locale}.html`), page(locale, createElement(ProgrammeForm, { type: 'LP-06', config: {}, rewards: PRIZES, currency: 'KWD', replaces: 'LP-03', initialStep: 'activate' })));
      writeFileSync(path.join(FIXTURE_DIR, `programme-lp04-${locale}.html`), page(locale, createElement(ProgrammeForm, { type: 'LP-04', config: {}, rewards: PRIZES, currency: 'KWD' })));
      const grid = (cards: React.ReactElement[]) => createElement('div', { className: 'grid gap-4 md:grid-cols-2' }, ...cards.map((c, i) => createElement('div', { key: i, 'data-testid': 'lp01-cell' }, c)));
      writeFileSync(path.join(FIXTURE_DIR, `lp01-templates-${locale}.html`), page(locale, grid(STARTER_STYLES.map((st) => createElement(CustomerProgrammeCard, { card: lp01Card(lp01Design(st), 3, 0, false) })))));
      const classic = lp01Design('classic');
      const bar = (st: (typeof STARTER_STYLES)[number]) => lp01Design(st, { progressStyle: 'progress_bar' });
      writeFileSync(path.join(FIXTURE_DIR, `milestone-templates-${locale}.html`), page(locale, grid(STARTER_STYLES.map((st) => createElement(CustomerProgrammeCard, { card: mile(lp01Design(st), 1, '7') })))));
      writeFileSync(path.join(FIXTURE_DIR, `milestone-states-${locale}.html`), page(locale, grid([mile(bar('bold'), 0, '0'), mile(bar('bold'), 1, '7'), mile(bar('bold'), 1, '7', true), mile(bar('bold'), 3, '21')].map((card) => createElement(CustomerProgrammeCard, { card })))));
      writeFileSync(path.join(FIXTURE_DIR, `streak-templates-${locale}.html`), page(locale, grid(STARTER_STYLES.map((st) => createElement(CustomerProgrammeCard, { card: strk(lp01Design(st), 3) })))));
      writeFileSync(path.join(FIXTURE_DIR, `streak-states-${locale}.html`), page(locale, grid([strk(bar('bold'), 0), strk(bar('bold'), 3), strk(bar('bold'), 6, 0, true), strk(bar('bold'), 0, 1)].map((card) => createElement(CustomerProgrammeCard, { card })))));
      writeFileSync(path.join(FIXTURE_DIR, `images-customer-${locale}.html`), page(locale, grid((['classic', 'banner', 'centered', 'split', 'compact'] as const).map((l, i) => imgFace(i === 2 ? 'reward_ready' : 'in_progress', l)))));
      const libAssets = [{ id: '6f0f1c5e-0000-4000-8000-0000000000a1', kind: 'card_logo', width: 80, height: 80, status: 'ready' }, { id: '6f0f1c5e-0000-4000-8000-0000000000a2', kind: 'card_background', width: 600, height: 360, status: 'ready' }, { id: '6f0f1c5e-0000-4000-8000-0000000000a3', kind: 'reward_image', width: 120, height: 120, status: 'ready' }];
      writeFileSync(path.join(FIXTURE_DIR, `images-designer-${locale}.html`), page(locale, createElement(CardDesigner, { programmeId: 'p1', initial: { ...DEFAULT_DESIGN_FIXTURE, programmeName: 'Morning Brew', logoAssetId: libAssets[0]!.id, backgroundAssetId: libAssets[1]!.id, productAssetId: libAssets[2]!.id } as never, starters: [], assets: libAssets as never })));
      writeFileSync(path.join(FIXTURE_DIR, `images-designer-off-${locale}.html`), page(locale, createElement(CardDesigner, { programmeId: 'p1', initial: { ...DEFAULT_DESIGN_FIXTURE, programmeName: 'Morning Brew' } as never, starters: [], assets: null })));
      writeFileSync(path.join(FIXTURE_DIR, `offpeak-templates-${locale}.html`), page(locale, grid(STARTER_STYLES.map((st) => createElement(CustomerProgrammeCard, { card: offp(lp01Design(st)) })))));
      writeFileSync(path.join(FIXTURE_DIR, `offpeak-states-${locale}.html`), page(locale, grid([offp(bar('bold')), offp(bar('bold'), true)].map((card) => createElement(CustomerProgrammeCard, { card })))));
      writeFileSync(path.join(FIXTURE_DIR, `missions-templates-${locale}.html`), page(locale, grid(STARTER_STYLES.map((st) => createElement(CustomerProgrammeCard, { card: mis(lp01Design(st), ['completed', 'active', 'not_started']) })))));
      writeFileSync(path.join(FIXTURE_DIR, `missions-states-${locale}.html`), page(locale, grid([mis(bar('bold'), ['not_started', 'not_started']), mis(bar('bold'), ['completed', 'active']), mis(bar('bold'), ['completed', 'active'], true), mis(bar('bold'), ['completed', 'completed'])].map((card) => createElement(CustomerProgrammeCard, { card })))));
      writeFileSync(path.join(FIXTURE_DIR, `points-templates-${locale}.html`), page(locale, grid(STARTER_STYLES.map((st) => ptsCard(st, 60)))));
      writeFileSync(path.join(FIXTURE_DIR, `points-states-${locale}.html`), page(locale, grid([ptsCard('bold', 0), ptsCard('bold', 60), ptsCard('bold', 120), ptsCard('bold', 0, false, true)])));
      writeFileSync(path.join(FIXTURE_DIR, `lp01-states-${locale}.html`), page(locale, grid([lp01Card(classic, 0, 0, false), lp01Card(classic, 3, 0, false), lp01Card(classic, 5, 0, true), lp01Card(classic, 0, 1, false)].map((card) => createElement(CustomerProgrammeCard, { card })))));
      const fresh = STARTER_LOOKS.fresh;
      const starters = STARTER_STYLES.map((st) => ({ id: `LP-01.${st}`, style: st, design: { programmeName: 'Stamp card', backgroundColor: STARTER_LOOKS[st].backgroundColor, textColor: STARTER_LOOKS[st].textColor, accentColor: STARTER_LOOKS[st].accentColor, stampIcon: STARTER_LOOKS[st].icon, layout: STARTER_LOOKS[st].layout, typography: STARTER_LOOKS[st].typography } }));
      writeFileSync(path.join(FIXTURE_DIR, `lp01-designer-${locale}.html`), page(locale, createElement(CardDesigner, { programmeId: 'p1', initial: { programmeName: 'Morning Brew', backgroundColor: fresh.backgroundColor, textColor: fresh.textColor, accentColor: fresh.accentColor, stampIcon: fresh.icon, progressStyle: 'stamps_grid', layout: fresh.layout, typography: fresh.typography, showTier: false, showRewardAvailability: true, showQr: true, termsText: 'Programme terms apply.' }, starters: starters as never })));
      // OD-37 consolidated acceptance: the eight authoritative programme interfaces (LP-01..LP-08), Day and Night. Synthetic data only.
      for (const theme of ['light', 'dark'] as const) {
        const T = (name: string, body: React.ReactElement) => writeFileSync(path.join(FIXTURE_DIR, `accept-${name}-${locale}-${theme}.html`), page(locale, body, theme));
        const g2 = (a: React.ReactElement, b: React.ReactElement) => createElement('div', { className: 'grid gap-4 md:grid-cols-2' }, createElement('div', { key: 'a', 'data-testid': 'accept-cell' }, a), createElement('div', { key: 'b', 'data-testid': 'accept-cell' }, b));
        const banner = (extra: Partial<CardFaceDesign> = {}) => lp01Design('classic', { layout: 'banner', ...extra });
        const labelsFor = (st: 'in_progress' | 'reward_ready') => ({ count: st === 'reward_ready' ? '5 of 5 stamps' : '3 of 5 stamps', reward: 'Free coffee', state: st === 'reward_ready' ? 'Reward ready' : 'Collecting', poweredBy: 'Powered by Tentaship' });
        T('lp01', g2(createElement(CustomerProgrammeCard, { card: lp01Card(banner(), 3, 0, false) }), createElement(LoyaltyCardFace, { design: banner(), state: 'reward_ready', stamps: 5, threshold: 5, images: { ...IMG, ...STAMP_IMG }, labels: labelsFor('reward_ready') })));
        T('lp02', g2(ptsCard('bold', 60), ptsCard('bold', 120, true)));
        T('lp03', g2(ptsCard('fresh', 0), ptsCard('fresh', 60, false, true)));
        T('lp04', g2(createElement(CustomerProgrammeCard, { card: mile(lp01Design('bold', { progressStyle: 'progress_bar' }), 1, '7') }), createElement(CustomerProgrammeCard, { card: mile(lp01Design('bold', { progressStyle: 'progress_bar' }), 1, '7', true) })));
        T('lp05', g2(createElement(CustomerProgrammeCard, { card: strk(lp01Design('classic', { progressStyle: 'progress_bar' }), 3) }), createElement(CustomerProgrammeCard, { card: strk(lp01Design('classic', { progressStyle: 'progress_bar' }), 6, 0, true) })));
        T('lp06', g2(createElement(CustomerProgrammeCard, { card: offp(lp01Design('fresh', { progressStyle: 'progress_bar' })) }), createElement(CustomerProgrammeCard, { card: offp(lp01Design('fresh', { progressStyle: 'progress_bar' }), true) })));
        T('lp07', g2(createElement(CustomerProgrammeCard, { card: mis(lp01Design('bold', { progressStyle: 'progress_bar' }), ['completed', 'active']) }), createElement(CustomerProgrammeCard, { card: mis(lp01Design('bold', { progressStyle: 'progress_bar' }), ['completed', 'completed'], true) })));
        T('lp08', createElement(ProgrammeCards, { registry: REGISTRY, activeType: 'LP-03' }));
        T('logos', createElement('div', { className: 'grid gap-4 md:grid-cols-2' }, ...(['classic', 'banner', 'centered', 'split', 'compact'] as const).map((l) => createElement('div', { key: l, 'data-testid': 'accept-cell' }, createElement(LoyaltyCardFace, { design: lp01Design('classic', { layout: l, accentColor: '#f5c542', programmeName: 'Supercalifragilistic Neighbourhood Coffee Roasters' }), state: 'in_progress', stamps: 3, threshold: 5, images: { logo: svg('<circle cx="40" cy="40" r="38" fill="#f5c542"/>', 80, 80) }, labels: labelsFor('in_progress') })))));
      }
      // Interactive (hydrated) page for the real-browser Show QR test: the bundle is built by e2e/components/interactive/build.mjs.
      writeFileSync(path.join(FIXTURE_DIR, `qr-interactive-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script src="./qr-entry.js"></script></body></html>`);
      writeFileSync(path.join(FIXTURE_DIR, `candidates-interactive-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><link rel="stylesheet" href="./candidates-entry.css"></head><body><div id="root"></div><script src="./candidates-entry.js"></script></body></html>`);
      writeFileSync(path.join(FIXTURE_DIR, `tcsa-offers-interactive-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style><link rel="stylesheet" href="./tcsa-offers-entry.css"></head><body><div id="root"></div><script src="./tcsa-offers-entry.js"></script></body></html>`);
      writeFileSync(path.join(FIXTURE_DIR, `reward-notify-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script src="./reward-notify-entry.js"></script></body></html>`);
      writeFileSync(path.join(FIXTURE_DIR, `official-attachment-${locale}.html`), `<!doctype html><html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div id="root"></div><script src="./official-attachment-entry.js"></script></body></html>`);
      writeFileSync(path.join(FIXTURE_DIR, `governance-broken-${locale}.html`), page(locale, createElement(GovernanceCaseSummary, { result: parseGovernanceCase(govBroken) })));
    }
  });
});
