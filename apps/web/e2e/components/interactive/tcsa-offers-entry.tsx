import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { OffersView } from '@/app/loyalty/dashboard/offers/offers-view';
import { WorkspaceThemeRoot } from '@/components/workspace/workspace-theme';
import type { TcsaOffer, TcsaTicket } from '@/lib/tcsa-types';
import loyalty_en from '../../../messages/en/loyalty.json';
import loyalty_ar from '../../../messages/ar/loyalty.json';
import loyalty_es from '../../../messages/es/loyalty.json';
import loyalty_fr from '../../../messages/fr/loyalty.json';

/** Mounts the real customer offers screen (TCSA) with synthetic offers and tickets, hydrated in a real browser. ?state= off | unavailable | empty | ok. */
const locale = (document.documentElement.lang || 'en') as 'en' | 'ar' | 'es' | 'fr';
const messages = { en: { loyalty: loyalty_en }, ar: { loyalty: loyalty_ar }, es: { loyalty: loyalty_es }, fr: { loyalty: loyalty_fr } }[locale];
const params = new URLSearchParams(location.search);
const theme = params.get('theme') === 'light' ? 'light' : 'dark';
const state = params.get('state') ?? 'ok';
const now = Date.now();
const offers: TcsaOffer[] = [
  { id: 'o1', businessId: 'b1', template: 'repeat_purchase', rewardMinor: 5000, currency: 'USD', starts: now - 86_400_000, ends: now + 7 * 86_400_000, rules: [{ kind: 'purchase', count: 3 }] },
  { id: 'o2', businessId: 'b1', template: 'product_promotion', rewardMinor: 0, currency: 'USD', starts: now, ends: now + 86_400_000,
    product: { name: 'An extremely long synthetic product name that must wrap inside a narrow phone column without any overflow', description: 'Synthetic description', regularUnitMinor: 1200, promoUnitMinor: 800, maxPerCustomer: 2 },
    rules: [{ kind: 'purchase', count: 1 }] },
  { id: 'o3', businessId: 'b2', template: 'survey', rewardMinor: 250, currency: 'USD', starts: now, ends: now + 86_400_000, rules: [{ kind: 'survey', count: 1 }] },
] as unknown as TcsaOffer[];
const tickets: TcsaTicket[] = [
  { id: 't1', publicationId: 'o3', businessId: 'b2', state: 'claimed', claimedAt: new Date().toISOString() },
  { id: 't2', publicationId: 'o9', businessId: 'b1', state: 'active', claimedAt: new Date().toISOString() },
  { id: 't3', publicationId: 'x', businessId: 'b1', state: 'redeemed', claimedAt: new Date().toISOString() },
];
const load = <T,>(data: T) => (state === 'off' ? { status: 'off' as const } : state === 'unavailable' ? { status: 'unavailable' as const } : { status: 'ready' as const, data });
createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <WorkspaceThemeRoot theme={theme} className="min-h-screen p-4"><OffersView offers={load(state === 'empty' ? [] : offers)} tickets={load(state === 'empty' ? [] : tickets)} /></WorkspaceThemeRoot>
  </NextIntlClientProvider>,
);
