import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { LoyaltyCardFace } from '@/components/loyalty-card/loyalty-card-face';
import { CardQrAction } from '@/components/loyalty-card/card-qr-action';
import { WorkspaceThemeRoot } from '@/components/workspace/workspace-theme';
import { DEFAULT_CARD_FACE } from '@/components/loyalty-card/default-card-face';
import common_en from '../../../messages/en/common.json';
import common_ar from '../../../messages/ar/common.json';
import common_es from '../../../messages/es/common.json';
import common_fr from '../../../messages/fr/common.json';
import loyalty_en from '../../../messages/en/loyalty.json';
import loyalty_ar from '../../../messages/ar/loyalty.json';
import loyalty_es from '../../../messages/es/loyalty.json';
import loyalty_fr from '../../../messages/fr/loyalty.json';

/** Mounts one customer card with its real "Show QR" action, hydrated in a real browser. Synthetic data. */
const locale = (document.documentElement.lang || 'en') as 'en' | 'ar' | 'es' | 'fr';
const messages = { en: { common: common_en, loyalty: loyalty_en }, ar: { common: common_ar, loyalty: loyalty_ar }, es: { common: common_es, loyalty: loyalty_es }, fr: { common: common_fr, loyalty: loyalty_fr } }[locale];
const theme = new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark';
const labels = { count: '3 of 5 stamps', reward: 'Free coffee', state: 'Collecting', poweredBy: 'Powered by Tentaship' };
createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <WorkspaceThemeRoot theme={theme} className="min-h-screen p-4">
      <LoyaltyCardFace design={{ ...DEFAULT_CARD_FACE, programmeName: 'Morning Brew' }} state="in_progress" stamps={3} threshold={5} labels={labels} qrAction={<CardQrAction />} />
    </WorkspaceThemeRoot>
  </NextIntlClientProvider>,
);
