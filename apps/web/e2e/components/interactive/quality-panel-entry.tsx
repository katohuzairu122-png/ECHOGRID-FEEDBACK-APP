import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { ReportIssuePanel } from '@/components/quality/report-issue-panel';

/** QUALITY-01 batch 3 fixture: the REAL report panel, hydrated, with the page language's real catalogue and a stubbed submit action. Synthetic data only. */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <ReportIssuePanel anonymous={new URLSearchParams(location.search).get('anonymous') === '1'} />
  </NextIntlClientProvider>,
);
