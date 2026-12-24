import { useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { PhoneCandidates } from '@/app/dashboard/loyalty/scan/phone-candidates';
import { WorkspaceThemeRoot } from '@/components/workspace/workspace-theme';
import loyalty_en from '../../../messages/en/loyalty.json';
import loyalty_ar from '../../../messages/ar/loyalty.json';
import loyalty_es from '../../../messages/es/loyalty.json';
import loyalty_fr from '../../../messages/fr/loyalty.json';

/** Mounts the real progressive-recognition list under a plain phone field, hydrated in a real browser. Synthetic data. */
const locale = (document.documentElement.lang || 'en') as 'en' | 'ar' | 'es' | 'fr';
const messages = { en: { loyalty: loyalty_en }, ar: { loyalty: loyalty_ar }, es: { loyalty: loyalty_es }, fr: { loyalty: loyalty_fr } }[locale];
const theme = new URLSearchParams(location.search).get('theme') === 'light' ? 'light' : 'dark';

function Page() {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form ref={ref} onSubmit={(e) => e.preventDefault()} style={{ display: 'grid', gap: 12, maxWidth: 480 }}>
      <input type="hidden" name="countryIso" value="UG" />
      <input name="token" aria-label="Phone" dir="ltr" style={{ minHeight: 48 }} />
      <PhoneCandidates formRef={ref} branchId="b1" disabled={false} onChoose={(h) => { (window as unknown as { __chosen?: string }).__chosen = h; }} />
    </form>
  );
}
createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <WorkspaceThemeRoot theme={theme} className="min-h-screen p-4"><Page /></WorkspaceThemeRoot>
  </NextIntlClientProvider>,
);
