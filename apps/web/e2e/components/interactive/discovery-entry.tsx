import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { PreferencesForm } from '@/app/loyalty/dashboard/discover/preferences-form';
import { ParticipationForm } from '@/app/dashboard/discovery/participation-form';

/** TSH-OD-02 Group 5 fixture: the REAL customer preferences form and business participation form, hydrated, with the page language's real catalogue and stubbed actions. Synthetic data only. */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'prefs';
const categories = [{ id: '11111111-1111-4111-8111-111111111111', name: 'Food' }, { id: '22222222-2222-4222-8222-222222222222', name: 'Fitness' }, { id: '33333333-3333-4333-8333-333333333333', name: 'Books' }];
const countries = [{ code: 'GB', name: 'United Kingdom' }, { code: 'KW', name: 'Kuwait' }, { code: 'EG', name: 'Egypt' }];
const prefs = params.get('filled') ? { countryCode: 'GB', city: 'London', region: null, interestCategoryIds: ['11111111-1111-4111-8111-111111111111'] } : { countryCode: null, city: null, region: null, interestCategoryIds: [] as string[] };

createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    {view === 'prefs' ? <PreferencesForm preferences={prefs} categories={categories} countries={countries} /> : <ParticipationForm participating={view === 'participating'} eligible={view !== 'ineligible'} />}
  </NextIntlClientProvider>,
);
