import { createRoot } from 'react-dom/client';
import { NextIntlClientProvider } from 'next-intl';
import { CashierReportIssue } from '@/components/cashier/cashier-report-issue';

/** QUALITY-01 batch 5 fixture: the REAL cashier Account report card, hydrated, with the page language's real catalogue and a stubbed submit action. Synthetic data only. */
const locale = document.documentElement.lang;
const messages = (window as unknown as { __MESSAGES__: Record<string, unknown> }).__MESSAGES__;
createRoot(document.getElementById('root')!).render(
  <NextIntlClientProvider locale={locale} timeZone="UTC" messages={messages as never}>
    <CashierReportIssue />
  </NextIntlClientProvider>,
);
