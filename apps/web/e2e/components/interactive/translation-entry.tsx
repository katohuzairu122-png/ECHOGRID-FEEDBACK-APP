import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { TranslationNotice } from '@/components/translation/translation-notice';
import { GovernanceTable } from '@/app/platform/translation/governance-table';
import { CreateCorrectionForm, CorrectionTransitionForm } from '@/app/platform/translation/forms';

/** I18N-GOV-02I fixture: the REAL notice, readiness table and correction forms, hydrated, with the page language's real catalogue and stubbed actions. Synthetic data only. */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
const view = new URLSearchParams(location.search).get('view') ?? 'notice';
const languages = ['hi', 'ur', 'fil', 'bn', 'sw', 'lg', 'tr', 'de', 'pt', 'ru', 'id', 'zh-Hans'].map((l, i) => ({ locale: l, class: 'AI_TRANSLATED', basis: 'x', revision: `sha256:${String(i).repeat(64)}`, openCorrections: i, openTextReports: 12 - i }));

createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    {view === 'notice' && <TranslationNotice />}
    {view === 'table' && <GovernanceTable languages={languages} />}
    {view === 'create' && <CreateCorrectionForm />}
    {view === 'transition' && <CorrectionTransitionForm id="55555555-5555-4555-8555-555555555555" options={['VALIDATION', 'REJECTED']} />}
    {view === 'release' && <CorrectionTransitionForm id="55555555-5555-4555-8555-555555555555" options={['RELEASED']} />}
  </NextIntlClientProvider>,
);
